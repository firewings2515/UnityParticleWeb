import { describe, expect, it } from 'vitest';
import { births, chance, follow, judge } from '../src/compare/births';
import type { Tape } from '../src/compare/replay';
import { between, constant, defaultBurst, defaultSystem, loadProblems, makeEffect, MAX_NODES, parseEffect } from '../src/core/defaults';
import { placeAll } from '../src/core/hierarchy';
import { AGE, DEAD, FIELDS, LIFE, ParticleSim } from '../src/core/simulation';
import type { ParticleSystemConfig } from '../src/core/types';

const make = (edit: (s: ParticleSystemConfig) => void = () => {}) => {
  const s = defaultSystem('A');
  Object.assign(s.main, { startLifetime: between(0.2, 0.8), duration: 1, loop: true, prewarm: false });
  s.emission.rateOverTime = constant(20); s.emission.bursts = [];
  edit(s);
  return s;
};
/** Stands in for Unity: the same simulation with other random numbers. */
function tapeOf(s: ParticleSystemConfig, seed: number, steps = 120): Tape {
  const sim = new ParticleSim(s, seed, placeAll([s])[0]) as unknown as { count: number; data: Float32Array; seeds: Uint32Array; step(): void }, all: { seed: number; life: number; left: number }[][] = [];
  for (let k = 0; k < steps; k++) {
    if (k) sim.step();
    all.push(Array.from({ length: sim.count }, (_, i) => { const d = sim.data.subarray(i * FIELDS); return { seed: sim.seeds[i], life: d[LIFE], left: d[DEAD] ? 0 : d[LIFE] * (1 - d[AGE] / 100) }; }));
  }
  return { steps, lives: (k: number) => all[k], get: (k: number) => ({ count: all[k].length }) } as unknown as Tape;
}
const full = (web: ParticleSystemConfig, tape: Tape) => { const g = judge([web], placeAll([web]), [1], tape, [0]); for (;;) { const r = g.next(); if (r.done) return r.value[0]; } };
const why = (web: ParticleSystemConfig, tape: Tape) => full(web, tape)!.verdict;

describe('Why numbers of particles differ', () => {
  it('knows when only random lifetimes are behind it', () => {
    for (const prewarm of [false, true]) { const s = make(s => { s.main.prewarm = prewarm; }); expect(why(s, tapeOf(s, 99))).toBe('life'); }
  });
  it('does not blame chance for a different rate, a missing burst or a wrong range of lifetimes', () => {
    const s = make();
    expect(why(s, tapeOf(make(s => { s.emission.rateOverTime = constant(15); }), 99))).toBe('wrong');
    expect(why(s, tapeOf(make(s => { s.emission.bursts = [{ ...defaultBurst(), time: 0.3, count: constant(4) }]; }), 99))).toBe('wrong');
    expect(why(s, tapeOf(make(s => { s.main.startLifetime = between(0.2, 1.4); }), 99))).toBe('wrong');
    const fixed = make(s => { s.main.startLifetime = constant(0.5); });
    expect(why(fixed, tapeOf(fixed, 99))).toBe('same');
    expect(why(fixed, tapeOf(make(s => { s.main.startLifetime = constant(0.6); }), 99))).toBe('wrong');
  });
  it('leaves other random numbers open', () => {
    const s = make(s => { s.emission.rateOverTime = between(5, 30); });
    expect(chance(s)).toEqual({ life: true, other: true });
    expect(why(s, tapeOf(s, 99))).toBe('chance');
  });
  it('tells raw steps from those that are left with the lifetimes of Unity', () => {
    const s = make(), r = full(s, tapeOf(s, 99))!;
    expect(r.raw.wrong).toBeGreaterThan(0); expect(r.raw.first).toBeGreaterThan(0); expect(r.raw.at[0] - r.raw.at[1]).not.toBe(0); expect(r.raw.most).not.toBe(0);
    expect(r.fitted).toEqual({ wrong: 0, first: -1, at: [0, 0], most: 0 }); expect(r.unpaired).toEqual({ web: 0, unity: 0 }); expect(r.outside).toBe(0);
  });
  it('counts births that only one had, and lifetimes that cannot be', () => {
    const s = make(), extra = tapeOf(make(s => { s.emission.bursts = [{ ...defaultBurst(), time: 0.3, count: constant(4) }]; }), 99, 60), r = full(s, extra)!;
    expect(r.unpaired!.unity).toBe(4); expect(r.fitted!.wrong).toBeGreaterThan(0); expect(r.fitted!.most).toBeLessThan(0);
    expect(full(make(s => { s.emission.bursts = [{ ...defaultBurst(), time: 0.3, count: constant(4) }]; }), tapeOf(s, 99, 60))!.unpaired!.web).toBe(4);
    expect(full(s, tapeOf(make(s => { s.main.startLifetime = between(0.2, 1.4); }), 99))!.outside).toBeGreaterThan(5);
    const fixed = make(s => { s.main.startLifetime = constant(0.5); });
    expect(full(fixed, tapeOf(make(s => { s.main.startLifetime = constant(0.6); }), 99))).toMatchObject({ fitted: null, verdict: 'wrong' });
  });
  it('can be started over', () => {
    const s = make(), tape = tapeOf(s, 99), place = placeAll([s])[0], sim = new ParticleSim(s, 1, place), run = () => { sim.reset(); return Array.from({ length: 60 }, () => (sim.step(), sim.count)); };
    follow(sim, births(s, place, tape, 0));
    expect(run()).toEqual(run());
  });
});

describe('Reading', () => {
  const read = (n: number, edit: (s: ParticleSystemConfig) => void = () => {}) => parseEffect(JSON.stringify(makeEffect('Many', Array.from({ length: n }, () => make(edit))))).systems;
  it('takes more than 32 objects, says so where it stops, and keeps where they were in Unity', () => {
    expect(read(100, s => { s.path = '/A#0'; }).map(s => s.path)).toEqual(Array(100).fill('/A#0')); expect(loadProblems()).toEqual([]);
    expect(read(MAX_NODES + 1)).toHaveLength(MAX_NODES); expect(loadProblems()[0]).toContain(String(MAX_NODES + 1));
  });
  it('leaves Max Particles 0 as it is', () => { expect(read(1, s => { s.main.maxParticles = 0; })[0].main.maxParticles).toBe(0); expect(loadProblems()).toEqual([]); });
});

describe('Max Particles 0', () => {
  it('never emits, in any mode', () => {
    for (const ringBufferMode of ['Disabled', 'PauseUntilReplaced', 'LoopUntilReplaced'] as const) for (const prewarm of [false, true]) {
      const s = make(s => { Object.assign(s.main, { maxParticles: 0, ringBufferMode, prewarm }); s.emission.rateOverDistance = constant(5); s.emission.bursts = [{ ...defaultBurst(), count: constant(9) }]; });
      const sim = new ParticleSim(s, 1);
      for (let i = 0; i < 90; i++) { sim.step(); expect(sim.count).toBe(0); }
    }
  });
});
