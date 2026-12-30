import { describe, expect, it } from 'vitest';
import { defaultSystem } from '../src/core/defaults';
import { getMesh, registerMesh } from '../src/core/meshes';
import { ParticleSim } from '../src/core/simulation';
import { parseCapture, Playback } from '../src/compare/playback';
import { createParticleMaterial } from '../src/render/particleMaterial';
import { ParticleView } from '../src/render/particleView';

function sequence() {
  const data = new ArrayBuffer(36), view = new DataView(data);
  [0x31524655, 24, 2, 16, 9, 4, 0xd9ffd8ff, 4, 0xd9ffd8ff].forEach((v, i) => view.setUint32(i * 4, v, true));
  return data;
}

describe('reference playback', () => {
  it('indexes each JPEG without interpreting it as code', async () => {
    const clip = parseCapture(sequence());
    expect(clip).toMatchObject({ fps: 24, width: 16, height: 9 });
    expect(clip.frames).toHaveLength(2);
    expect(new Uint8Array(await clip.frames[1].arrayBuffer())).toEqual(new Uint8Array([255, 216, 255, 217]));
  });
  it('rejects invalid headers, short reads, corrupt and trailing data', () => {
    for (const n of [0, 19, 20, 31, 35]) expect(() => parseCapture(sequence().slice(0, n))).toThrow();
    for (const [i, v] of [[0, 0], [4, 0], [8, 5], [12, 0], [16, 99999], [20, 99999], [24, 0]]) {
      const data = sequence();
      new DataView(data).setUint32(i, v, true);
      expect(() => parseCapture(data)).toThrow();
    }
    const extra = new Uint8Array(37);
    extra.set(new Uint8Array(sequence()));
    expect(() => parseCapture(extra.buffer)).toThrow();
  });
  it('matches direct seeking after scrubbing both ways at a different frame rate', () => {
    const sim = new ParticleSim(defaultSystem(), 7), playback = new Playback([sim]);
    for (let i = 0; i <= 48; i++) playback.show(i, 24);
    expect(sim.time).toBeCloseTo(2);
    const count = sim.count;
    expect(count).toBeGreaterThan(0);
    playback.show(0, 24);
    expect(sim.time).toBe(0);
    playback.show(48, 24);
    expect(sim.count).toBe(count);
  });
});

describe('runtime resources', () => {
  it('releases a mesh without modifying the built-in cache', () => {
    const quad = getMesh('builtin:Quad'), handle = registerMesh(quad);
    expect(getMesh(handle.ref)).toBe(quad);
    handle.dispose();
    expect(getMesh(handle.ref).triangles).toHaveLength(0);
    expect(getMesh('builtin:Quad')).toBe(quad);
  });
  it('uses extra streams and disposes a supplied particle material', () => {
    const cfg = defaultSystem(), sim = new ParticleSim(cfg, 7), material = createParticleMaterial();
    // As one made before these were added.
    delete material.uniforms.uWhole; delete material.uniforms.uMatrix;
    const view = new ParticleView(cfg, sim, material);
    ParticleSim.seek([sim], 1);
    view.update({ x: 0, y: 0, z: -5 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 }, 0, 0);
    const mesh = view.object.children.find(c => 'material' in c && c.material === material);
    expect(mesh).toHaveProperty('geometry.attributes.iCustom1');
    let disposed = false;
    material.addEventListener('dispose', () => { disposed = true; });
    view.dispose();
    expect(disposed).toBe(true);
  });
});
