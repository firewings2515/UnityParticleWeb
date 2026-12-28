import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { animate, treeWeights } from '../src/core/animator';
import { defaultState, defaultSystem, emptyNode, makeEffect, parseEffect } from '../src/core/defaults';
import { placeAll } from '../src/core/hierarchy';
import { images } from '../src/core/images';
import { blend, getModel, NO_CLIP, parseModel, play, resting, type ModelData } from '../src/core/model';
import { outlineOf, whole } from '../src/core/outline';
import { modelPose, morphed, posed, rootBox, spriteMesh } from '../src/core/surface';
import morph from './fixtures/morph.fbx?raw';
import type { AnimatorState } from '../src/core/types';
import { convert, loadModel } from '../src/render/modelLoader';
import { packModels, packOutlines } from '../src/unity/exportUnity';

const model = (): ModelData => {
  const m = structuredClone(getModel('builtin:Bending Tube')!);
  m.clips.push({ name: 'Long', length: 4, tracks: [{ node: 0, path: 'w', shape: 0, times: [0, 4], values: [0, 100] }, { node: 1, path: 't', times: [0, 4], values: [0, 0, 0, 4, 0, 0] }] });
  m.meshes[0].shapes = [{ name: 'Fat', weight: 0, vertices: [0, 3], positions: [1, 0, 0, 0, 2, 0], normals: [0, 1, 0, 0, 0, 0] }];
  return m;
};
const state = (name: string, o: Partial<AnimatorState> = {}): AnimatorState => ({ ...defaultState(name, 'Swing'), ...o });
const at = (states: AnimatorState[], time: number) => animate(model(), states, time).map(l => [l.clip?.name, +l.time.toFixed(4), +l.weight.toFixed(4)]);

describe('animator', () => {
  it('goes round, stops at the end and plays backwards', () => {
    expect(at([state('a')], 2.5)).toEqual([['Swing', 0.5, 1]]);
    expect(at([state('a', { loop: false })], 2.5)).toEqual([['Swing', 2, 1]]);
    expect(at([state('a', { speed: -1 })], 0.5)).toEqual([['Swing', 1.5, 1]]);
    expect(at([state('a', { speed: 0 })], 9)).toEqual([['Swing', 0, 1]]);
    expect(at([], 1)).toEqual([[undefined, 0, 1]]);
  });
  it('fades from one state to the next', () => {
    const s = [state('a', { next: 'b', exitTime: 0.25, duration: 0.5, offset: 0.1 }), state('b', { clip: 'Long' })];
    expect(at(s, 0.4)).toEqual([['Swing', 0.4, 1]]);
    expect(at(s, 0.6)).toEqual([['Swing', 0.6, 0.8], ['Long', 0.5, 0.2]]);
    expect(at(s, 1.1)).toEqual([['Long', 1, 1]]);
    s[0].fixedDuration = false;
    expect(at(s, 1)).toEqual([['Swing', 1, 0.5], ['Long', 0.9, 0.5]]);
  });
  it('looks at an Exit Time up to 1 in every round, above 1 only once', () => {
    const s = (exitTime: number, offset: number) => [state('x', { next: 'a', exitTime: 0.5, duration: 0, offset }), state('a', { next: 'b', exitTime, duration: 0 }), state('b', { clip: 'Long' })];
    // In at 1 second, 0.8 rounds along: 0.5 comes round again after 0.7 rounds of 2 seconds.
    expect(at(s(0.5, 0.8), 2.3)[0][0]).toBe('Swing'); expect(at(s(0.5, 0.8), 2.5)[0][0]).toBe('Long');
    expect(at(s(0, 0), 2.9)[0][0]).toBe('Swing'); expect(at(s(0, 0), 3.1)[0][0]).toBe('Long');
    expect(at(s(1.5, 1), 1.9)[0][0]).toBe('Swing'); expect(at(s(1.5, 1), 2.1)[0][0]).toBe('Long');
  });
  it('does not hang on states that never stop changing', () => {
    const t = performance.now(), s = [state('a', { next: 'a', exitTime: 0.001, duration: 0 }), state('b')];
    expect(at(s, 1e6)).toHaveLength(1); expect(performance.now() - t).toBeLessThan(500);
  });
  it('weighs the clips of a blend tree and keeps them in step', () => {
    const list = [{ clip: 'Long', threshold: 3 }, { clip: 'Swing', threshold: 1 }];
    expect(treeWeights(list, 0)).toEqual([0, 1]); expect(treeWeights(list, 2)).toEqual([0.5, 0.5]); expect(treeWeights(list, 9)).toEqual([1, 0]); expect(treeWeights([], 1)).toEqual([]);
    // Three seconds a round.
    expect(at([state('t', { motion: 'BlendTree', blend: 2, motions: list })], 1.5)).toEqual([['Long', 2, 0.5], ['Swing', 1, 0.5]]);
    expect(at([state('t', { motion: 'BlendTree', blend: 1, motions: [{ clip: 'Swing', threshold: 1 }, { clip: 'Long', threshold: 1 }] })], 1)).toHaveLength(1);
  });
  it('lets the other state count in full next to one without a clip', () => expect(at([state('a', { clip: NO_CLIP, next: 'b', exitTime: 0.5, duration: 1 }), state('b')], 1)).toEqual([['Swing', 0.5, 1]]));
  it('turns the short way when it blends', () => {
    const m = model(), a = resting(m), b = resting(m);
    a.nodes[0].r = [0, 0, 0, 1]; b.nodes[0].r = [0, 0, -Math.SQRT1_2, -Math.SQRT1_2];
    const r = blend([{ pose: a, weight: 0.5 }, { pose: b, weight: 0.5 }]).nodes[0].r;
    expect(Math.abs(r[2] / r[3])).toBeCloseTo(Math.tan(Math.PI / 8), 5);
  });
});

