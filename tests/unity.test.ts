import { describe, expect, it } from 'vitest';
import { constant, curve, defaultBurst, defaultSystem, key } from '../src/core/defaults';
import { predictedBounds } from '../src/core/bounds';
import { makeBuffers, ParticleSim } from '../src/core/simulation';
import { drawList, drawOrder, losesTrails, tiedGroups } from '../src/render/particleView';
import type { ParticleSystemConfig } from '../src/core/types';

// Expected values were captured from Unity 2022.3.62f1, and are the same in 6000.3.31f1, with unity-bench; see docs/BENCH.md.
const system = (edit: (s: ParticleSystemConfig) => void) => {
  const s = defaultSystem();
  Object.assign(s.main, { startSpeed: constant(1), startLifetime: constant(2), duration: 5, loop: false });
  s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [] };
  s.shape.enabled = false;
  edit(s);
  return s;
};
const look = (sim: ParticleSim) => {
  const n = sim.count, b = makeBuffers(n);
  sim.write(b, { x: 0, y: 0, z: -10 });
  return Array.from({ length: n }, (_, i) => Math.round(Math.hypot(b.posBlend[i * 4], b.posBlend[i * 4 + 1], b.posBlend[i * 4 + 2]) * 1e3) / 1e3);
};
const after = (s: ParticleSystemConfig, steps: number) => { const sim = new ParticleSim(s, 1); for (let i = 0; i < steps; i++) sim.step(); return look(sim); };
/** Steps at which the living particles were born, read back from the distance travelled at speed 1. */
const births = (s: ParticleSystemConfig, step: number) => {
  const sim = new ParticleSim(s, 1);
  for (let i = 0; i < step; i++) sim.step();
  const n = sim.count, b = makeBuffers(n);
  sim.write(b, { x: 0, y: 0, z: -10 });
  return Array.from({ length: n }, (_, i) => Math.round((step - Math.hypot(b.posBlend[i * 4], b.posBlend[i * 4 + 1], b.posBlend[i * 4 + 2]) * 60) * 100) / 100 + 0).sort((x, y) => x - y);
};

describe('timing measured in Unity', () => {
  it('puts bursts on a step boundary in the same step', () => {
    const s = system(c => { c.emission.bursts = [{ ...defaultBurst(), count: constant(1), cycleCount: 18, repeatInterval: 0.05 }]; });
    expect(births(s, 60)).toEqual([0, 2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35, 38, 41, 45, 48, 51]);
  });
  it('counts rate over time with the same rounding', () => {
    const s = system(c => { c.emission.rateOverTime = constant(10); });
    expect([6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 90].map(n => births(s, n).length)).toEqual([0, 1, 3, 4, 5, 6, 6, 7, 8, 9, 14]);
  });
  it.each([
    [1.2, { 72: 0, 73: 72, 144: 72, 145: 144, 288: 216, 289: 288, 432: 360, 433: 432, 500: 432, 720: 648, 721: 720, 1152: 1080, 1153: 1152 }],
    [0.5, { 29: 0, 30: 29, 31: 29, 60: 59, 61: 59, 300: 299, 600: 599, 900: 899 }],
  ])('restarts a %s s loop without a gap or an overlap', (sec, want) => {
    const s = system(c => { Object.assign(c.main, { loop: true, duration: sec, startLifetime: constant(sec) }); c.emission.bursts = [{ ...defaultBurst(), count: constant(1) }]; });
    expect(Object.fromEntries(Object.keys(want).map(n => [n, births(s, +n)]))).toEqual(Object.fromEntries(Object.entries(want).map(([n, v]) => [n, [v]])));
  });
});

