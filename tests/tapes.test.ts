import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tapeCases } from '../src/bench/tapeCases';
import { ReplaySim, Tape, wantsExtras } from '../src/compare/replay';
import { particles, spread, worth } from '../src/compare/tapes';
import { defaultSystem } from '../src/core/defaults';
import { placeAll } from '../src/core/hierarchy';
import { makeBuffers, ParticleSim } from '../src/core/simulation';
import { setProcessor } from '../src/core/reciprocal';
import counts from './fixtures/unityCounts.json';
import seeds from './fixtures/unitySeeds.json';

// Numbers of particles in each of 181 steps of Unity 6000.3.31f1 in Play mode, as "count*steps" (docs/BENCH.md).
const unity = counts as unknown as Record<string, Record<string, string>>;
/** Steps in which the last bit decides: most of them of the last point of a trail, which goes by a clock of its own. */
const KNOWN: Record<string, Record<string, number>> = {
  // Births right on the seam of steps that are as long as the cycle.
  'fix-prewarm-long-cycles': { 'World Duration 0.7 Rate': 16, 'Local Duration 1 Rate': 15, 'Local Duration 0.7 Rate': 14, 'Local Duration 0.5 Rate': 14, 'Local Duration 0.3 Rate': 1, 'Local Duration 0.3 Burst': 1 }, 'fix-prewarm-long-speed': { 'Local Speed 3 Life 13': 1 },
  'fix-prewarm-steps': { 'Speed 1 Life 1.7 Rate 3 true': 1 }, 'fix-kinds-prewarm-2-1': { 'Trails stay': 3 },
  'fix-kinds-short': { 'Trails stay': 4 }, 'fix-short-more': { 'Trail fine': 7, 'Trail still': 4, 'Trail World': 7 }, 'fix-kinds-prewarm-1-0-8': { 'Trails stay': 1 }, 'fix-kinds-prewarm-1-1': { 'Trails stay': 3 }, 'fix-kinds-prewarm-3-1': { 'Trails stay': 1 },
};
// That computer has an AMD processor.
beforeEach(() => setProcessor('amd'));
afterEach(() => setProcessor('intel'));

const cases = tapeCases();
describe('particles as Unity counts them', () => {
  for (const c of cases.filter(c => !c.copies && !c.id.startsWith('seed-'))) it(`${c.id} has as many in every step`, () => {
    expect(c.systems.map(s => s.name).sort()).toEqual(Object.keys(unity[c.id]).sort());
    // Together, as some emit into others.
    const places = placeAll(c.systems), sims = c.systems.map((s, i) => new ParticleSim(s, 1, places[i]));
    ParticleSim.link(c.systems, sims); ParticleSim.seek(sims, 0);
    const seen = Array.from({ length: 181 }, (_, i) => { if (i) for (const s of sims) s.step(); return sims.map(s => s.count); });
    c.systems.forEach((s, at) => {
      const want = unity[c.id][s.name].split(' ').flatMap(x => { const [n, k = 1] = x.split('*').map(Number); return Array<number>(k).fill(n); });
      const got = seen.map(n => n[at]);
      expect(want.length).toBe(181);
      expect(got.filter((n, i) => n !== want[i]).length, s.name).toBe(KNOWN[c.id]?.[s.name] ?? 0);
    });
  });
  it('repeats itself exactly with the same seed', () => {
    for (const id of ['odds-few-prewarm', 'odds-noise', 'odds-burst-prewarm']) {
      const s = cases.find(c => c.id === id)!.systems[0], run = () => { const sim = new ParticleSim(s, 99, placeAll([s])[0]); for (let i = 0; i < 77; i++) sim.step(); return particles(sim).map(p => [...p]); };
      expect(run()).toEqual(run());
    }
  });
});

/** The same seed as in Unity: numbers of particles, and the first three in step 110 as [seed, x, y, z, size, rotation]. */
const same = seeds as unknown as Record<string, Record<string, { seed: number; counts: string; at: number[][] }>>;
/** Where rounding decides on which side of a step or of the end of an arc something falls, see docs/BENCH.md; and what is drawn anew in every step. */
const APART = ['All, Prewarm, Speed 1.5', 'Ring', 'Cone PingPong 0.2', 'Circle PingPong 0.2', 'Donut PingPong 0.2', 'Birth child', 'Force randomized'];
describe('particles with the seed that Unity had', () => {
  for (const [id, layers] of Object.entries(same)) it(`${id} has the very same ones`, () => {
    const { systems } = cases.find(c => c.id === id)!, places = placeAll(systems), sims = systems.map((s, i) => new ParticleSim(s, layers[s.name].seed, places[i]));
    expect(systems.map(s => s.name).sort()).toEqual(Object.keys(layers).sort());
    ParticleSim.link(systems, sims); ParticleSim.seek(sims, 0);
    const seen: number[][] = [], at: number[][][] = [];
    for (let i = 0; i < 181; i++) { if (i) for (const s of sims) s.step(); seen.push(sims.map(s => s.count)); if (i === 110) for (const s of sims) at.push(particles(s).slice(0, 3).map((p, k) => [s['seeds'][k], p[0], p[1], p[2], p[4], p[5]])); }
    systems.forEach((s, k) => {
      if (APART.includes(s.name)) return;
      const want = layers[s.name].counts.split(' ').flatMap(x => { const [n, m = 1] = x.split('*').map(Number); return Array<number>(m).fill(n); });
      expect(seen.map(n => n[k]), s.name).toEqual(want);
      const parts = layers[s.name].at;
      expect(at[k].map(p => p[0]), s.name).toEqual(parts.map(p => p[0]));
      // Scripts are not told what noise does to the size.
      parts.forEach((p, j) => p.slice(1).forEach((v, c) => { if (!(c === 3 && s.noise.enabled)) expect(Math.abs(at[k][j][c + 1] - v), `${s.name} ${c}`).toBeLessThan(c === 4 ? 0.1 : 0.003 * Math.max(1, Math.abs(v))); }));
    });
  });
});

