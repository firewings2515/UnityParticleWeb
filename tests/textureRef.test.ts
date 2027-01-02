import { describe, expect, it } from 'vitest';
import { defaultSystem, loadProblems, makeEffect, parseEffect } from '../src/core/defaults';
import { getMesh } from '../src/core/meshes';
import { IMAGE_REF, lookOf, withLook } from '../src/core/textureRef';
import { halved, hasMips, levelsOf } from '../src/render/textures';

const PNG = 'data:image/png;base64,AAAA';
describe('Texture settings in a reference', () => {
  it('goes there and back, and says nothing about the defaults', () => {
    const all = withLook(PNG, { wrapU: 'Clamp', wrapV: 'MirrorOnce', filter: 'Point', mips: false });
    expect(all).toBe('data:image/png;wrapu=clamp;wrapv=mirroronce;filter=point;mips=0;base64,AAAA');
    expect(lookOf(all)).toEqual({ wrapU: 'Clamp', wrapV: 'MirrorOnce', filter: 'Point', mips: false, aniso: 1, cube: false });
    expect(lookOf(withLook(PNG, { cube: true })).cube).toBe(true);
    expect(IMAGE_REF.test(all)).toBe(true);
    expect(withLook(all, { wrapU: 'Repeat', wrapV: 'Repeat', filter: 'Bilinear', mips: true })).toBe(PNG);
    expect(withLook('builtin:Glow', { filter: 'Point' })).toBe('builtin:Glow');
  });
  it('takes nothing else into a reference', () => {
    for (const bad of ['data:image/png;wrapu=no;base64,AAAA', 'data:image/svg+xml;base64,AAAA', 'data:image/png;x=1;base64,AAAA', 'data:image/png;base64,A"A']) expect(IMAGE_REF.test(bad)).toBe(false);
  });
});

describe('What a file asked for and did not get', () => {
  const load = (change: (s: any) => void, more = {}) => { const s: any = structuredClone(defaultSystem('One')); change(s); const e = parseEffect(JSON.stringify({ ...makeEffect('E', [s]), ...more })); return { s: e.systems[0], said: loadProblems() }; };
  it('has nothing to say about a file of its own', () => {
    expect(load(s => { s.trigger.enabled = true; s.trigger.colliders[0].shape = 'Capsule'; }).said).toEqual([]);
    expect(parseEffect(JSON.stringify({ format: 'unity-particle-web', version: 1, systems: [{}] })).systems.length).toBe(1);
    expect(loadProblems()).toEqual([]);
  });
  it('takes the name that Unity has for Particles', () => {
    const { s, said } = load(s => { s.trails.enabled = true; s.trails.mode = 'PerParticle'; });
    expect(s.trails.mode).toBe('Particles'); expect(said).toEqual([]);
  });
  it('names choices, numbers, shaders and pictures it had to change', () => {
    const { s, said } = load(s => { s.trails.mode = 'Lines'; s.renderer.renderMode = 'Hologram'; s.main.maxParticles = 1e6; s.main.startSize.mode = 'Odd'; s.renderer.material.shader = 'Not/There'; s.renderer.material.baseMap = 'C:/a.png'; });
    expect(s.renderer.renderMode).toBe('Billboard'); expect(s.main.maxParticles).toBe(50000);
    for (const part of ['Lines', 'Hologram', 'maxParticles', 'Odd', 'Not/There', 'C:/a.png']) expect(said.filter(x => x.startsWith('One：') && x.includes(part))).toHaveLength(1);
  });
  it('passes on what the exporter noted, and forgets it with the next file', () => {
    expect(load(() => {}, { notes: ['Lights 不支援', 5] }).said).toEqual(['Lights 不支援']);
    expect(load(() => {}).said).toEqual([]);
  });
});