// Distances travelled at speed 1, in the order Unity keeps (and without sorting draws) the particles.
describe('prewarm, speed, limits and order measured in Unity', () => {
  const loop = (edit: (s: ParticleSystemConfig) => void) => system(c => { Object.assign(c.main, { loop: true, duration: 1.3 }); c.emission.rateOverTime = constant(7); edit(c); });
  it('prewarms for one lifetime, in Play mode', () => {
    const s = loop(c => { c.main.prewarm = true; c.main.startLifetime = constant(0.9); });
    expect(after(s, 0)).toEqual([0.757, 0.614, 0.471, 0.329, 0.186, 0.043]);
    s.main.startLifetime = constant(3.5);
    expect(after(s, 0)).toHaveLength(24);
  });
  it('leaves what does not fill a prewarm step for the first frame', () => {
    const s = loop(c => { c.main.prewarm = true; c.main.startLifetime = constant(0.913); });
    expect(after(s, 0)[0]).toBe(0.757);
    expect(after(s, 1)[0]).toBe(0.787);
  });
  it('ignores prewarm without looping', () => {
    expect(after(loop(c => { c.main.prewarm = true; c.main.loop = false; }), 1)).toEqual([]);
  });
  it('splits steps longer than 0.03 s', () => {
    const fall = (speed: number, steps: number) => after(system(c => { c.main.simulationSpeed = speed; c.main.startSpeed = constant(0); c.main.gravityModifier = constant(1); c.emission.bursts = [{ ...defaultBurst(), count: constant(1) }]; }), steps)[0];
    expect(fall(2, 30)).toBeCloseTo(fall(1, 60), 2);
    expect(fall(10, 6)).toBeCloseTo(4.905 * (1 + 1 / 36), 1);
  });
  it('keeps the slots of a full system as Unity does', () => {
    const s = loop(c => { c.main.maxParticles = 5; c.main.startLifetime = constant(0.1); c.emission.rateOverTime = constant(100); });
    const born = (n: number) => after(s, n).map(d => Math.round((n - d * 60) * 10) / 10);
    expect(born(2)).toEqual([0.6, 1.8, 1.2]);
    expect(born(7)).toEqual([3, 1.8, 1.2, 2.4, 6.6]);
    expect(born(9)).toEqual([7.2, 7.8, 6.6, 8.4, 9]);
  });
  it('sorts Oldest in Front by the lifetime left', () => {
    const s = loop(c => { c.main.duration = 2; c.main.startLifetime = curve([key(0, 2, 0, null), key(0.2, 0.5, 0)]); c.emission.rateOverTime = constant(0); c.emission.bursts = [0, 0.5].map(time => ({ ...defaultBurst(), time, count: constant(1) })); });
    s.renderer.sortMode = 'OldestInFront';
    expect(after(s, 45)).toEqual([0.75, 0.25]); // drawn last, so in front: the younger one, which dies first
    s.renderer.sortMode = 'YoungestInFront';
    expect(after(s, 45)).toEqual([0.25, 0.75]);
  });
});

