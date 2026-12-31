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
  describe('as exported from Unity', () => {
    const head = '# UnityParticleWeb: one vertex per line\n', place = 'v 0 0 0\nv 1 0 0\nv 0 1 0\n', face = 'f 1 2 3\n';
    it('keeps its own tangents and further sets, in the axes of Unity', () => {
      const m = parseObj(head + place + '#t 1 0 0 -1\n#t 0 1 0 1\n#t 0 0 1 1\n#uv2 0.1 0.2\n#uv2 0.3 0.4\n#uv2 0.5 0.6\n#uv4 1 2\n#uv4 3 4\n#uv4 5 6\n' + face, 'x');
      expect(tangents(m)).toEqual([1, 0, 0, -1, 0, 1, 0, 1, 0, 0, 1, 1]);
      expect(m.uvs2).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]); expect(m.uvs3).toBeUndefined(); expect(m.uvs4).toEqual([1, 2, 3, 4, 5, 6]);
    });
    it('knows what it came without', () => {
      const m = parseObj(head + place + '#no tangents\n' + face, 'x');
      expect(m.bare).toBe(true); expect(tangents(m)).toEqual([]);
    });
    it('refuses sets that are not whole', () => {
      expect(() => parseObj(head + place + '#t 1 0 0 1\n' + face, 'x')).toThrow();
      expect(() => parseObj(head + place + '#uv2 a b\n#uv2 0 0\n#uv2 0 0\n' + face, 'x')).toThrow();
    });
    it('takes the comments of other files for comments', () => {
      const m = parseObj('# made by hand\n' + place + '#uv2 what\n' + face, 'x');
      expect(m.bare).toBeUndefined(); expect(m.uvs2).toBeUndefined();
    });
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
