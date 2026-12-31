import type { Placement } from '../core/hierarchy';
import { makeBuffers, ParticleSim, type InstanceBuffers } from '../core/simulation';
import type { ParticleSystemConfig } from '../core/types';
import { ReplaySim, type Tape } from './replay';

// Which numbers of the particles differ from those of Unity, and whether other random numbers explain it: for that the simulation
// runs with many seeds, first with that of the recording. What comes out the same with every one of them has nothing to do with chance.

export const GROUPS = ['位置', '速度', '大小', '旋轉', '顏色'] as const;
/** same: as in Unity. chance: differs, but within what other seeds give. outside: beyond that. wrong: the seed does not matter, and still it differs. */
export type Verdict = 'same' | 'chance' | 'outside' | 'wrong';
export interface Apart { verdict: Verdict; /** Largest difference where chance plays no part, else the share of values beyond what other seeds give. */ off: number; /** First step that says so. */ step: number }

/** Of which group each number is, and how far it may be off: in the scene, in degrees, and of 1 for colours. */
const PARTS: [group: number, near: number][] = [...Array(3).fill([0, 3e-3]), ...Array(3).fill([1, 8e-3]), ...Array(3).fill([2, 2e-3]), ...Array(3).fill([3, 0.15]), ...Array(4).fill([4, 0.012]), ...Array(3).fill([3, 0.01])];
const SEEDS = 16, LOOKS = 16, BEYOND = 0.25, FEW = 0.05;
const ORDER: Verdict[] = ['same', 'chance', 'outside', 'wrong'];

function table(sim: ParticleSim, cfg: ParticleSystemConfig, room: { b: InstanceBuffers | null }): Float64Array[] {
  const n = sim.place.active ? sim.count : 0, mesh = cfg.renderer.renderMode === 'Mesh', turn = 180 / Math.PI;
  if (!n) return [];
  if (!room.b || room.b.life.length < sim.count * 3) room.b = { ...makeBuffers(Math.max(256, sim.count * 2), true), bytes: true };
  const b = room.b;
  sim.write(b, { x: 0, y: 0, z: -10 });
  // Only meshes have a depth, and only what is not a billboard facing the camera turns about more than one axis.
  return Array.from({ length: n }, (_, i) => Float64Array.of(b.posBlend[i * 4], b.posBlend[i * 4 + 1], b.posBlend[i * 4 + 2], b.velocity[i * 3], b.velocity[i * 3 + 1], b.velocity[i * 3 + 2],
    b.misc[i * 4], b.extra[i * 4], mesh ? b.mesh[i * 4 + 3] : 0, b.misc[i * 4 + 1] * turn, b.extra[i * 4 + 1] * turn, b.extra[i * 4 + 2] * turn, b.color[i * 4], b.color[i * 4 + 1], b.color[i * 4 + 2], b.color[i * 4 + 3],
    // What a mesh turns around, which makes no difference where every axis has an angle of its own.
    ...[0, 1, 2].map(k => (mesh && !ParticleSim.angled(cfg) ? b.mesh[i * 4 + k] : 0))));
}

/** One entry of GROUPS after the other for every system, null for those that the recording lacks or that never had a particle in it. */
export function* apart(systems: ParticleSystemConfig[], places: Placement[], seeds: readonly number[], tape: Tape, match: readonly number[]): Generator<void, (Apart[] | null)[]> {
  const room: { b: InstanceBuffers | null } = { b: null }, looks = new Set(Array.from({ length: LOOKS }, (_, i) => Math.round((i + 1) * (tape.steps - 1) / LOOKS)));
  const theirs = systems.map((s, i) => (match[i] < 0 ? null : new ReplaySim(s, tape, match[i], places[i])));
  const runs = Array.from({ length: SEEDS }, (_, k) => { const sims = systems.map((s, i) => new ParticleSim(s, (seeds[i] + Math.imul(k, 0x9e3779b1)) >>> 0, places[i])); ParticleSim.link(systems, sims); ParticleSim.seek(sims, 0); return sims; });
  // Of every number of every system: largest difference without chance, and how many values there were beyond the others.
  const found = systems.map(() => PARTS.map(() => ({ off: 0, first: -1, differs: false, chance: false, beyond: 0, values: 0, out: -1 })));
  const seen = systems.map(() => false);
  for (let step = 0; step < tape.steps; step++) {
    if (step) { for (const t of theirs) t?.step(); for (const sims of runs) { for (const s of sims) s.step(); yield; } }
    if (!looks.has(step)) continue;
    systems.forEach((cfg, i) => {
      const t = theirs[i];
      if (!t) return;
      const unity = table(t, cfg, room), all = runs.map(sims => table(sims[i], cfg, room)), mine = all[0];
      if (!unity.length) return;
      seen[i] = true;
      const even = all.every(a => a.length === mine.length);
      PARTS.forEach(([, near], c) => {
        const f = found[i][c];
        let low = Infinity, high = -Infinity, fixed = even;
        for (const a of all) a.forEach((p, k) => { low = Math.min(low, p[c]); high = Math.max(high, p[c]); if (fixed && Math.abs(p[c] - mine[k][c]) > near * Math.max(1, Math.abs(p[c]))) fixed = false; });
        if (fixed) {
          // Where even the number of particles differs, there is no telling which is which.
          if (mine.length !== unity.length) return;
          unity.forEach((p, k) => { const off = Math.abs(p[c] - mine[k][c]); if (off > near * Math.max(1, Math.abs(p[c])) && f.first < 0) f.first = step; if (f.first >= 0) f.off = Math.max(f.off, off); });
          return;
        }
        f.chance = true;
        if (mine.length !== unity.length) f.differs = true;
        const more = (high - low) * BEYOND + near;
        unity.forEach((p, k) => { f.values++; if (mine[k] && Math.abs(p[c] - mine[k][c]) > near) f.differs = true; if (p[c] < low - more || p[c] > high + more) { f.beyond++; if (f.out < 0) f.out = step; } });
      });
    });
  }
  return systems.map((_, i) => (seen[i] ? GROUPS.map((_, g) => found[i].filter((_, c) => PARTS[c][0] === g).map((f): Apart => {
    if (f.first >= 0) return { verdict: 'wrong', off: f.off, step: f.first };
    if (f.differs && f.values && f.beyond / f.values > FEW) return { verdict: 'outside', off: f.beyond / f.values, step: f.out };
    return { verdict: f.differs ? 'chance' : 'same', off: 0, step: -1 };
  }).reduce((a, b) => (ORDER.indexOf(b.verdict) > ORDER.indexOf(a.verdict) || a.verdict === b.verdict && b.off > a.off ? b : a))) : null));
}
