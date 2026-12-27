import { describe, expect, it } from 'vitest';
import { dataMaps, defaultSystem, materialMaps, parseEffect } from '../src/core/defaults';
import { getMesh, parseObj, tangents } from '../src/core/meshes';
import { PRESETS } from '../src/core/presets';

describe('meshes', () => {
  it('reads OBJ files with comments behind the numbers', () => {
    const m = parseObj('v 0 0 0 # first\nv 1 0 0\nv 0 1 0\nf 1 2 3 # face', 'x');
    expect(m.positions).toEqual([-0, 0, 0, -1, 0, 0, -0, 1, 0]);
    expect(m.triangles.length).toBe(3);
  });
  it('gives a quad the tangents that Unity gives its own', () => {
    const t = tangents(getMesh('builtin:Quad'));
    for (let i = 0; i < t.length; i += 4) { expect(t[i]).toBeCloseTo(1); expect(t[i + 3]).toBe(-1); }
  });
  it('has a unit tangent across every normal, without a texture layout too', () => {
    for (const m of [getMesh('builtin:Sphere'), parseObj('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3', 'x')]) {
      const t = tangents(m);
      for (let i = 0; i < m.normals.length / 3; i++) {
        expect(Math.hypot(t[i * 4], t[i * 4 + 1], t[i * 4 + 2])).toBeCloseTo(1);
        expect(t[i * 4] * m.normals[i * 3] + t[i * 4 + 1] * m.normals[i * 3 + 1] + t[i * 4 + 2] * m.normals[i * 3 + 2]).toBeCloseTo(0);
      }
    }
  });
});

describe('materials', () => {
  const lit = () => { const s = defaultSystem(); Object.assign(s.renderer.material, { shader: 'Universal Render Pipeline/Particles/Lit', normalMap: 'builtin:Smoke', specularMap: 'builtin:Spark' }); return s; };
  it('only loads the maps that the shader reads', () => {
    const s = lit();
    expect(dataMaps(s.renderer.material)).toEqual(['builtin:Smoke', 'builtin:Spark']);
    s.renderer.material.shader = 'Universal Render Pipeline/Particles/Unlit';
    expect(dataMaps(s.renderer.material)).toEqual([]);
    s.renderer.material.distortion = true;
    expect(materialMaps(s)).toContain('builtin:Smoke');
    expect(materialMaps(s)).not.toContain('builtin:Spark');
  });
  it('fills in what files from before did not have, and keeps numbers within limits', () => {
    const e = JSON.parse(JSON.stringify(Object.values(PRESETS)[1]()));
    const m = e.systems[0].renderer.material;
    for (const k of ['normalMap', 'softParticles', 'softFar', 'metallic', 'specularColor', 'distortion']) delete m[k];
    m.smoothness = 9;
    delete e.systems[0].renderer.normalDirection;
    const r = parseEffect(JSON.stringify(e)).systems[0].renderer;
    expect(r.normalDirection).toBe(1);
    expect(r.material).toMatchObject({ normalMap: '', softParticles: false, softFar: 1, metallic: 0, distortion: false, smoothness: 1 });
  });
});
