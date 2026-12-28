import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { defaultSystem, emptyNode, makeEffect, parseEffect } from '../src/core/defaults';
import { placeAll } from '../src/core/hierarchy';
import { getModel, models, parseModel, play, resting, stand, type ModelData } from '../src/core/model';
import { FIXED_STEP, makeBuffers, ParticleSim } from '../src/core/simulation';
import { rootBox } from '../src/core/surface';
import { convert } from '../src/render/modelLoader';
import { modelRefs, readModels, writeFile } from '../src/render/modelStore';
import { packModels } from '../src/unity/exportUnity';

const tube = () => structuredClone(getModel('builtin:Bending Tube')!) as ModelData, REF = `model:${'ab'.repeat(16)}`;
const hero = (name: string, ref: string) => { const s = emptyNode(name); Object.assign(s.source, { kind: 'SkinnedMeshRenderer', model: ref }); return s; };

it('takes a sound model and turns down a broken one', () => {
  expect(parseModel(tube())).toBeTruthy();
  const breaks: ((m: ModelData) => void)[] = [
    m => { m.nodes[1].parent = 2; }, m => { m.meshes[0].mesh.triangles[0] = 9999; }, m => { m.meshes[0].skin!.indices[0] = 5; }, m => { m.meshes[0].mesh.positions[0] = NaN; }, m => { m.meshes[0].skin!.bind.pop(); },
    m => { m.clips[0].tracks[0].values.pop(); }, m => { m.meshes[0].looks[0].map = 'https://example.com/a.png'; }, m => { m.meshes = []; }, m => { (m as { nodes: unknown }).nodes = null; },
  ];
  for (const b of breaks) { const m = tube(); b(m); expect(parseModel(m), String(b)).toBeUndefined(); }
  expect(parseModel(undefined)).toBeUndefined();
});

it('carries models in a saved file and gets them back', async () => {
  const m = tube(); m.name = 'Mine'; models.set(REF, m);
  const effect = makeEffect('x', [defaultSystem(), hero('Hero', REF)]), text = writeFile(effect);
  expect(modelRefs(effect)).toEqual([REF]); expect(parseEffect(text)).toEqual(effect);
  models.delete(REF);
  await readModels(text); // Where nothing can be kept for later, it is there for now.
  expect(models.get(REF)).toEqual(m);
  expect(writeFile(makeEffect('x', [defaultSystem()]))).not.toContain('savedModels');
});

it('packs whole models only on request, and never two under one name', () => {
  const other = REF.replace(/ab$/, 'cd'); models.set(REF, tube()); models.set(other, tube());
  const nodes = [hero('A', REF), hero('B', other)];
  expect(packModels(nodes, true).map(m => m.name)).toEqual(['Bending Tube', 'Bending Tube 2']);
  const bare = packModels(nodes, false); expect(bare.map(m => [m.name, m.whole, m.nodes.length, m.clips.length])).toEqual([['Bending Tube', false, 0, 0], ['Bending Tube', false, 0, 0]]);
});

it('gives a skinned mesh the bounds of Unity, box by bone', () => {
  const m = tube(), p = m.meshes[0];
  expect(rootBox(m, p).half.y).toBeCloseTo(1, 5);
  // A bone at 45 degrees: the box around its vertices is turned along and gets wider.
  const r = Math.SQRT1_2; p.skin!.bind = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, r, r, 0, 0, -r, r, 0, -1, 0, 0, 1, 0];
  expect(rootBox(m, { ...p }).half.x).toBeGreaterThan(0.6);
});

it('mirrors x, scales to metres and joins the copies of a bone that FBXLoader makes', async () => {
  const scene = new THREE.Group(), root = Object.assign(new THREE.Bone(), { ID: 7, name: 'root' }), again = Object.assign(new THREE.Bone(), { ID: 7, name: 'root' }), tip = Object.assign(new THREE.Bone(), { ID: 8, name: 'tip' });
  root.position.set(100, 200, 300); tip.position.set(0, 50, 0); root.add(again, tip); scene.add(root);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 100, 0, 0, 0, 100, 0], 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([2, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshPhongMaterial()); mesh.name = 'Body'; scene.add(mesh); scene.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton([again, tip]), new THREE.Matrix4());
  const turn = new THREE.QuaternionKeyframeTrack('tip.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, -Math.SQRT1_2, -Math.SQRT1_2]);
  const m = await convert(scene, [new THREE.AnimationClip('Rig|Wave', 1, [turn])], 'x', 0.01, true);
  expect(m.nodes.map(n => [n.name, n.parent])).toEqual([['root', -1], ['tip', 0], ['Body', -1]]);
  expect(m.nodes[0].t).toEqual({ x: -1, y: 2, z: 3 });
  const { skin, mesh: made } = m.meshes[0]; expect(skin!.bones).toEqual([0, 1]); expect(skin!.root).toBe(0); expect(skin!.weights.slice(0, 4)).toEqual([1, 0, 0, 0]);
  expect(Math.min(...made.positions)).toBeCloseTo(-1); expect(made.triangles).toEqual([0, 1, 2]);
  expect(m.clips[0].name).toBe('Wave');
  // The keys take the short way round: halfway is 45 degrees.
  const half = stand(m, play(m, resting(m), m.clips[0], 0.5), placeAll([emptyNode('x')])[0])[1].rotation; expect(Math.abs(half[2])).toBeCloseTo(Math.sin(Math.PI / 8), 2);
  expect(parseModel(m)).toBeTruthy();
});

describe('vertices that take turns', () => {
  it('go by the order of birth in a step, not by place', () => {
    const p = defaultSystem('P'), verts = Array.from({ length: 30 }, (_, i) => `v ${-i} 0 0`).join('\n'), faces = Array.from({ length: 10 }, (_, i) => `f ${i * 3 + 1} ${i * 3 + 2} ${i * 3 + 3}`).join('\n');
    Object.assign(p.shape, { shapeType: 'Mesh', mesh: `data:model/obj;name=row;base64,${btoa(`${verts}\n${faces}`)}`, meshSpawnMode: 'Loop' });
    p.main.startSpeed.constantMax = 0; p.main.startLifetime.constantMax = 100; p.emission.rateOverTime.constantMax = 0; p.transform.rotation = { x: 0, y: 0, z: 0 };
    p.emission.bursts = [[0, 3], [1 / 60 + 0.001, 6]].map(([time, n]) => ({ time, count: { ...p.main.startSpeed, constantMax: n }, cycleCount: 1, repeatInterval: 1, probability: 1 }));
    const sim = new ParticleSim(p, 1, placeAll([p])[0]); ParticleSim.seek([sim], 2 * FIXED_STEP); const b = makeBuffers(sim.count); sim.write(b, { x: 0, y: 0, z: -10 });
    expect(Array.from({ length: sim.count }, (_, i) => Math.round(b.posBlend[i * 4]))).toEqual([0, 1, 2, 8, 3, 4, 5, 6, 7]);
  });
});
