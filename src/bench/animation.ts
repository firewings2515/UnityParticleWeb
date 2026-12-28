import { constant, defaultState } from '../core/defaults';
import { getModel, models, type ModelData, type Track } from '../core/model';
import { MESH_SHAPE_TYPES, SCALING_MODES, type AnimatorState, type ParticleSystemConfig, type SourceConfig, type Vec3 } from '../core/types';
import type { BenchCase } from './cases';
import { CHARACTERS } from './models';

type Edit = (s: ParticleSystemConfig) => void;
type Add = (id: string, group: string, title: string, systems: ParticleSystemConfig[], steps: number[], extra?: Partial<BenchCase>) => void;
export interface Tools { jet: (k: 'SkinnedMeshRenderer' | 'SpriteRenderer', e?: Edit) => ParticleSystemConfig; cloud: Tools['jet']; body: (k: 'SkinnedMeshRenderer' | 'SpriteRenderer', o?: Partial<SourceConfig>, e?: Edit) => ParticleSystemConfig; all: (...e: Edit[]) => Edit; world: Edit; scaling: (m: (typeof SCALING_MODES)[number]) => Edit }
const xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const ACTOR = 'model:00000000000000a1', BLOB = 'model:00000000000000a2';

/** The bending tube with more to do: four clips, and two blend shapes. */
function actor(): ModelData {
  const m = structuredClone(getModel('builtin:Bending Tube')!), g = m.meshes[0].mesh, all = Array.from({ length: g.positions.length / 3 }, (_, i) => i), up = all.filter(i => g.positions[i * 3 + 1] > 1);
  const turn = (axis: number, deg: number) => { const q = [0, 0, 0, Math.cos(deg * Math.PI / 360)]; q[axis] = Math.sin(deg * Math.PI / 360); return q; };
  const track = (node: number, path: Track['path'], times: number[], values: number[][], shape?: number): Track => ({ node, path, times, values: values.flat(), ...(path === 'w' ? { shape } : {}) });
  m.name = 'Actor';
  m.meshes[0].shapes = [
    { name: 'Bulge', weight: 0, vertices: all, positions: all.flatMap(i => [g.normals[i * 3] * 0.3, 0, g.normals[i * 3 + 2] * 0.3]), normals: all.flatMap(i => [0, g.positions[i * 3 + 1] - 1, 0]) },
    { name: 'Lean', weight: 0, vertices: up, positions: up.flatMap(i => [(g.positions[i * 3 + 1] - 1) * 0.5, 0.1, 0]), normals: up.flatMap(() => [0.2, 0, 0.3]) },
  ];
  m.clips.push(
    { name: 'Twist', length: 1, tracks: [track(2, 'r', [0, 0.25, 0.5, 0.75, 1], [0, 80, 160, 240, 320].map(d => turn(0, d))), track(1, 't', [0, 0.5, 1], [[0, 0, 0], [0.4, 0.3, -0.2], [0, 0, 0]])] },
    { name: 'Grow', length: 0.5, tracks: [track(2, 's', [0, 0.5], [[1, 1, 1], [1.8, 1.3, 1.8]])] },
    { name: 'Puff', length: 1.3, tracks: [track(0, 'w', [0, 0.6, 1.3], [[0], [120], [0]], 0), track(2, 'r', [0, 0.65, 1.3], [0, 30, 0].map(d => turn(0, d)))] },
  );
  return m;
}
/** A mesh without bones, on a scaled node, that only has a blend shape. */
function blob(): ModelData {
  const m = actor(), p = m.meshes[0], id: [number, number, number, number] = [0, 0, 0, 1];
  p.skin = { bones: [], bind: [], root: -1, indices: [], weights: [] }; p.name = p.mesh.name = 'Blob';
  return { name: 'Blob', nodes: [{ name: 'Holder', parent: -1, t: xyz(0.1, 0.2, 0), r: id, s: xyz(1, 1, 1) }, { name: 'Blob', parent: 0, t: xyz(0, 0.1, 0), r: [0, 0, Math.sin(0.2), Math.cos(0.2)], s: xyz(1.2, 0.9, 1.1) }],
    meshes: [{ ...p, node: 1 }], clips: [{ name: 'Puff', length: 1.3, tracks: [{ node: 1, path: 'w', shape: 0, times: [0, 0.6, 1.3], values: [0, 120, 0] }, { node: 0, path: 't', times: [0, 0.6, 1.3], values: [0.1, 0.2, 0, 0.1, 0.8, 0, 0.1, 0.2, 0] }] }] };
}

