import { describe, expect, it } from 'vitest';
import { evalCurve, evalGradient, evalMinMax } from '../src/core/curve';
import { between, constant, curve, defaultBurst, defaultSystem, gradient, key, linearKeys, makeEffect, parseEffect, growing, spinning } from '../src/core/defaults';
import { quatEuler, rotate } from '../src/core/math';
import { PRESETS } from '../src/core/presets';
import { Rng } from '../src/core/rng';
import { sampleShape } from '../src/core/shape';
import { makeBuffers, ParticleSim } from '../src/core/simulation';
import type { InstanceBuffers } from '../src/core/simulation';
import type { ParticleSystemConfig } from '../src/core/types';

const buffers = (n = 1000): InstanceBuffers => makeBuffers(n);
const cam = { x: 0, y: 0, z: -10 };
const run = (s: ParticleSystemConfig, t: number, seed = 7) => { const sim = new ParticleSim(s, seed); sim.seek(t); return sim; };
const snapshot = (sim: ParticleSim) => { const b = buffers(); const n = sim.write(b, cam); return [n, ...b.posBlend.slice(0, n * 4), ...b.misc.slice(0, n * 4), ...b.color.slice(0, n * 4)]; };
/** One stationary particle, so individual modules can be checked in isolation. */
const single = (edit: (s: ParticleSystemConfig) => void = () => {}) => {
  const s = defaultSystem();
  s.main.startSpeed = constant(0); s.main.startLifetime = constant(2); s.main.loop = false;
  s.shape.enabled = false;
  s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [{ ...defaultBurst(), count: constant(1) }] };
  edit(s);
  return s;
};

describe('curves', () => {
  it('interpolates, clamps and steps', () => {
    expect(evalCurve(linearKeys(0, 2), 0.25)).toBeCloseTo(0.5);
    expect(evalCurve(linearKeys(1, 2), 5)).toBe(2);
    expect(evalCurve([key(0, 3, null), key(1, 9, null)], 0.99)).toBe(3);
  });
  it('weighted tangents with weight 1/3 match the unweighted curve', () => {
    const a = [key(0, 0, 2), key(1, 1, -1)], b = a.map((k) => ({ ...k, weightedMode: 3 }));
    for (const t of [0.1, 0.37, 0.8]) expect(evalCurve(b, t)).toBeCloseTo(evalCurve(a, t), 4);
  });
  it('random modes stay between bounds', () => {
    expect(evalMinMax(between(2, 4), 0, 0.5)).toBe(3);
    const two = { ...curve(linearKeys(1, 1), 10), mode: 'TwoCurves' as const };
    expect(evalMinMax(two, 0.5, 0.25)).toBeCloseTo(2.5);
  });
  it('gradients interpolate colour and alpha separately', () => {
    const c = evalGradient(gradient([[0, 0, 0, 0], [1, 1, 0, 0]], [[0, 1], [0.5, 0]]), 0.25, { r: 0, g: 0, b: 0, a: 0 });
    expect(c.r).toBeCloseTo(0.25); expect(c.a).toBeCloseTo(0.5);
  });
});

describe('orientation and shapes', () => {
  it('rotation -90 on X makes +Z point up, as in a new Unity particle object', () => {
    const v = rotate(quatEuler({ x: -90, y: 0, z: 0 }), { x: 0, y: 0, z: 1 });
    expect(v.y).toBeCloseTo(1); expect(v.z).toBeCloseTo(0);
  });
  it('cone directions stay within the angle', () => {
    const s = defaultSystem().shape, rng = new Rng(1);
    for (let i = 0; i < 500; i++) expect(Math.acos(sampleShape(s, rng)!.dir.z) * 180 / Math.PI).toBeLessThanOrEqual(25.001);
  });
  it('sphere radiusThickness 0 emits from the surface only', () => {
    const s = { ...defaultSystem().shape, shapeType: 'Sphere' as const, radius: 2, radiusThickness: 0 }, rng = new Rng(2);
    for (let i = 0; i < 100; i++) { const p = sampleShape(s, rng)!.pos; expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(2); }
  });
});

