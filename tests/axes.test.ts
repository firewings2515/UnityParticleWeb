import { describe, expect, it } from 'vitest';
import { between, constant, defaultBurst, defaultSystem, makeEffect, parseEffect } from '../src/core/defaults';
import { Rng } from '../src/core/rng';
import { along } from '../src/core/shape';
import { makeBuffers, ParticleSim } from '../src/core/simulation';
import type { ParticleSystemConfig } from '../src/core/types';

// Expected values were captured from Unity 6000.3.31f1; see docs/BENCH.md.
const run = (steps: number, edit: (s: ParticleSystemConfig) => void) => {
  const s = defaultSystem();
  s.transform.rotation.x = 0; s.main.startLifetime = constant(20); s.main.startSpeed = constant(0); s.main.duration = 1.5;
  edit(s);
  const sim = new ParticleSim(s, 1);
  for (let i = 0; i < steps; i++) sim.step();
  const b = makeBuffers(sim.count);
  sim.write(b, { x: 0, y: 0, z: -10 });
  return { n: sim.count, b };
};
const ring = (steps: number, edit: (s: ParticleSystemConfig) => void) => {
  const { n, b } = run(steps, s => { Object.assign(s.shape, { shapeType: 'Circle', radiusThickness: 0, arcMode: 'Loop' }); edit(s); });
  return Array.from({ length: n }, (_, i) => Math.round((Math.atan2(b.posBlend[i * 4 + 1], b.posBlend[i * 4]) * 180 / Math.PI + 360) % 360) % 360);
};
const burst = (time: number, count: number) => ({ ...defaultBurst(), time, count: constant(count) });

describe('places along an arc', () => {
  it('goes round with the time of birth, through the end of a cycle', () => {
    expect(ring(120, () => {}).sort((a, b) => a - b)).toEqual([0, 36, 36, 72, 72, 108, 108, 144, 144, 180, 180, 216, 216, 252, 252, 288, 288, 324, 324]);
  });
  it('goes on during the start delay', () => {
    expect(ring(60, s => { s.main.startDelay = constant(0.25); })).toEqual([126, 162, 198, 234, 270, 306, 342]);
  });
  it('puts all of a burst but the last where the step began', () => {
    expect(ring(12, s => { s.emission.rateOverTime = constant(0); s.emission.bursts = [burst(0.105, 6)]; })).toEqual([42, 36, 36, 36, 36, 36]);
  });
  it('spreads a burst evenly', () => {
    const at = (arc: number) => ring(30, s => { s.shape.arcMode = 'BurstSpread'; s.shape.arc = arc; s.emission.rateOverTime = constant(0); s.emission.bursts = [burst(0.1, 8)]; }).sort((a, b) => a - b);
    expect(at(360)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(at(180)).toEqual([0, 26, 51, 77, 103, 129, 154, 180]);
  });
  it('snaps the rounds as a whole', () => {
    const t = { index: 0, of: 1, arc: 0, radius: 0 };
    expect(along('Loop', 0.13, 1.1, t, false, new Rng(1))).toBeCloseTo(0.04);
    expect(along('PingPong', 0.25, 1.3, t, true, new Rng(1))).toBeCloseTo(0.75);
  });
});

describe('separate axes', () => {
  it('draws a random of its own for every axis at birth', () => {
    const { n, b } = run(60, s => { s.main.startSize3D = true; s.main.startSize = s.main.startSizeY = between(0, 1); });
    expect(Array.from({ length: n }, (_, i) => Math.abs(b.misc[i * 4] - b.extra[i * 4]) > 0.01).filter(Boolean).length).toBeGreaterThan(n / 2);
  });
  it('turns about each axis, all reversed by Flip Rotation', () => {
    const { b } = run(30, s => {
      s.emission.rateOverTime = constant(0); s.emission.bursts = [burst(0, 1)]; s.main.flipRotation = 1; s.main.startRotation3D = true;
      s.main.startRotationX = constant(10); s.main.startRotationY = constant(20); s.main.startRotation = constant(30);
      s.rotationOverLifetime = { enabled: true, separateAxes: true, x: constant(60), y: constant(120), z: constant(180) };
    });
    expect([b.extra[1], b.extra[2], b.misc[1]].map(v => Math.round(v * 180 / Math.PI))).toEqual([-40, -80, -120]);
  });
  it('faces where it goes with Align To Direction', () => {
    const { b } = run(1, s => { s.emission.bursts = [burst(0, 1)]; Object.assign(s.shape, { shapeType: 'Box', alignToDirection: true, rotation: { x: 40, y: 20, z: 0 } }); });
    expect([b.extra[1], b.extra[2]].map(v => Math.round(v * 180 / Math.PI))).toEqual([40, 160]);
  });
  it('mirrors the asked share of the textures', () => {
    const { n, b } = run(80, s => { s.emission.rateOverTime = constant(500); s.renderer.flip = { x: 0.25, y: 1, z: 0 }; });
    const codes = Array.from({ length: n }, (_, i) => b.extra[i * 4 + 3]);
    expect(codes.every(c => c >= 2)).toBe(true);
    expect(codes.filter(c => c === 3).length / n).toBeCloseTo(0.25, 1);
  });
});

it('fills in what files from before version 3 do not say, and keeps Flip within 0..1', () => {
  const file = JSON.parse(JSON.stringify(makeEffect('old', [defaultSystem()]))), s = file.systems[0];
  file.version = 2;
  for (const k of ['startSize3D', 'startSizeY', 'startSizeZ', 'startRotation3D', 'startRotationX', 'startRotationY']) delete s.main[k];
  for (const k of ['arcMode', 'arcSpread', 'arcSpeed', 'donutRadius', 'radiusMode', 'radiusSpread', 'radiusSpeed', 'alignToDirection']) delete s.shape[k];
  for (const k of ['alignment', 'allowRoll', 'pivot', 'flip']) delete s.renderer[k];
  expect(parseEffect(JSON.stringify(file))).toEqual(makeEffect('old', [defaultSystem()]));
  s.renderer.flip = { x: 7, y: -1, z: 'a' };
  expect(parseEffect(JSON.stringify(file)).systems[0].renderer.flip).toEqual({ x: 1, y: 0, z: 0 });
});
