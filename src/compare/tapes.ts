import { placeAll } from '../core/hierarchy';
import { makeBuffers, ParticleSim, type InstanceBuffers } from '../core/simulation';
import type { MinMaxCurve, ParticleSystemConfig } from '../core/types';
import { ReplaySim, type Tape } from './replay';

// Simulated particles against those of Unity, by numbers rather than by pictures. The criteria are in docs/BENCH.md.

export const COLUMNS = ['x', 'y', 'z', 'speed', 'size', 'rotation', 'r', 'g', 'b', 'a', 'age', 'lifetime', 'axis x', 'axis y', 'axis z', 'mesh'] as const;
/** How far apart two particles without random numbers may be: in the scene, in its parts of a second, in degrees, and of 1 for colours and ages. */
export const NEAR: Record<(typeof COLUMNS)[number], number> = { x: 2e-3, y: 2e-3, z: 2e-3, speed: 5e-3, size: 1e-3, rotation: 0.1, r: 0.009, g: 0.009, b: 0.009, a: 0.009, age: 1e-3, lifetime: 1e-3, 'axis x': 5e-3, 'axis y': 5e-3, 'axis z': 5e-3, mesh: 0 };

let room: InstanceBuffers | null = null;
/** COLUMNS of every particle now, in world space and in the order kept. */
export function particles(sim: ParticleSim): Float64Array[] {
  const n = sim.count;
  if (!room || room.life.length < n * 3) room = { ...makeBuffers(Math.max(256, n * 2), true), bytes: true };
  const b = room;
  // Only meshes turn around an axis of their own.
  const mesh = sim.cfg.renderer.renderMode === 'Mesh', axis = mesh && !ParticleSim.angled(sim.cfg);
  if (n) sim.write(b, { x: 0, y: 0, z: -10 });
  return Array.from({ length: n }, (_, i) => Float64Array.of(b.posBlend[i * 4], b.posBlend[i * 4 + 1], b.posBlend[i * 4 + 2], Math.hypot(b.velocity[i * 3], b.velocity[i * 3 + 1], b.velocity[i * 3 + 2]), b.misc[i * 4],
    b.misc[i * 4 + 1] * 180 / Math.PI, b.color[i * 4], b.color[i * 4 + 1], b.color[i * 4 + 2], b.color[i * 4 + 3], b.life[i * 3], 1 / b.life[i * 3 + 1],
    ...[0, 1, 2].map(k => (axis ? b.mesh[i * 4 + k] : 0)), mesh ? Math.floor(b.extra[i * 4 + 3] / 8) : 0));
}

export interface LayerReport { name: string; /** First step where the numbers of particles differ, -1 if none does. */ count: number; at: [web: number, unity: number]; wrong: number; /** First step where a particle is elsewhere, and in what. */ place: number; column: string; off: number }

/** Runs `systems` beside a tape. `match` says which of its layers each one is, see matchLayers. */
const still = (c: MinMaxCurve) => c.mode === 'Constant' && c.constantMax === 0;
export function checkSteps(systems: ParticleSystemConfig[], tape: Tape, match: readonly number[], seeds: readonly number[]): LayerReport[] {
  const places = placeAll(systems), sims = systems.map((s, i) => new ParticleSim(s, seeds[i], places[i])), theirs = systems.map((s, i) => match[i] < 0 ? null : new ReplaySim(s, tape, match[i], places[i]));
  ParticleSim.link(systems, sims);
  ParticleSim.seek(sims, 0);
  const out = systems.map((s): LayerReport => ({ name: s.name, count: -1, at: [0, 0], wrong: 0, place: -1, column: '', off: 0 }));
  for (let step = 0; step < tape.steps; step++) {
    if (step) { for (const s of sims) s.step(); for (const t of theirs) t?.step(); }
    theirs.forEach((t, i) => {
      if (!t) return;
      const r = out[i], n = sims[i].place.active ? sims[i].count : 0;
      if (n !== t.count) { r.wrong++; if (r.count < 0) { r.count = step; r.at = [n, t.count]; } return; }
      if (r.place >= 0) return;
      // Scripts are not told what noise does to the size, nor which modifier a random one is.
      const s = systems[i], hidden = [s.noise.enabled && !still(s.noise.sizeAmount) && 'size', s.velocityOverLifetime.enabled && s.velocityOverLifetime.speedModifier.mode.startsWith('Two') && 'speed'];
      const a = particles(sims[i]), b = particles(t);
      for (let k = 0; k < n; k++) for (let c = 0; c < COLUMNS.length; c++) {
        // Those that prewarming leaves dead are never drawn.
        if (hidden.includes(COLUMNS[c]) || (step === 0 && b[k][10] >= 1)) continue;
        const off = Math.abs(a[k][c] - b[k][c]);
        if (off > NEAR[COLUMNS[c]] * Math.max(1, Math.abs(b[k][c])) && r.place < 0) { r.place = step; r.column = COLUMNS[c]; r.off = off; }
      }
    });
  }
  return out;
}