describe('sorting measured in Unity', () => {
  const eye = { x: 0, y: 0, z: -10 };
  const at = (z: number, order = 0, edit: (s: ParticleSystemConfig) => void = () => {}) => system(s => { s.transform.position.z = z; s.transform.rotation.x = 0; s.renderer.sortingOrder = order; edit(s); });
  const drawn = (systems: ParticleSystemConfig[], steps = 1) => drawOrder(systems.map(cfg => { const sim = new ParticleSim(cfg, 1); for (let i = 0; i < steps; i++) sim.step(); return { cfg, sim }; }), eye, ['Behind', 'Default', 'Front']);
  it('draws Order in Layer first, then the furthest, then the list', () => {
    expect(drawn([at(0), at(1), at(5, 1), at(1)])).toEqual([1, 3, 0, 2]);
  });
  it('puts Sorting Layer above Order in Layer, then the queue, then Sorting Fudge', () => {
    const r = (z: number, edit: (r: ParticleSystemConfig['renderer']) => void) => at(z, 0, s => edit(s.renderer));
    expect(drawn([r(1, x => { x.sortingLayer = 'Front'; }), at(0, 5), r(0, x => { x.sortingLayer = 'Behind'; x.sortingOrder = 9; }), r(0, x => { x.sortingLayer = 'gone'; })])).toEqual([2, 3, 1, 0]);
    expect(drawn([r(5, x => { x.material.queueOffset = 1; }), r(0, x => { x.sortingFudge = 2; }), at(1)])).toEqual([1, 2, 0]);
  });
  describe('of what is at one distance', () => {
    type Rank = readonly [number, number];
    const made = (e: (s: ParticleSystemConfig) => void = () => {}, rank?: Rank, by?: number) => { const cfg = at(0, 0, s => { s.emission.bursts = [{ ...defaultBurst(), count: constant(1) }]; s.trails.enabled = true; s.renderer.trailMaterial.baseColor.a = 0.5; e(s); }), sim = new ParticleSim(cfg, 1); sim.step(); return { cfg, sim, rank, by }; };
    const list = (...all: ReturnType<typeof made>[]) => drawList(all, eye, ['Default']).join(' '), shared = (s: ParticleSystemConfig) => { s.renderer.trailMaterial = structuredClone(s.renderer.material); };
    it('draws all particles, then all trails', () => { expect(list(made(), made())).toBe('0 1 0t 1t'); });
    it('goes by the materials where they are known, or by hand', () => {
      expect(list(made(undefined, [2, 4]), made(undefined, [1, 5]), made(undefined, [2, 3]))).toBe('1 0 2 2t 0t 1t');
      expect(list(made(undefined, [1, 3], 5), made(undefined, [2, 4], 1))).toBe('1 0 1t 0t');
    });
    it('draws trails first in what goes in one go', () => {
      expect(list(made(shared), made(shared))).toBe('0t 1t 0 1');
      expect(list(made(undefined, [0, 1]), made(undefined, [1, 2]))).toBe('0 0t 1 1t');
      expect(list(made(shared), made(s => { shared(s); s.renderer.renderMode = 'Mesh'; s.renderer.enableGPUInstancing = false; }))).toBe('0 1 0t 1t');
    });
    it('gives trails the queue of their own material', () => { expect(list(made(s => { s.renderer.trailMaterial.queueOffset = -1; }), made())).toBe('0t 0 1 1t'); });
    it('has no trails where both shaders are repeated by the graphics card', () => {
      const mesh = (on: boolean) => made(s => { s.renderer.renderMode = 'Mesh'; s.renderer.enableGPUInstancing = on; });
      expect([losesTrails(mesh(true).cfg), losesTrails(mesh(false).cfg), losesTrails(made().cfg)]).toEqual([true, false, false]);
    });
    it('tells which systems are tied', () => { expect(tiedGroups([made(), made(s => { s.renderer.sortingOrder = 1; }), made()], eye, ['Default'])).toEqual([[0, 2]]); });
  });
  it('measures a Local system by where its particles could go, a World system by where they are', () => {
    const one = (space: 'Local' | 'World') => at(0, 0, s => { s.main.simulationSpace = space; s.emission.bursts = [{ ...defaultBurst(), count: constant(1) }]; });
    // Speed 1 for 2 seconds: the middle is 1 away from the start.
    expect(drawn([one('Local'), at(0.5, 0, s => { s.main.startSpeed = constant(0); })])).toEqual([0, 1]);
    expect(drawn([one('World'), at(0.5, 0, s => { s.main.startSpeed = constant(0); })])).toEqual([1, 0]);
  });
  it('gives a box flying backwards the bounds Unity gives', () => {
    const b = predictedBounds(system(s => { s.main.startSpeed = constant(-2); Object.assign(s.shape, { enabled: true, shapeType: 'Box' }); }), { x: 0, y: -9.81, z: 0 }, { x: 1, y: 1, z: 1 }, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect([b.min.z, b.max.z]).toEqual([-4, 0.5]);
  });
});