/** Characters that go from one clip to another, change shape, and sprites with an outline. */
export function animationCases(add: Add, { jet, cloud, body, all, world, scaling }: Tools, LETTER: string, RING: string) {
  models.set(ACTOR, actor()); models.set(BLOB, blob());
  const A = '動畫混合', B = 'Blend Shape', T = 'Sprite 緊密外框', SMR = 'SkinnedMeshRenderer', SR = 'SpriteRenderer';
  const state = (name: string, clip: string, o: Partial<AnimatorState> = {}): AnimatorState => ({ ...defaultState(name, clip), ...o });
  const act = (id: string, title: string, states: AnimatorState[], steps = [35, 85], o: Partial<SourceConfig> = {}) => add(`anim-${id}`, A, title, [jet(SMR, world), body(SMR, { model: ACTOR, playback: 'Animator', states, ...o })], steps);
  act('one', '一個狀態', [state('a', 'Swing')]);
  act('speed', '一個狀態，倍速 1.7', [state('a', 'Twist', { speed: 1.7 })]);
  act('back', '一個狀態，倒著播', [state('a', 'Twist', { speed: -0.8 })]);
  act('once', '不循環的狀態停在最後', [state('a', 'Grow', { loop: false })]);
  act('back-once', '不循環、倒著播', [state('a', 'Grow', { loop: false, speed: -0.7 })], [20, 85]);
  act('still', '沒有動畫的狀態', [state('a', '\u2014', { next: 'b', exitTime: 0.42 }), state('b', 'Twist')]);
  act('fade', '過渡 0.4 秒', [state('a', 'Swing', { next: 'b', exitTime: 0.21, duration: 0.4 }), state('b', 'Twist')]);
  act('fade-relative', '過渡長度以動畫長度計', [state('a', 'Twist', { next: 'b', exitTime: 0.31, duration: 0.45, fixedDuration: false, speed: 1.3 }), state('b', 'Swing', { speed: 0.6 })]);
  act('fade-offset', '過渡後從動畫中間開始', [state('a', 'Swing', { next: 'b', exitTime: 0.21, duration: 0.3, offset: 0.37 }), state('b', 'Twist')]);
  act('fade-late', '第二圈才過渡', [state('a', 'Twist', { next: 'b', exitTime: 1.23, duration: 0.3 }), state('b', 'Swing')], [70, 100]);
  act('fade-missing', '兩段動畫動的骨頭不同', [state('a', 'Twist', { next: 'b', exitTime: 0.41, duration: 0.5 }), state('b', 'Grow', { loop: false })]);
  act('fade-back', '從倒播過渡到倒播', [state('a', 'Twist', { next: 'b', exitTime: 0.41, duration: 0.3, speed: -1 }), state('b', 'Swing', { speed: -0.7 })]);
  act('cut', '不過渡，直接切換', [state('a', 'Swing', { next: 'b', exitTime: 0.213, duration: 0 }), state('b', 'Twist')]);
  act('round', '三個狀態繞圈', [state('a', 'Twist', { next: 'b', exitTime: 0.31, duration: 0.2 }), state('b', 'Swing', { next: 'c', exitTime: 0.22, duration: 0.13 }), state('c', 'Grow', { next: 'a', exitTime: 0.91, duration: 0.17 })], [60, 130, 200]);
  act('exit-zero', 'Exit Time 是 0：播完一圈才離開', [state('a', 'Twist', { next: 'b', exitTime: 0, duration: 0.3 }), state('b', 'Swing')], [40, 90]);
  act('exit-passed', '進來時已經超過 Exit Time', [state('a', 'Grow', { next: 'b', exitTime: 0.42, duration: 0.1, offset: 0.8 }), state('b', 'Twist', { next: 'c', exitTime: 0.51, duration: 0.2 }), state('c', 'Swing')], [40, 100]);
  act('exit-never', '進來時已經超過大於 1 的 Exit Time', [state('a', 'Grow', { next: 'b', exitTime: 0.42, duration: 0.4, offset: 0.8 }), state('b', 'Twist', { next: 'c', exitTime: 1.13, duration: 0.2 }), state('c', 'Swing')], [40, 130]);
  act('self', '過渡回自己', [state('a', 'Swing', { next: 'a', exitTime: 0.31, duration: 0.3 })], [50, 110]);
  const tree = (blend: number, o: Partial<AnimatorState> = {}, motions = [{ clip: 'Swing', threshold: 0 }, { clip: 'Twist', threshold: 1 }, { clip: 'Puff', threshold: 3 }]) => state('t', '', { motion: 'BlendTree', blend, motions, ...o });
  for (const v of [0.3, 1, 2.2, 9]) act(`tree-${v}`, `Blend Tree，參數 ${v}`, [tree(v)]);
  act('tree-order', 'Blend Tree，門檻沒有照順序', [tree(1.4, {}, [{ clip: 'Twist', threshold: 2 }, { clip: 'Swing', threshold: 1 }])]);
  act('tree-fade', '從 Blend Tree 過渡到動畫', [tree(0.4, { next: 'b', exitTime: 0.33, duration: 0.4, speed: 1.2 }), state('b', 'Puff')]);
  for (const step of [40, 75]) add(`anim-see-${step}`, A, `看得到的過渡，第 ${step} 步`, [jet(SMR, world), body(SMR, { model: ACTOR, visible: true, playback: 'Animator', states: [state('a', 'Swing', { next: 'b', exitTime: 0.21, duration: 0.6 }), state('b', 'Puff')] })], [step]);
  for (const [file, ref] of CHARACTERS) {
    if (!models.has(ref)) continue;
    const go = (id: string, title: string, states: AnimatorState[], steps: number[], seen = false) => add(`anim-${file}-${id}`, A, `角色（${file.toUpperCase()}）${title}`, [jet(SMR, all(world, s => { s.shape.sourceMesh = 'Skeleton_Minion_Body'; s.emission.rateOverTime = constant(60); })), body(SMR, { model: ref, playback: 'Animator', states, visible: seen }, s => { s.transform = { position: xyz(0, 0, 0), rotation: xyz(0, 160, 0), scale: xyz(1.2, 1.2, 1.2) }; })], steps);
    go('run', '從走路變跑步再跳起', [state('Walk', 'Walking_A', { next: 'Run', exitTime: 0.41, duration: 0.25 }), state('Run', 'Running_A', { next: 'Jump', exitTime: 0.83, duration: 0.15 }), state('Jump', 'Jump_Full_Long', { loop: false })], [35, 65, 110]);
    go('tree', '走跑混合', [state('Move', '', { motion: 'BlendTree', blend: 0.6, motions: [{ clip: 'Walking_A', threshold: 0 }, { clip: 'Running_A', threshold: 1 }] })], [35, 80]);
    go('see', '揮砍後回到待機', [state('Chop', '1H_Melee_Attack_Chop', { loop: false, next: 'Idle', exitTime: 0.6, duration: 0.4 }), state('Idle', 'Idle')], [50], true);
  }

  const shaped = (...w: [string, number][]) => ({ clip: '\u2014', shapeWeights: w.map(([name, weight]) => ({ name, weight })) });
  for (const [id, title, w] of [['half', '50', [['Bulge', 50]]], ['over', '150', [['Bulge', 150]]], ['under', '-40', [['Bulge', -40]]], ['both', '兩個一起', [['Bulge', 70], ['Lean', 90]]]] as [string, string, [string, number][]][]) add(`shape-key-${id}`, B, `權重 ${title}`, [jet(SMR, world), body(SMR, { model: ACTOR, ...shaped(...w) })], [40]);
  add('shape-key-clip', B, '動畫改變權重，另一個手動設定', [jet(SMR, world), body(SMR, { model: ACTOR, clip: 'Puff', shapeWeights: [{ name: 'Bulge', weight: 30 }, { name: 'Lean', weight: 60 }] })], [30, 90]);
  add('shape-key-animator', B, 'Animator 過渡時從手動的權重開始', [jet(SMR, world), body(SMR, { model: ACTOR, playback: 'Animator', shapeWeights: [{ name: 'Bulge', weight: 80 }], states: [state('a', 'Swing', { next: 'b', exitTime: 0.21, duration: 0.5 }), state('b', 'Puff')] })], [35, 90]);
  for (const type of MESH_SHAPE_TYPES) add(`shape-key-${type.toLowerCase()}`, B, `從 ${type} 隨機發射`, [cloud(SMR, all(world, s => { s.shape.meshShapeType = type; s.shape.normalOffset = 0.1; })), body(SMR, { model: ACTOR, ...shaped(['Bulge', 80], ['Lean', 100]) })], [1], { random: true });
  for (const mode of SCALING_MODES) for (const space of ['Local', 'World'] as const) add(`shape-key-boneless-${mode.toLowerCase()}-${space.toLowerCase()}`, B, `沒有骨架，${mode} 縮放、${space} 模擬`, [jet(SMR, all(scaling(mode), s => { s.main.simulationSpace = space; })), body(SMR, { model: BLOB, clip: 'Puff' })], [1, 45]);
  add('shape-key-boneless-jitter', B, '沒有骨架，Randomize Position 與 Spherize', [cloud(SMR, all(world, s => { s.shape.randomPositionAmount = 0.2; s.shape.sphericalDirectionAmount = 0.5; })), body(SMR, { model: BLOB, ...shaped(['Bulge', 80]) })], [30], { random: true });
  add('shape-key-jitter', B, '有骨架，Spherize', [cloud(SMR, all(world, s => { s.shape.sphericalDirectionAmount = 0.5; })), body(SMR, { model: ACTOR, ...shaped(['Bulge', 80]) })], [30], { random: true });
  add('shape-key-see', B, '看得到，有骨架', [jet(SMR, world), body(SMR, { model: ACTOR, visible: true, clip: 'Puff', shapeWeights: [{ name: 'Lean', weight: 100 }] })], [45]);
  add('shape-key-see-boneless', B, '看得到，沒有骨架', [jet(SMR, world), body(SMR, { model: BLOB, visible: true, clip: 'Puff' })], [45]);

  for (const [name, sprite] of [['letter', LETTER], ['ring', RING]] as const) {
    const own: Edit = s => { Object.assign(s.shape, { shapeType: 'Sprite', sprite, spritePixelsPerUnit: 30, spritePivot: { x: 0.25, y: 0.4 }, spriteMeshType: 'Tight' }); }, tight = { sprite, meshType: 'Tight' as const, pixelsPerUnit: 30 };
    add(`tight-${name}-loop`, T, `Sprite（${name}），頂點輪流`, [jet(SR, own)], [30]);
    add(`tight-${name}-renderer`, T, `SpriteRenderer（${name}），頂點輪流`, [jet(SR, world), body(SR, tight)], [30]);
    for (const type of MESH_SHAPE_TYPES) add(`tight-${name}-${type.toLowerCase()}`, T, `Sprite（${name}），從 ${type} 隨機發射`, [cloud(SR, all(own, s => { s.shape.meshShapeType = type; }))], [1], { random: true });
    add(`tight-${name}-see`, T, `看得到的 SpriteRenderer（${name}）`, [jet(SR, world), body(SR, { ...tight, visible: true, flipX: true, color: { r: 1, g: 0.8, b: 0.9, a: 0.8 } })], [30]);
  }
}