it('keeps the vertices of a mesh from the exporter as they are', () => {
  const obj = '# UnityParticleWeb: one vertex per line\nv 0 0 0 1 0 0 0.5\nv -1 0 0 0 1 0 1\nv 0 1 0 0 0 1 0\nv 9 9 9 1 1 1 1\nvt 0 0\nvt 1 0\nvt 0 1\nvt 0 0\nvn 0 0 -1\nvn 0 0 -1\nvn 0 0 -1\nvn 0 0 -1\nusemtl 0\nf 3/3/3 1/1/1 2/2/2\n';
  const m = getMesh(`data:model/obj;name=A;base64,${btoa(obj)}`);
  expect(m.positions.map(v => v + 0)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0, -9, 9, 9]);
  expect(m.triangles).toEqual([2, 1, 0]);
  expect(m.colors).toEqual([1, 0, 0, 0.5, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1]);
});

it('carries the Aniso Level that counts, from 1 to 16', () => {
  const ref = withLook(PNG, { aniso: 9 });
  expect(ref).toBe('data:image/png;aniso=9;base64,AAAA'); expect(IMAGE_REF.test(ref)).toBe(true); expect(lookOf(ref).aniso).toBe(9);
  expect(withLook(ref, { aniso: 1 })).toBe(PNG);
  for (const bad of ['0', '1', '17', '99']) expect(IMAGE_REF.test(PNG.replace(';base64', `;aniso=${bad};base64`))).toBe(false);
});
it('tells a PNG that brings its smaller sizes', () => {
  const png = (type: string) => `data:image/png;aniso=9;base64,${btoa(`\x89PNG\r\n\x1a\n\0\0\0\rIHDR${'\0'.repeat(17)}\0\0\0\0${type}\0\0\0\0\0\0\0\0`)}`;
  expect(hasMips(png('miPs'))).toBe(true); expect(hasMips(png('IDAT'))).toBe(false); expect(hasMips('builtin:Ring')).toBe(false); expect(hasMips(PNG)).toBe(false);
});
it('halves plain numbers as Unity does: halves go up, and each size comes from what the one before it was ahead of rounding', () => {
  // 1, 2, 1, 2 is 1.5 and shows as 2; four of those are 1.5 again, where rounded ones would make 2 of 1.5 and 1.25.
  const red = [1, 2, 1, 1, 1, 2, 1, 2, 0, 0, 1, 1, 0, 1, 1, 1], all = halved(Uint8Array.from(red.flatMap(r => [r, 255, 0, 10])), 4, 4);
  expect(all.map(l => [l.width, l.height])).toEqual([[4, 4], [2, 2], [1, 1]]);
  expect([...all[1].data].filter((_, i) => i % 4 === 0)).toEqual([2, 1, 0, 1]);
  // (1.5 + 1.25 + 0.25 + 1) / 4 = 1
  expect([...all[2].data]).toEqual([1, 255, 0, 10]);
  expect(halved(new Uint8Array(16).fill(7), 4, 1).map(l => [l.width, l.height, l.data[0]])).toEqual([[4, 1, 7], [2, 1, 7], [1, 1, 7]]);
});
it('finds every level of a packed texture, where nothing is smaller than a block', () => {
  const bytes = (w: number, h: number) => Math.ceil(w / 4) * Math.ceil(h / 4) * 16, size = bytes(8, 4) + bytes(4, 2) + bytes(2, 1) + bytes(1, 1);
  const sides = levelsOf(Uint8Array.from({ length: size * 6 }, (_, i) => Math.floor(i / size)), 8, 4, 16, 6, 4);
  expect(sides.map(s => s.map(l => l.data.length))).toEqual(Array(6).fill([32, 16, 16, 16])); expect(sides.map(s => s[3].data[0])).toEqual([0, 1, 2, 3, 4, 5]);
  expect(sides[0].map(l => [l.width, l.height])).toEqual([[8, 4], [4, 2], [2, 1], [1, 1]]);
  expect(() => levelsOf(new Uint8Array(size), 8, 4, 16, 6, 4)).toThrow();
});
