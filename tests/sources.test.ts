import { describe, expect, it } from 'vitest';
import { defaultSystem, emptyNode, makeEffect, parseEffect } from '../src/core/defaults';
import { placeAll } from '../src/core/hierarchy';
import { images } from '../src/core/images';
import { parseObj } from '../src/core/meshes';
import { FIXED_STEP, ParticleSim, makeBuffers } from '../src/core/simulation';
import type { ParticleSystemConfig } from '../src/core/types';

const POINT = `data:model/obj;name=p;base64,${btoa('v -1 0.5 0.25\nvn 0 0.6 0.8\nf 1//1 1//1 1//1')}`;
function scene(kind: 'MeshRenderer' | 'SkinnedMeshRenderer' | 'SpriteRenderer', set: (p: ParticleSystemConfig, s: ParticleSystemConfig) => void) {
  const s = emptyNode('Body'), p = defaultSystem('P');
  s.source.kind = kind; s.source.mesh = POINT; s.source.model = 'builtin:Bending Tube';
  Object.assign(p.shape, { shapeType: kind, source: 'Body' });
  p.main.startSpeed.constantMax = 0; p.main.startLifetime.constantMax = 100;
  p.emission.rateOverTime.constantMax = 60;
  set(p, s);
  const nodes = [p, s], places = placeAll(nodes), sims = nodes.map((c, i) => new ParticleSim(c, 1, places[i]));
  ParticleSim.link(nodes, sims);
  return { p, s, sims, run(steps: number) { ParticleSim.seek(sims, steps * FIXED_STEP); const b = makeBuffers(sims[0].count); sims[0].write(b, { x: 0, y: 0, z: -10 }); return b; } };
}
const near = (a: ArrayLike<number>, b: number[]) => b.forEach((v, i) => expect(a[i]).toBeCloseTo(v, 3));

describe('emission from renderers, as measured in Unity', () => {
  const place = (s: ParticleSystemConfig) => { s.transform.position = { x: 3, y: 1, z: 2 }; s.transform.scale = { x: 2, y: 3, z: 5 }; };
  const raw = (c: ReturnType<typeof scene>) => { c.run(1); return Array.from((c.sims[0] as unknown as { data: Float32Array }).data.slice(0, 3)); };
  it('takes the scale of a MeshRenderer into the simulation, unless Scaling Mode is Hierarchy', () => {
    near(raw(scene('MeshRenderer', (_, s) => place(s))), [2, 1.5, 1.25]);
    near(raw(scene('MeshRenderer', (p, s) => { place(s); p.main.scalingMode = 'Hierarchy'; })), [1, 0.5, 0.25]);
    near(raw(scene('MeshRenderer', (p, s) => { place(s); p.main.simulationSpace = 'World'; })), [5, 2.5, 3.25]);
  });
  it('ignores the place of the system itself', () => {
    near(raw(scene('MeshRenderer', (p, s) => { place(s); p.main.simulationSpace = 'World'; p.transform.position.x = 50; p.transform.scale.x = 0; })), [5, 2.5, 3.25]);
  });
  it('emits by the distance that the renderer covers', () => {
    const c = scene('MeshRenderer', p => { p.emission.rateOverTime.constantMax = 0; p.emission.rateOverDistance.constantMax = 10; });
    c.sims[1].path = t => ({ x: t * 12, y: 0, z: 0 });
    c.run(4); expect(c.sims[0].count).toBeGreaterThanOrEqual(5);
    c.sims[1].path = null; c.sims[0].path = t => ({ x: t * 12, y: 0, z: 0 });
    c.run(4); expect(c.sims[0].count).toBe(0);
  });
  it('follows the bones of a skinned mesh', () => {
    // 30 steps in, the upper half leans over by 75 degrees; the clip has the lower bone stand still.
    const c = scene('SkinnedMeshRenderer', p => { p.emission.rateOverTime.constantMax = 0; p.emission.bursts = [{ time: 0.49, count: { ...p.main.startSpeed, constantMax: 400 }, cycleCount: 1, repeatInterval: 1, probability: 1 }]; });
    const b = c.run(30); let low = Infinity, left = 0;
    for (let i = 0; i < c.sims[0].count; i++) { left = Math.min(left, b.posBlend[i * 4]); low = Math.min(low, b.posBlend[i * 4 + 1]); }
    expect(c.sims[0].count).toBe(400); expect(left).toBeLessThan(-0.9); expect(low).toBeCloseTo(0, 3);
  });
  it('spreads over a sprite by pixels per unit and pivot', () => {
    images.set('builtin:Default-Particle', { width: 8, height: 4, data: new Uint8Array(128) });
    const c = scene('SpriteRenderer', (p, s) => { s.source.pixelsPerUnit = 4; s.source.pivot = { x: 0.25, y: 0.5 }; p.shape.meshSpawnMode = 'Loop'; }), b = c.run(4);
    near(b.posBlend, [-0.5, 0.5, 0]); near(b.posBlend.slice(4), [1.5, 0.5, 0]); images.clear();
  });
  it('colours by the material when the mesh has no colours', () => {
    const c = scene('MeshRenderer', (_, s) => { s.source.color = { r: 1, g: 0.5, b: 0, a: 1 }; }), b = c.run(1);
    near(b.color, [1, 128 / 255, 0]);
  });
  it('emits from the origin while there is nothing to emit from', () => near(raw(scene('MeshRenderer', (_, s) => { s.name = 'Other'; })), [0, 0, 0]));
});
it('reads vertex colours and submeshes of an OBJ', () => {
  const m = parseObj('v 0 0 0 1 0 0\nv 1 0 0 0 1 0\nv 0 1 0 0 0 1\nusemtl a\nf 1 2 3\nusemtl b\nf 3 2 1\nusemtl a\nf 1 3 2', 'x');
  expect(m.groups).toEqual([0, 2]); expect(m.colors!.length).toBe(m.positions.length / 3 * 4); expect(m.colors!.slice(0, 4)).toEqual([1, 0, 0, 1]);
});
it('opens files from before there were sources', () => {
  const old = JSON.parse(JSON.stringify(makeEffect('x', [defaultSystem()]))); old.version = 4; delete old.systems[0].source; delete old.systems[0].shape.useMeshColors;
  const s = parseEffect(JSON.stringify(old)).systems[0]; expect(s.source.kind).toBe('None'); expect(s.shape.useMeshColors).toBe(true);
});