describe('blend shapes', () => {
  it('moves vertices and normals, from a clip or by hand', () => {
    const m = model(), p = m.meshes[0], g = p.mesh, out = morphed(g, p.shapes!, [50]);
    expect(out.positions[0]).toBeCloseTo(g.positions[0] + 0.5); expect(out.positions[10]).toBeCloseTo(g.positions[10] + 1); expect(out.normals[1]).toBeCloseTo(0.5); expect(morphed(g, p.shapes!, [0])).toBe(g);
    expect(play(m, resting(m, [{ name: 'Fat', weight: 30 }]), m.clips[0], 1).weights).toEqual([[30]]);
    expect(play(m, resting(m, [{ name: 'Fat', weight: 30 }]), m.clips[1], 1).weights).toEqual([[25]]);
  });
  it('mixes weights between states, and counts shapes into the bounds', () => {
    const m = model(), s = emptyNode('x').source; Object.assign(s, { playback: 'Animator', shapeWeights: [{ name: 'Fat', weight: 80 }], states: [state('a', { next: 'b', exitTime: 0.25, duration: 1 }), state('b', { clip: 'Long' })] });
    expect(modelPose(s, m, placeAll([emptyNode('x')])[0], 1).weights[0][0]).toBeCloseTo(0.5 * 80 + 0.5 * 12.5, 4);
    const before = rootBox(getModel('builtin:Bending Tube')!, getModel('builtin:Bending Tube')!.meshes[0]); expect(rootBox(m, m.meshes[0]).half.x).toBeGreaterThan(before.half.x);
  });
  it('takes a mesh that has shapes but no bones', () => {
    const m = model(), p = m.meshes[0]; p.skin = { bones: [], bind: [], root: -1, indices: [], weights: [] }; m.clips = [];
    expect(parseModel(structuredClone(m))).toBeTruthy();
    expect(posed(p, [], { position: { x: 0, y: 0, z: 0 } }, [1, 0, 0, 0, 1, 0, 0, 0, 1], [100])(0)[0]).toBeCloseTo(p.mesh.positions[0] + 1);
    delete p.shapes; expect(parseModel(m)).toBeUndefined();
  });
  it('turns down broken ones', () => {
    expect(parseModel(model())).toBeTruthy();
    for (const b of [(m: ModelData) => { m.meshes[0].shapes![0].vertices[0] = 1e6; }, (m: ModelData) => { m.meshes[0].shapes![0].positions.pop(); }, (m: ModelData) => { m.clips[1].tracks[0].shape = 5; }, (m: ModelData) => { delete m.clips[1].tracks[0].shape; }]) { const m = model(); b(m); expect(parseModel(m), String(b)).toBeUndefined(); }
  });
  it('reads them from what three.js loads', async () => {
    const g = new THREE.BufferGeometry(), f = (v: number[]) => new THREE.BufferAttribute(new Float32Array(v), 3);
    g.setAttribute('position', f([0, 0, 0, 1, 0, 0, 0, 1, 0])); g.setAttribute('normal', f([0, 0, 1, 0, 0, 1, 0, 0, 1]));
    g.morphAttributes.position = [f([0, 0, 0, 2, 0, 0, 0, 0, 0]), f([0, 0, 1, 0, 0, 0, 0, 0, 0])]; g.morphAttributes.normal = [f([0, 0, 0, 0, 3, 0, 0, 0, 0]), f(new Array(9).fill(0))]; g.morphTargetsRelative = true;
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial()), scene = new THREE.Group(); mesh.name = 'M'; mesh.morphTargetDictionary = { Wide: 0, Deep: 1 }; mesh.morphTargetInfluences = [0, 0.4]; scene.add(mesh);
    const m = await convert(scene, [new THREE.AnimationClip('c', 1, [new THREE.NumberKeyframeTrack('M.morphTargetInfluences', [0, 1], [0, 0.4, 1, 0.4])])], 'x', 1, false), s = m.meshes[0].shapes!;
    expect(m.meshes[0].skin!.bones).toEqual([]); expect(s.map(x => [x.name, x.weight, x.vertices, x.positions])).toEqual([['Wide', 0, [2], [-2, 0, 0]], ['Deep', 40, [0], [-0, 0, 1]]]);
    expect(s[0].normals).toEqual([-0, 3, 0]); expect(m.clips[0].tracks).toEqual([{ node: 0, path: 'w', shape: 0, times: [0, 1], values: [0, 100] }, { node: 0, path: 'w', shape: 1, times: [0], values: [expect.closeTo(40, 4)] }]);
    expect(parseModel(m)).toBeTruthy();
  });
});