/** How many independent values the values of `groups` are worth: those of one system may be alike, for instance in the same noise. */
export function worth(groups: number[][]): number {
  const l = groups.filter(g => g.length), n = l.reduce((s, g) => s + g.length, 0);
  if (l.length < 2 || n <= l.length) return n;
  const mean = l.reduce((s, g) => s + g.reduce((a, x) => a + x, 0), 0) / n;
  let within = 0, between = 0;
  for (const g of l) { const m = g.reduce((a, x) => a + x, 0) / g.length; between += g.length * (m - mean) ** 2; for (const x of g) within += (x - m) ** 2; }
  between /= l.length - 1; within /= n - l.length;
  const size = (n - l.reduce((s, g) => s + g.length ** 2, 0) / n) / (l.length - 1), all = between + (size - 1) * within;
  // The usual design effect, from the correlation within a group.
  return n / Math.max(1, 1 + (n / l.length - 1) * (all > 0 ? (between - within) / all : 0));
}

/** Largest distance between the shares of two samples up to any value (Kolmogorov–Smirnov), and what it may be: once in a thousand comparisons of equal things it is more. */
export function spread(a: number[], b: number[], worthA = a.length, worthB = b.length): { off: number; limit: number } {
  if (!a.length || !b.length) return { off: a.length === b.length ? 0 : 1, limit: 0.5 };
  a = [...a].sort((x, y) => x - y); b = [...b].sort((x, y) => x - y);
  let i = 0, k = 0, off = 0;
  while (i < a.length && k < b.length) {
    // What is equal but for rounding goes together.
    const v = Math.min(a[i], b[k]), top = v + Math.max(1, Math.abs(v)) * 1e-4;
    while (i < a.length && a[i] <= top) i++;
    while (k < b.length && b[k] <= top) k++;
    off = Math.max(off, Math.abs(i / a.length - k / b.length));
  }
  return { off, limit: 1.95 * Math.sqrt((worthA + worthB) / (worthA * worthB)) };
}

export interface OddsReport { /** Mean number of particles over all samples and steps. */ web: number; unity: number; /** How much of the difference may be chance: three standard errors, and at least 0.5% for the rounding of single steps. */ chance: number; /** Of single steps: how the numbers of particles are spread. */ counts: string[]; columns: string[] }

/** Of systems that are all samples of the same settings: whether both sides have as many particles on average, and spread alike. The web runs `more` times as many. */
export function checkOdds(systems: ParticleSystemConfig[], tape: Tape, match: readonly number[], more = 4, looks = [20, 65, 110, 179]): OddsReport {
  const samples = (sim: ParticleSim) => {
    const at: { n: number; p: Float64Array[] }[] = [];
    let sum = 0;
    for (let step = 0; step < tape.steps; step++) { if (step) sim.step(); sum += sim.count; if (looks.includes(step)) at.push({ n: sim.count, p: particles(sim) }); }
    return { mean: sum / tape.steps, at };
  };
  const places = placeAll(systems), unity = systems.flatMap((s, i) => match[i] < 0 ? [] : [samples(new ReplaySim(s, tape, match[i], places[i]))]);
  const web = systems.flatMap((s, i) => Array.from({ length: more }, (_, k) => samples(new ParticleSim(s, 7919 * (i * more + k) + 13, places[i]))));
  const stats = (l: { mean: number }[]) => { const m = l.reduce((s, x) => s + x.mean, 0) / l.length; return { m, e: l.reduce((s, x) => s + (x.mean - m) ** 2, 0) / l.length / l.length }; }, w = stats(web), u = stats(unity);
  const out: OddsReport = { web: w.m, unity: u.m, chance: Math.max(3 * Math.sqrt(w.e + u.e), u.m * 0.005), counts: [], columns: [] };
  looks.forEach((step, k) => {
    if (step >= tape.steps) return;
    const n = spread(web.map(x => x.at[k].n), unity.map(x => x.at[k].n));
    if (n.off > n.limit) out.counts.push(`${step}: ${n.off.toFixed(3)} > ${n.limit.toFixed(3)}`);
    COLUMNS.forEach((name, c) => {
      const [a, b] = [web, unity].map(l => l.map(x => x.at[k].p.map(p => p[c]))), d = spread(a.flat(), b.flat(), worth(a), worth(b));
      if (d.off > d.limit) out.columns.push(`${name}@${step}: ${d.off.toFixed(3)} > ${d.limit.toFixed(3)}`);
    });
  });
  return out;
}
