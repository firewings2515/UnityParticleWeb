import { describe, expect, it } from 'vitest';
import { defaultSystem } from '../src/core/defaults';
import { getMesh, meshSize, registerMesh } from '../src/core/meshes';
import { ParticleSim } from '../src/core/simulation';
import { parseCapture, Playback, tally, type Notes } from '../src/compare/playback';
import { boundsMesh, heatMap, matchLayers } from '../src/compare/tools';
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

describe('recordings that tell about themselves', () => {
  const at = { x: 0, y: 1, z: -6 }, layer = { name: 'One', seed: 6, shown: true, mesh: '', meshCenter: at, meshSize: at }, view = { position: at, rotation: at, size: 5, fov: 60 };
  const notes = { unity: '6000.3', mode: 'play', time: 2, orthographic: false, near: 0.1, far: 500, background: '#102030', light: { rotation: at, color: '#ffffff', ambient: '#363a42', intensity: 1, simple: true }, layers: [layer], cameras: [view, view], counts: [0, 3] };
  const told = (n: unknown) => {
    const text = new TextEncoder().encode(JSON.stringify(n)), all = new Uint8Array(40 + text.length), v = new DataView(all.buffer);
    all.set(new Uint8Array(sequence())); v.setUint32(0, 0x32524655, true); v.setUint32(36, text.length, true); all.set(text, 40);
    return all.buffer;
  };
  it('reads cameras and counts', () => expect(parseCapture(told(notes)).notes).toEqual(notes));
  it('reads the make of the processor', () => {
    for (const cpu of ['', 'intel', 'amd']) expect(parseCapture(told({ ...notes, cpu })).notes?.cpu).toBe(cpu);
    expect(() => parseCapture(told({ ...notes, cpu: 'other' }))).toThrow();
  });
  it('reads whether shaders could see the depth', () => {
    const maps = { depth: 0, opaque: -1, depthBlack: 1, opaqueBlack: -1, copy: 'AfterTransparents', asked: true, msaa: 4, reversedZ: true };
    expect(parseCapture(told({ ...notes, maps })).notes?.maps).toEqual(maps);
    for (const bad of [null, {}, { ...maps, depth: 2 }, { ...maps, copy: 3 }]) expect(() => parseCapture(told({ ...notes, maps: bad }))).toThrow();
    // Two levels, 2 and 1 wide: 6 sides of 4 and 1 pixels with 6 bytes each.
    const c = { x: 0, y: 0, z: 0, w: 1 }, around = { sh: Array(28).fill(0.1), sky: c, equator: c, ground: c, gloss: c, cube: btoa('\0'.repeat(180)), cubeSize: 2, mode: 'Skybox', fog: false, probes: false };
    expect(parseCapture(told({ ...notes, around })).notes?.around).toEqual(around);
    for (const bad of [null, { ...around, sh: [1] }, { ...around, cubeSize: 4 }, { ...around, cubeSize: 3 }, { ...around, gloss: null }]) expect(() => parseCapture(told({ ...notes, around: bad }))).toThrow();
    const globals = [{ name: '_Glow', value: [0.5] }, { name: '_Map', value: [] }];
    expect(parseCapture(told({ ...notes, globals })).notes?.globals).toEqual(globals);
    expect(() => parseCapture(told({ ...notes, globals: [{ name: '_Glow', value: ['1'] }] }))).toThrow();
  });
  it('rejects what does not add up', () => {
    for (const bad of [{ counts: [0] }, { cameras: [view] }, { background: 'url(x)' }, { near: 5, far: 1 }, { layers: [{ name: 3 }] }]) expect(() => parseCapture(told({ ...notes, ...bad }))).toThrow();
    expect(() => parseCapture(told(notes).slice(0, 60))).toThrow();
  });
  it('finds the layer of the same name, each one once', () => {
    const s = (name: string, particles = true) => ({ name, particles });
    // By where they are in Unity, although the exporter numbers those of one name.
    const at = (name: string, path: string) => ({ name, path, particles: true });
    expect(matchLayers([at('A', '/P#0/A#0'), at('A 2', '/Q#0/A#0'), at('B', '/B#0')], [at('A', '/Q#0/A#0'), at('A', '/P#0/A#0'), at('B', '/Z#0')])).toEqual([1, 0, 2]);
    expect(matchLayers([at('A', '/P#0/A#0'), at('A 2', '/Q#0/A#0')], [{ name: 'A' }, { name: 'A' }])).toEqual([0, 1]);
    expect(matchLayers([at('A', '/P#0/A#0')], [at('A', '/Q#0/A#0')])).toEqual([0]);
    expect(matchLayers([s('A', false), s('B'), s('A'), s('A'), s('C')], [{ name: 'Root' }, { name: 'A' }, { name: 'B' }, { name: 'A' }])).toEqual([-1, 2, 1, 3, -1]);
  });
  it('maps differences and counts those that show', () => {
    const a = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255, 200, 10, 10, 255, 10, 10, 10, 255]), b = new Uint8ClampedArray([10, 10, 10, 255, 18, 10, 10, 255, 0, 10, 10, 255, 19, 10, 10, 255]);
    const { over, mean } = heatMap(a, b);
    expect(over).toBe(0.5); expect(mean).toBeCloseTo((8 + 200 + 9) / 12);
    expect([...a]).toEqual([0, 0, 0, 255, 0, 0, 96, 255, 255, 0, 0, 255, expect.any(Number), 255, 0, 255]);
  });
  it('tells how much of what can be seen is off, and which side is empty', () => {
    const row = (...on: number[]) => new Uint8ClampedArray(Array.from({ length: 100 }, (_, i) => (on.includes(i) ? [255, 255, 255, 255] : [16, 16, 16, 255])).flat());
    expect(heatMap(row(0, 1), row(1, 2), '#101010')).toMatchObject({ over: 0.02, drawn: 2 / 3, areaA: 0.02, areaB: 0.02 });
    expect(heatMap(row(0), row(), '#101010')).toMatchObject({ over: 0.01, drawn: 1, areaA: 0.01, areaB: 0 });
    expect(heatMap(row(), row(), '#101010').drawn).toBe(0);
    expect(heatMap(row(0), row(0)).drawn).toBeNull();
    const one = (...c: number[]) => new Uint8ClampedArray([...c, 255, 16, 16, 16, 255]);
    expect(heatMap(one(100, 100, 100), one(110, 95, 100), '#101010')).toMatchObject({ shift: [10, -5, 0], alone: 0 });
    expect(heatMap(row(0, 1), row(1, 2), '#101010')).toMatchObject({ shift: [0, 0, 0], alone: 2 / 3 });
  });
  it('draws bounds as large as the mesh', () => {
    for (const name of ['Cube', 'Capsule', 'Quad']) { const m = getMesh(`builtin:${name}`); expect(meshSize(boundsMesh(m))).toMatchObject({ center: meshSize(m).center, half: meshSize(m).half }); }
  });
});

it('tells where the numbers of particles first differ in a recording, and by how much on average', () => {
  const s = defaultSystem('A'), sim = new ParticleSim(s, 5), counts: number[] = [];
  for (let f = 0; f < 40; f++) { if (f) { sim.step(); sim.step(); } counts.push(0, sim.count); }
  const run = (list: number[], match: number[]) => { const g = tally([new ParticleSim(s, 5)], 30, { layers: [{}, {}], counts: list } as unknown as Notes, match); for (;;) { const r = g.next(); if (r.done) return r.value; } };
  expect(run(counts, [1])[0]).toMatchObject({ first: -1 });
  expect(run(counts, [-1])[0]).toBeNull();
  const other = [...counts]; other[2 * 25 + 1]++;
  const t = run(other, [1])[0]!;
  expect(t.first).toBe(25); expect(t.unity - t.web).toBe(1); expect(t.at[1] - t.at[0]).toBe(1);
});