describe('simulation', () => {
  it('the same seed replays identically and other seeds differ', () => {
    for (const make of Object.values(PRESETS)) for (const s of make().systems) {
      const a = snapshot(run(s, 0.4));
      expect(snapshot(run(s, 0.4))).toEqual(a);
      if (a[0] > 1) expect(snapshot(run(s, 0.4, 8))).not.toEqual(a);
    }
  });
  it('scrubbing equals stepping', () => {
    const s = PRESETS['火焰 Fire']().systems[0], a = new ParticleSim(s, 3);
    for (let i = 0; i < 90; i++) a.step();
    expect(snapshot(a)).toEqual(snapshot(run(s, 1.5, 3)));
  });
  it('emits rate * time and respects maxParticles', () => {
    const s = defaultSystem();
    expect(Math.abs(run(s, 3).count - 30)).toBeLessThanOrEqual(1);
    expect(Math.abs(run(s, 20).count - 50)).toBeLessThanOrEqual(1); // rate 10 * lifetime 5
    s.main.maxParticles = 12;
    expect(run(s, 4).count).toBe(12);
  });
  it('fires bursts once per cycle, repeats them, and restarts with the loop', () => {
    const s = single((c) => { c.main.startLifetime = constant(100); c.main.duration = 1; });
    s.emission.bursts = [{ ...defaultBurst(), count: constant(5), cycleCount: 3, repeatInterval: 0.2 }];
    expect(run(s, 0.1).count).toBe(5);
    expect(run(s, 0.9).count).toBe(15);
    expect(run(s, 3).count).toBe(15);
    s.main.loop = true;
    expect(run(s, 2.9).count).toBe(45);
  });
  it('honours start delay, and prewarm starts full', () => {
    const s = defaultSystem();
    s.main.startDelay = constant(1);
    expect(run(s, 0.9).count).toBe(0);
    expect(run(s, 1.5).count).toBeGreaterThan(3);
    s.main.prewarm = true;
    expect(run(s, 0).count).toBeGreaterThan(45);
  });
  it('gravity pulls down in world Y for both simulation spaces', () => {
    for (const space of ['Local', 'World'] as const) {
      const b = buffers();
      run(single((s) => { s.main.gravityModifier = constant(1); s.main.simulationSpace = space; }), 1).write(b, cam);
      expect(b.posBlend[1]).toBeGreaterThan(-5.1); expect(b.posBlend[1]).toBeLessThan(-4.7);
      expect(b.posBlend[0]).toBeCloseTo(0); expect(b.posBlend[2]).toBeCloseTo(0);
    }
  });
  it('applies size, rotation and sheet frames over lifetime', () => {
    const s = single((c) => {
      c.sizeOverLifetime = growing(curve(linearKeys(0, 1), 4));
      c.rotationOverLifetime = spinning(constant(90));
      Object.assign(c.textureSheetAnimation, { enabled: true, numTilesX: 4, numTilesY: 4 });
    });
    const b = buffers();
    run(s, 1).write(b, cam);
    expect(b.misc[0]).toBeCloseTo(2, 1);
    expect(b.misc[1]).toBeCloseTo(Math.PI / 2, 1);
    expect(Math.abs(b.misc[2] - 8)).toBeLessThanOrEqual(1);
  });
  it('sorts by distance, furthest first', () => {
    const s = defaultSystem(); s.renderer.sortMode = 'Distance';
    const b = buffers(), n = run(s, 4).write(b, cam);
    const d = Array.from({ length: n }, (_, i) => Math.hypot(b.posBlend[i * 4], b.posBlend[i * 4 + 1], b.posBlend[i * 4 + 2] + 10));
    for (let i = 1; i < n; i++) expect(d[i]).toBeLessThanOrEqual(d[i - 1] + 1e-3);
  });
  it('survives extreme emission settings', () => {
    const s = defaultSystem();
    s.emission.rateOverTime = constant(1e12);
    s.emission.bursts = [{ ...defaultBurst(), cycleCount: 0, repeatInterval: 0.01, count: constant(1e12) }];
    expect(run(s, 1).count).toBe(1000);
  });
});

describe('files', () => {
  it('round-trips every preset', () => {
    for (const make of Object.values(PRESETS)) { const e = make(); expect(parseEffect(JSON.stringify(e))).toEqual(e); }
  });
  it('repairs bad values and rejects foreign files', () => {
    const e = JSON.parse(JSON.stringify(makeEffect('x', [defaultSystem()])));
    Object.assign(e.systems[0].main, { duration: -5, maxParticles: 1e9, loop: 'yes', simulationSpace: 'Moon' });
    e.systems[0].renderer.material.baseMap = 'https://example.com/track.png';
    const s = parseEffect(JSON.stringify(e)).systems[0];
    expect([s.main.duration, s.main.maxParticles, s.main.loop, s.main.simulationSpace]).toEqual([0.05, 50000, true, 'Local']);
    expect(s.renderer.material.baseMap).toBe('builtin:Default-Particle');
    expect(() => parseEffect('{"a":1}')).toThrow();
    expect(() => parseEffect('nope')).toThrow();
  });
});