/** One system with `n` particles in each of two steps, laid out as ParticleTape.cs does. */
function tape(n = 2) {
  const f = new Float32Array(2 * (27 + n * 20)), u = new Uint32Array(f.buffer);
  for (let step = 0, p = 0; step < 2; step++, p += 27 + n * 20) {
    f.set([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], p);
    u[p + 22] = 1; u[p + 23] = n;
    for (let i = 0; i < n; i++) {
      const r = p + 27 + i * 20;
      f.set([i, step, 3, 0, 4, 0, 0, 0, 90, 0, 0, 1, 0.5, 0.5, 0.5], r);
      u[r + 15] = 0x80ff0040; f[r + 16] = 2 - step; f[r + 17] = 4; u[r + 18] = 100 + i;
    }
  }
  return f.buffer;
}

/** One particle for one step, with the extra numbers: it is at frame 2. */
function extras() {
  const f = new Float32Array(27 + 20 + 31), u = new Uint32Array(f.buffer);
  f.set([1, 1, 1], 7); f[6] = 1; f[10] = f[14] = f[18] = 1; u[22] = 1; u[23] = 1; u[24] = 1;
  f.set([1, 1, 1], 27 + 12); u[27 + 15] = 0xffffffff; f[27 + 16] = 1; f[27 + 17] = 2; f[47 + 19] = 2;
  return f.buffer;
}

describe('replay of the particles of Unity', () => {
  it('shows what was recorded, whatever the effect would simulate', () => {
    const s = defaultSystem('A'), t = new Tape(tape(), 1, 2), sim = new ReplaySim(s, t, 0, placeAll([s])[0]), b = { ...makeBuffers(8, true), bytes: true };
    expect(sim.count).toBe(2);
    sim.step(); sim.write(b, { x: 0, y: 0, z: -10 });
    expect([0, 1].map(i => b.posBlend[i * 4]).sort()).toEqual([0, 1]);
    expect(b.posBlend[1]).toBe(1); expect(b.posBlend[2]).toBe(3);
    expect(b.misc[0]).toBeCloseTo(0.5); expect(b.life[0]).toBeCloseTo(0.75);
    expect(b.color[0]).toBeCloseTo(0x40 / 255, 2); expect(b.color[1]).toBeCloseTo(0); expect(b.color[2]).toBeCloseTo(1);
    sim.step(); expect(sim.count).toBe(2);
    sim.reset(); sim.write(b, { x: 0, y: 0, z: -10 }); expect(b.posBlend[1]).toBe(0);
  });
  it('keeps to the whole picture where a sheet of sprites has none', () => {
    const s = defaultSystem('A'); Object.assign(s.textureSheetAnimation, { enabled: true, sheetMode: 'Sprites', sprites: [] });
    const sim = new ReplaySim(s, new Tape(extras(), 1, 1), 0, placeAll([s])[0]), b = { ...makeBuffers(8, true), bytes: true };
    sim.write(b, { x: 0, y: 0, z: -10 });
    expect([...b.misc.slice(0, 4), ...b.posBlend.slice(0, 4)].every(Number.isFinite)).toBe(true);
    expect(sim.count).toBe(1);
    const grid = structuredClone(s); Object.assign(grid.textureSheetAnimation, { sheetMode: 'Grid', numTilesX: 4, numTilesY: 1 });
    const other = new ReplaySim(grid, new Tape(extras(), 1, 1), 0, placeAll([grid])[0]), c = { ...makeBuffers(8, true), bytes: true };
    other.write(c, { x: 0, y: 0, z: -10 }); expect(c.misc[2]).toBe(2); expect(b.misc[2]).toBe(0);
  });
  it('knows for which systems the recorder asks for the extra numbers', () => {
    const s = defaultSystem('A'); expect(wantsExtras(s)).toBe(false);
    s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Color', 'UV', 'UV2']; expect(wantsExtras(s)).toBe(false);
    s.renderer.vertexStreams.push('Custom1XYZW'); expect(wantsExtras(s)).toBe(true);
    const t = defaultSystem('B'); t.customData.enabled = true; expect(wantsExtras(t)).toBe(true);
  });
  it('rejects data that is cut off, too long or inconsistent', () => {
    expect(() => new Tape(tape().slice(0, -4), 1, 2)).toThrow();
    expect(() => new Tape(tape(), 1, 1)).toThrow();
    expect(() => new Tape(tape(), 2, 2)).toThrow();
    const wrong = tape(); new Uint32Array(wrong)[24] = 1;
    expect(() => new Tape(wrong, 1, 2)).toThrow();
  });
});

describe('comparing samples', () => {
  const line = (n: number, by = 0) => Array.from({ length: n }, (_, i) => i / n + by);
  it('tells apart what differs and not what is the same', () => {
    const same = spread(line(1000), line(700)), moved = spread(line(1000), line(700, 0.2));
    expect(same.off).toBeLessThan(same.limit); expect(moved.off).toBeGreaterThan(moved.limit);
  });
  it('counts values that are alike within a system once', () => {
    expect(worth([[1, 1, 1], [2, 2, 2], [3, 3, 3], [4, 4, 4]])).toBeCloseTo(4);
    expect(worth(Array.from({ length: 50 }, () => line(20)))).toBe(1000);
  });
});