it('reads the shapes of an FBX as Unity 6000.3 imports them', async () => {
  // Our own file: a tube on two bones and a box without bones. The numbers were read from Unity's import of it.
  const m = await loadModel(new TextEncoder().encode(morph).buffer as ArrayBuffer, 'morph.fbx');
  const tube = m.meshes.find(p => p.name === 'Tube')!, box = m.meshes.find(p => p.name === 'Box')!, top = tube.shapes![1], g = tube.mesh;
  expect([tube.shapes!.map(s => s.name), tube.skin!.bones.length, box.shapes!.map(s => s.name), box.skin!.bones.length]).toEqual([['Belly', 'Top'], 2, ['Tall'], 0]);
  const turned = (x: number, y: number, z: number) => { const i = Array.from({ length: g.positions.length / 3 }, (_, k) => k).find(k => [x, y, z].every((v, c) => Math.abs(g.positions[k * 3 + c] - v) < 1e-3) && Math.abs(g.normals[k * 3 + 1]) < 0.1)!, a = top.vertices.indexOf(i); return top.normals.slice(a * 3, a * 3 + 3); };
  for (const [at, normal] of [[[-0.3, 1.5, 0], [0.0583, -0.3363, 0]], [[0.2121, 1.5, -0.2121], [-0.0404, 0.3333, 0.0404]], [[0, 1, -0.3], [0, 0.083, 0.0035]]]) turned(at[0], at[1], at[2]).forEach((v, c) => expect(v).toBeCloseTo(normal[c], 3));
  const { center, half } = rootBox(m, tube); [center.x, center.y, half.x, half.y, half.z].forEach((v, k) => expect(v).toBeCloseTo([-0.035, 0.85, 0.515, 0.85, 0.48][k], 4));
  const w = play(m, resting(m), m.clips[0], 0.77).weights; expect(w[m.meshes.indexOf(tube)][0]).toBeCloseTo(56.8, 2); expect(w[m.meshes.indexOf(box)][0]).toBeCloseTo(71.6, 2);
});

