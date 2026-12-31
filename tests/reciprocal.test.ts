import { afterEach, describe, expect, it } from 'vitest';
import { processorOf } from '../src/compare/births';
import type { Tape } from '../src/compare/replay';
import { constant, defaultBurst, defaultSystem } from '../src/core/defaults';
import { placeAll } from '../src/core/hierarchy';
import { reciprocal, setProcessor, type Processor } from '../src/core/reciprocal';
import { ParticleSim } from '../src/core/simulation';

const f = Math.fround;
afterEach(() => setProcessor('intel'));

/** Particles after each of 121 steps. */
function counts(life: number, rate: number, bursts: number, loop: boolean, on: Processor) {
  setProcessor(on);
  const s = defaultSystem('A');
  Object.assign(s.main, { startLifetime: constant(life), duration: 0.5, loop, prewarm: false });
  s.emission.rateOverTime = constant(rate);
  s.emission.bursts = bursts ? [{ ...defaultBurst(), time: 0, count: constant(bursts) }] : [];
  const sim = new ParticleSim(s, 1, placeAll([s])[0]);
  return Array.from({ length: 121 }, (_, i) => { if (i) sim.step(); return sim.count; });
}

describe('One over a lifetime', () => {
  it('comes out as Unity told it on either processor', () => {
    expect(f(1 / reciprocal(f(0.15), 'intel'))).toBe(0.15000002086162567);
    expect(f(1 / reciprocal(f(0.15), 'amd'))).toBe(0.15000000596046448);
  });
  it('is never further off than two places', () => {
    const at = (v: number) => new Int32Array(new Float32Array([v]).buffer)[0];
    for (const on of ['intel', 'amd'] as const) for (let v = 0.01; v < 200; v *= 1.0037) expect(Math.abs(at(reciprocal(f(v), on)) - at(f(1 / v)))).toBeLessThanOrEqual(2);
  });
  it('stays finite for lifetimes out of the ordinary', () => { for (const v of [1e-40, 1e35]) expect(reciprocal(v)).toBe(f(1 / v)); });
});

describe('A lifetime of a whole number of steps', () => {
  for (const steps of [8, 9, 10]) for (const [rate, burst, loop] of [[0, 1, true], [12, 0, true], [12, 1, true], [12, 1, false]] as const)
    it(`of ${steps}, rate ${rate}, burst ${burst}, ${loop ? 'looping' : 'once'}: the processor decides about the last step only`, () => {
      const life = steps / 60, less = counts(life - 1e-4, rate, burst, loop, 'intel'), more = counts(life + 1e-4, rate, burst, loop, 'intel');
      // Slightly off, both agree.
      expect(counts(life - 1e-4, rate, burst, loop, 'amd')).toEqual(less);
      expect(counts(life + 1e-4, rate, burst, loop, 'amd')).toEqual(more);
      for (const on of ['intel', 'amd'] as const) counts(life, rate, burst, loop, on).forEach((n, i) => { expect(n).toBeGreaterThanOrEqual(Math.min(less[i], more[i])); expect(n).toBeLessThanOrEqual(Math.max(less[i], more[i])); });
    });
  it('of 0.15 s keeps the particle for its ninth step on Intel, gone on AMD', () => {
    expect(counts(0.15, 0, 1, true, 'intel').slice(7, 11)).toEqual([1, 1, 1, 0]);
    expect(counts(0.15, 0, 1, true, 'amd').slice(7, 11)).toEqual([1, 1, 0, 0]);
  });
});

describe('The processor of a recording', () => {
  const tape = (lives: number[]) => ({ steps: 1, lives: () => lives.map((life, seed) => ({ seed, life, left: life })) }) as unknown as Tape;
  const random = defaultSystem('R');
  random.main.startLifetime = { ...constant(3), mode: 'TwoConstants', constantMin: 1, constantMax: 3 };
  it('shows in the lifetimes it told', () => {
    for (const on of ['intel', 'amd'] as const) {
      const fixed = defaultSystem('F'); fixed.main.startLifetime = constant(0.15);
      expect(processorOf(tape([f(1 / reciprocal(f(0.15), on))]), [fixed], [0])).toBe(on);
    }
  });
  it('is what the recording says, if it does', () => { for (const said of ['intel', 'amd'] as const) expect(processorOf(tape([]), [random], [0], said)).toBe(said); });
  it('is not guessed from nothing', () => expect(processorOf(tape([]), [random], [0])).toBeNull());
});

describe('Prewarming for long', () => {
  it('comes to an end, however long a lifetime is', () => {
    for (const simulationSpace of ['Local', 'World'] as const) for (const [life, duration] of [[1e6, 1], [1e5, 5], [1000, 0.05]]) {
      const s = defaultSystem('A');
      Object.assign(s.main, { startLifetime: constant(life), duration, prewarm: true, simulationSpace, maxParticles: 50 });
      expect(new ParticleSim(s, 1, placeAll([s])[0]).count).toBe(50);
    }
  }, 20000);
});