describe('tight sprites', () => {
  const picture = (w: number, h: number, on: (x: number, y: number) => boolean) => ({ width: w, height: h, data: new Uint8Array(w * h * 4).map((_, i) => (i % 4 === 3 && on(((i - 3) / 4) % w, h - 1 - Math.floor((i - 3) / 4 / w)) ? 255 : 0)) });
  const covers = ({ points: p, triangles: t }: { points: number[]; triangles: number[] }, x: number, y: number) => { let n = 0; for (let i = 0; i < t.length; i += 3) { const c = [0, 1, 2].map(k => { const a = t[i + k] * 2, b = t[i + (k + 1) % 3] * 2; return (p[b] - p[a]) * (y - p[a + 1]) - (p[b + 1] - p[a + 1]) * (x - p[a]); }); if (c.every(v => v < 0)) n++; } return n; };
  it('covers all that shows once, with clockwise triangles, and little else', () => {
    for (const [on, most] of [[(x: number, y: number) => Math.hypot(x - 30, y - 34) < 20, 0.5], [(x: number, y: number) => x > 8 && x < 14 || y > 40 && y < 46 && x < 60, 0.6], [(x: number, y: number) => Math.hypot(x - 16, y - 16) < 9 || Math.hypot(x - 48, y - 46) < 10, 0.4]] as [(x: number, y: number) => boolean, number][]) {
      const o = outlineOf(picture(64, 64, on)); let all = 0;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const n = covers(o, x + 0.503, y + 0.507); all += n; expect(n).toBeLessThan(2); if (on(x, y)) expect(n).toBe(1); }
      expect(all / 4096).toBeLessThan(most);
    }
  });
  it('is the whole picture if nothing or everything shows, and copes with noise', () => {
    expect(outlineOf(picture(8, 4, () => false))).toEqual(whole(8, 4));
    const all = outlineOf(picture(8, 4, () => true)); expect(new Set(all.points)).toEqual(new Set([0, 8, 4])); expect(all.triangles).toHaveLength(6);
    let r = 1; const t = performance.now(), o = outlineOf(picture(512, 512, () => (r = r * 16807 % 2147483647) % 97 === 0)); expect(o.points.length / 2).toBeLessThanOrEqual(2000); expect(performance.now() - t).toBeLessThan(5000);
  });
  it('makes a mesh of it and sends it to Unity', () => {
    images.set('builtin:Default-Particle', picture(20, 10, (x, y) => x > 8 && x < 12 && y > 3 && y < 7));
    const m = spriteMesh('builtin:Default-Particle', 10, { x: 0.5, y: 0 }, 'Tight'); expect(Math.max(...m.positions)).toBeLessThan(1); expect(m.positions.length).toBeGreaterThan(9); expect(spriteMesh('builtin:Default-Particle', 10, { x: 0.5, y: 0 }).positions).toHaveLength(12);
    const s = emptyNode('S'); Object.assign(s.source, { kind: 'SpriteRenderer', meshType: 'Tight' }); expect(packOutlines([s])[0].points.length).toBe(m.positions.length / 3 * 2);
    s.source.meshType = 'FullRect'; expect(packOutlines([s])).toEqual([]);
  });
});

it('keeps the new settings in a file, corrects bad ones, and reads files from before', () => {
  const n = emptyNode('Hero'); Object.assign(n.source, { kind: 'SkinnedMeshRenderer', model: 'builtin:Bending Tube', playback: 'Animator', shapeWeights: [{ name: 'Fat', weight: 20 }], states: [state('a', { next: 'b', duration: 0, exitTime: 1.5 }), state('b', { motion: 'BlendTree', blend: 7, motions: [{ clip: 'Swing', threshold: -3 }, { clip: 'Long', threshold: 12 }] })] });
  const effect = makeEffect('x', [defaultSystem(), n]); expect(parseEffect(JSON.stringify(effect))).toEqual(effect);
  const bad = JSON.parse(JSON.stringify(effect)); Object.assign(bad.systems[1].source.states[0], { motion: 'x', exitTime: -4, offset: 7, duration: 'no' }); bad.systems[1].source.states[1].motions = [null, { threshold: 1e999 }]; bad.systems[1].source.shapeWeights = [3, { name: 'k', weight: 'x' }];
  const o = parseEffect(JSON.stringify(bad)).systems[1].source; expect(o.states[0]).toMatchObject({ motion: 'Clip', exitTime: 0, offset: 1, duration: 0.25 }); expect(o.states[1].motions).toEqual([{ clip: '', threshold: 0 }, { clip: '', threshold: 0 }]); expect(o.shapeWeights).toEqual([{ name: 'k', weight: 0 }]);
  const old = JSON.parse(JSON.stringify(effect)); old.version = 5; for (const k of ['playback', 'states', 'shapeWeights', 'meshType']) delete old.systems[1].source[k];
  expect(parseEffect(JSON.stringify(old)).systems[1].source).toMatchObject({ playback: 'Clip', states: [], shapeWeights: [], meshType: 'FullRect' });
  expect(packModels([n], true)[0].clips.map(c => c.name)).toEqual(['Swing']);
});
