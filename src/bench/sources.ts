import { between, constant, curve, defaultBurst, defaultSystem, emptyNode, linearKeys } from '../core/defaults';
import { MESH_SHAPE_TYPES, SCALING_MODES, type ParticleSystemConfig, type SourceConfig, type Vec3 } from '../core/types';
import { models } from '../core/model';
import { animationCases } from './animation';
import { CHARACTERS } from './models';
import type { BenchCase } from './cases';

type Edit = (s: ParticleSystemConfig) => void;
type Add = (id: string, group: string, title: string, systems: ParticleSystemConfig[], steps: number[], extra?: Partial<BenchCase>) => void;
const xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
type Kind = 'MeshRenderer' | 'SkinnedMeshRenderer' | 'SpriteRenderer';
/** Two triangles of two materials, painted at the corners. The second is four times as large. */
const PAINTED = `data:model/obj;name=Painted;base64,${btoa('v -0.5 0 0 1 0 0\nv 0 0 0 0 1 0\nv -0.5 0.5 0 0 0 1\nv 0.2 0 0.3 1 1 0\nv 1.2 0 0.3 0 1 1\nv 0.2 1 0.3 1 0 1\nvn 0 0.6 0.8\nvn 0.8 0 0.6\nusemtl a\nf 1//1 2//2 3//1\nusemtl b\nf 4//2 5//1 6//2\n')}`;

/** Particles from the renderers of other nodes, and from sprites. */
export function sourceCases(add: Add, one: (edit: Edit) => ParticleSystemConfig, many: (edit: Edit) => ParticleSystemConfig, LETTER: string, OBJ: string, oblique: BenchCase['camera'], RING: string) {
  const G = '表面來源', names: Record<Kind, string> = { MeshRenderer: 'mr', SkinnedMeshRenderer: 'smr', SpriteRenderer: 'sr' };
  const all = (...e: Edit[]): Edit => s => { for (const f of e) f(s); };
  /** Somewhere, turned and scaled; not to be seen, unless a case is about that. */
  const body = (kind: Kind, o: Partial<SourceConfig> = {}, edit: Edit = () => {}) => {
    const s = emptyNode('Body');
    s.transform = { position: xyz(0.4, 1.2, 0.5), rotation: xyz(20, 40, 10), scale: xyz(1.3, 0.8, 1.6) };
    Object.assign(s.source, { kind, visible: false, mesh: PAINTED, model: 'builtin:Bending Tube', sprite: LETTER, pixelsPerUnit: 40, pivot: { x: 0.25, y: 0.4 } }, o);
    edit(s);
    return s;
  };
  const from = (kind: Kind, edit: Edit = () => {}): Edit => s => {
    s.transform = { position: xyz(-1, 0.5, 0.2), rotation: xyz(0, 0, 30), scale: xyz(1.4, 1.1, 0.6) };
    Object.assign(s.shape, { enabled: true, shapeType: kind, source: 'Body', meshSpawnMode: 'Loop', useMeshColors: false });
    edit(s);
  };
  const jet = (kind: Kind, edit?: Edit) => one(s => {
    Object.assign(s.main, { startSpeed: constant(1), startSize: constant(0.25), startLifetime: constant(1.2) });
    s.emission.bursts = []; s.emission.rateOverTime = constant(11);
    from(kind, edit)(s);
  });
  const world: Edit = s => { s.main.simulationSpace = 'World'; }, scaling = (m: (typeof SCALING_MODES)[number]): Edit => s => { s.main.scalingMode = m; };
  const cloud = (kind: Kind, edit?: Edit) => many(s => { s.main.startSpeed = constant(0.6); from(kind, all(q => { q.shape.meshSpawnMode = 'Random'; }, edit ?? (() => {})))(s); });
  const KINDS: Kind[] = ['MeshRenderer', 'SkinnedMeshRenderer', 'SpriteRenderer'];

  for (const kind of KINDS) {
    const k = names[kind];
    for (const mode of SCALING_MODES) for (const space of ['Local', 'World'] as const)
      add(`src-${k}-${mode.toLowerCase()}-${space.toLowerCase()}`, G, `${kind}，${mode} 縮放、${space} 模擬`, [jet(kind, all(scaling(mode), s => { s.main.simulationSpace = space; })), body(kind)], [1, 40]);
    add(`src-${k}-shape`, G, `${kind}，Shape 自己的位置、旋轉與縮放`, [jet(kind, all(world, s => { Object.assign(s.shape, { position: xyz(0.2, 0.1, -0.3), rotation: xyz(30, 0, 50), scale: xyz(0.7, 1.4, 1.1) }); })), body(kind)], [40]);
    for (const space of ['Local', 'World'] as const) add(`src-${k}-move-${space.toLowerCase()}`, G, `${kind}，來源加速移動，${space}，Rate over Distance`, [jet(kind, s => { s.main.simulationSpace = space; s.emission.rateOverDistance = constant(7); }), body(kind)], [30, 60], { sourceMove: { velocity: xyz(-1.2, 0.3, 0), acceleration: xyz(0.8, 0.4, 0.5) } });
    add(`src-${k}-inherit`, G, `${kind}，來源移動時的 Inherit Velocity 與 Lifetime by Emitter Speed`, [jet(kind, all(world, s => { s.inheritVelocity = { enabled: true, mode: 'Initial', curve: constant(0.6) }; s.lifetimeByEmitterSpeed = { enabled: true, curve: curve(linearKeys(1, 0.3)), range: { min: 0, max: 4 } }; })), body(kind)], [50], { sourceMove: { velocity: xyz(-1.5, 0, 0), acceleration: xyz(1, 0.5, 0) } });
    for (const space of ['Local', 'World'] as const) add(`src-${k}-forces-${space.toLowerCase()}`, G, `${kind}，重力、Velocity、Orbital、Force，${space} 模擬`, [jet(kind, s => {
      s.main.simulationSpace = space; s.shape.position = xyz(0.15, 0.05, 0.1); s.main.gravityModifier = constant(0.2);
      Object.assign(s.velocityOverLifetime, { enabled: true, x: constant(0.5), space: 'Local', orbitalY: constant(2), radial: constant(0.3) });
      Object.assign(s.forceOverLifetime, { enabled: true, y: constant(1.5), space: 'World' });
    }), body(kind)], [45]);
    add(`src-${k}-align`, G, `${kind}，Align To Direction`, [jet(kind, s => { s.shape.alignToDirection = true; s.renderer.alignment = 'World'; }), body(kind)], [30], { camera: oblique });
    add(`src-${k}-local-align`, G, `${kind}，Render Alignment 為 Local 的方塊`, [jet(kind, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Cube', alignment: 'Local' }); }), body(kind)], [30], { camera: oblique });
    add(`src-${k}-trails`, G, `${kind}，拖尾，來源移動`, [jet(kind, all(world, s => { s.trails.enabled = true; s.trails.lifetime = constant(0.4); s.trails.minVertexDistance = 0.05; })), body(kind)], [45], { sourceMove: { velocity: xyz(-1, 0, 0), acceleration: xyz(0, 0, 0) } });
    if (kind !== 'SpriteRenderer') for (const type of MESH_SHAPE_TYPES) add(`src-${k}-${type.toLowerCase()}`, G, `${kind}，從 ${type} 隨機發射`, [cloud(kind, all(world, s => { s.shape.meshShapeType = type; s.shape.normalOffset = 0.1; })), body(kind)], [kind === 'MeshRenderer' ? 1 : 25], { random: true });
    else for (const type of MESH_SHAPE_TYPES) add(`src-sr-${type.toLowerCase()}`, G, `SpriteRenderer，從 ${type} 隨機發射`, [cloud(kind, all(world, s => { s.shape.meshShapeType = type; })), body(kind)], [1], { random: true });
  }
  add('src-mr-center', G, 'Orbital 與 Radial，有頂點正好在旋轉中心', [jet('MeshRenderer', all(world, s => { Object.assign(s.velocityOverLifetime, { enabled: true, orbitalY: constant(2), radial: constant(0.3) }); })), body('MeshRenderer')], [45]);
  add('src-smr-still', G, 'SkinnedMeshRenderer，不播放動畫', [jet('SkinnedMeshRenderer', world), body('SkinnedMeshRenderer', { clip: '\u2014' })], [40]);
  add('src-smr-clip', G, '動畫從 0.7 秒開始、倍速 1.7', [jet('SkinnedMeshRenderer', world), body('SkinnedMeshRenderer', { clipSpeed: 1.7, clipOffset: 0.7 })], [20, 90]);
  add('src-smr-back', G, '動畫倒著播', [jet('SkinnedMeshRenderer', world), body('SkinnedMeshRenderer', { clipSpeed: -0.8, clipOffset: 0.3 })], [20, 90]);
  add('src-smr-once', G, '動畫不循環', [jet('SkinnedMeshRenderer', all(world, s => { s.main.startLifetime = constant(0.5); })), body('SkinnedMeshRenderer', { clipLoop: false, clipOffset: 1.2 })], [30, 80]);

  for (const kind of ['MeshRenderer', 'SkinnedMeshRenderer'] as const) add(`src-${names[kind]}-colour`, G, `${kind}，Mesh Colors 乘上 Start Color`, [jet(kind, s => { s.shape.useMeshColors = true; s.main.startColor.colorMax = { r: 1, g: 0.8, b: 0.5, a: 0.9 }; }), body(kind, { color: { r: 0.9, g: 0.4, b: 0.2, a: 1 } })], [30]);
  add('src-mr-material-colour', G, 'MeshRenderer，模型沒有頂點顏色，改用材質顏色', [jet('MeshRenderer', s => { s.shape.useMeshColors = true; }), body('MeshRenderer', { mesh: OBJ, color: { r: 0.9, g: 0.4, b: 0.2, a: 1 } })], [30]);
  for (const kind of ['MeshRenderer', 'SkinnedMeshRenderer'] as const) for (const type of MESH_SHAPE_TYPES) add(`src-${names[kind]}-material-${type.toLowerCase()}`, G, `${kind}，材質顏色，${type} 隨機`, [cloud(kind, s => { s.shape.meshShapeType = type; s.shape.useMeshColors = true; }), body(kind, { mesh: OBJ, color: { r: 0.9, g: 0.4, b: 0.2, a: 0.8 } })], [1], { random: true });
  add('src-mr-material-pingpong', G, 'MeshRenderer，材質顏色，Ping-Pong', [jet('MeshRenderer', s => { s.shape.useMeshColors = true; s.shape.meshSpawnMode = 'PingPong'; }), body('MeshRenderer', { mesh: OBJ, color: { r: 0.9, g: 0.4, b: 0.2, a: 1 } })], [30]);
  for (const mode of ['Loop', 'PingPong'] as const) add(`src-mr-${mode.toLowerCase()}-many`, G, `MeshRenderer，${mode}，同一步出生很多顆`, [jet('MeshRenderer', s => { s.shape.meshSpawnMode = mode; s.main.startLifetime = constant(0.5); s.emission.rateOverTime = constant(433); }), body('MeshRenderer')], [1, 2, 9, 40]);
  add('src-mr-triangle-colour', G, 'MeshRenderer，三角形內的頂點顏色', [cloud('MeshRenderer', s => { s.shape.useMeshColors = true; s.shape.meshShapeType = 'Triangle'; }), body('MeshRenderer')], [1], { random: true });
  for (const type of MESH_SHAPE_TYPES) for (const index of [0, 1, 9]) add(`src-mr-single-${type.toLowerCase()}-${index}`, G, `Single Material，Index ${index}，${type}`, [cloud('MeshRenderer', s => { Object.assign(s.shape, { meshShapeType: type, useMeshMaterialIndex: true, meshMaterialIndex: index }); }), body('MeshRenderer')], [1], { random: true });
  add('src-mesh-painted', G, 'Mesh，頂點顏色與兩個材質', [jet('MeshRenderer', s => { Object.assign(s.shape, { shapeType: 'Mesh', mesh: PAINTED, useMeshColors: true }); })], [30]);
  add('src-mesh-single', G, 'Mesh，Single Material', [cloud('MeshRenderer', s => { Object.assign(s.shape, { shapeType: 'Mesh', mesh: PAINTED, meshShapeType: 'Triangle', useMeshMaterialIndex: true, meshMaterialIndex: 1 }); })], [1], { random: true });
  for (const type of MESH_SHAPE_TYPES) add(`src-mr-scaled-${type.toLowerCase()}`, G, `內建球體很不等比縮放，${type}`, [cloud('MeshRenderer', s => { s.shape.meshShapeType = type; }), body('MeshRenderer', { mesh: 'builtin:Sphere' }, s => { s.transform.scale = xyz(3, 0.5, 1); })], [1], { random: true });
  for (const kind of [...KINDS, 'Mesh' as const]) for (const [id, title, edit] of [['randomize', 'Randomize Direction 0.4', s => { s.shape.randomDirectionAmount = 0.4; }], ['spherize', 'Spherize Direction 0.3', s => { s.shape.sphericalDirectionAmount = 0.3; }], ['jitter', 'Randomize Position 0.2', s => { s.shape.randomPositionAmount = 0.2; }]] as [string, string, Edit][])
    add(`src-${kind === 'Mesh' ? 'mesh' : names[kind]}-${id}`, G, `${kind}，${title}`, [cloud(kind === 'Mesh' ? 'MeshRenderer' : kind, all(edit, s => { s.main.startSpeed = between(0.5, 2); if (kind === 'Mesh') Object.assign(s.shape, { shapeType: 'Mesh', mesh: PAINTED }); })), ...(kind === 'Mesh' ? [] : [body(kind)])], [30], { random: true });

  const sprite = (edit: Edit = () => {}): Edit => s => { Object.assign(s.shape, { shapeType: 'Sprite', sprite: LETTER, spritePixelsPerUnit: 40, spritePivot: { x: 0.25, y: 0.4 } }); edit(s); };
  for (const mode of SCALING_MODES) add(`src-sprite-${mode.toLowerCase()}`, G, `Sprite，${mode} 縮放`, [jet('SpriteRenderer', all(scaling(mode), sprite()))], [40]);
  for (const type of MESH_SHAPE_TYPES) add(`src-sprite-${type.toLowerCase()}`, G, `Sprite，從 ${type} 隨機發射`, [cloud('SpriteRenderer', sprite(s => { s.shape.meshShapeType = type; }))], [1], { random: true });
  add('src-sprite-texture', G, 'Sprite，Shape 貼圖給顏色', [cloud('SpriteRenderer', sprite(s => { s.shape.meshShapeType = 'Triangle'; s.shape.texture = LETTER; }))], [1], { random: true });

  const show = { visible: true };
  add('src-see-mesh', G, '看得到的球，顏色與貼圖', [jet('MeshRenderer', s => { s.emission.rateOverTime = constant(0); }), body('MeshRenderer', { ...show, mesh: 'builtin:Sphere', baseMap: LETTER, color: { r: 1, g: 0.7, b: 0.5, a: 1 } }, s => { s.transform.scale = xyz(1.6, 1.2, 1.4); })], [30], { slack: 0.03 });
  add('src-see-mirrored', G, '看得到的方塊，鏡像縮放', [jet('MeshRenderer'), body('MeshRenderer', { ...show, mesh: OBJ, baseMap: LETTER }, s => { s.transform.scale = xyz(-1.2, 1, 1); })], [30]);
  // Unity bends what it shows only once per frame, and there is one frame to a case: one picture each.
  for (const step of [30, 75]) add(`src-see-tube-${step}`, G, `看得到的骨架模型，第 ${step} 步`, [jet('SkinnedMeshRenderer', world), body('SkinnedMeshRenderer', show)], [step]);
  add('src-see-sprite', G, '看得到的 Sprite，翻轉，排序在粒子之後', [jet('SpriteRenderer'), body('SpriteRenderer', { ...show, flipX: true, sortingOrder: 1, color: { r: 1, g: 0.8, b: 0.9, a: 0.7 } })], [30]);
  add('src-see-sprite-far', G, '看得到的 Sprite，依距離排序', [jet('SpriteRenderer', world), body('SpriteRenderer', { ...show, flipY: true, color: { r: 1, g: 1, b: 1, a: 1 } }, s => { s.transform.rotation = xyz(0, 0, 0); s.transform.position.z = 1.5; })], [30]);
  for (const [file, ref] of CHARACTERS) {
    if (!models.has(ref)) continue;
    const hero = (o: Partial<SourceConfig> = {}, edit: Edit = () => {}) => body('SkinnedMeshRenderer', { model: ref, clip: 'Walking_A', ...o }, edit), at = (part: string, edit: Edit = () => {}): Edit => s => { s.shape.sourceMesh = `Skeleton_Minion_${part}`; edit(s); };
    for (const space of ['Local', 'World'] as const) add(`src-${file}-${space.toLowerCase()}`, G, `角色（${file.toUpperCase()}）走路，從身體發射，${space} 模擬`, [jet('SkinnedMeshRenderer', at('Body', s => { s.main.simulationSpace = space; s.emission.rateOverTime = constant(80); })), hero()], [1, 50, 110]);
    for (const type of MESH_SHAPE_TYPES) add(`src-${file}-${type.toLowerCase()}`, G, `角色（${file.toUpperCase()}）走路，從手臂的 ${type} 隨機發射`, [cloud('SkinnedMeshRenderer', at('ArmLeft', all(world, s => { s.shape.meshShapeType = type; }))), hero({}, s => { s.transform.scale = xyz(1, 1, 1); })], [25], { random: true });
    add(`src-${file}-trails`, G, `角色（${file.toUpperCase()}）跳躍，從頭部發射拖尾，角色移動`, [jet('SkinnedMeshRenderer', at('Head', all(world, s => { s.emission.rateOverTime = constant(40); s.trails.enabled = true; s.trails.minVertexDistance = 0.05; }))), hero({ clip: 'Jump_Full_Long' })], [60], { sourceMove: { velocity: xyz(-1, 0, 0), acceleration: xyz(0, 0, 0) } });
    add(`src-${file}-see`, G, `看得到的角色（${file.toUpperCase()}）`, [jet('SkinnedMeshRenderer', at('Body', world)), hero(show, s => { s.transform = { position: xyz(0, 0, 0), rotation: xyz(0, 160, 0), scale: xyz(1.2, 1.2, 1.2) }; })], [50]);
  }
  animationCases(add, { jet, cloud, body, all, world, scaling }, LETTER, RING);
  add('src-nested', G, '來源放在縮放過的父物件下', [jet('MeshRenderer', world), (() => { const g = emptyNode('Group'); g.transform = { position: xyz(0.5, 0, 0), rotation: xyz(0, 0, 25), scale: xyz(1.5, 0.7, 1) }; return g; })(), body('MeshRenderer', {}, s => { s.depth = 1; })], [40]);
  add('src-missing', G, '沒有指定來源', [jet('MeshRenderer', s => { s.shape.source = ''; })], [40]);
  add('src-inactive', G, '來源物件關閉', [jet('MeshRenderer'), body('MeshRenderer', show, s => { s.active = false; })], [40]);
  add('src-size', G, '預設 Billboard 粒子與 Hierarchy 縮放的來源', [(() => { const s = defaultSystem('Many'); Object.assign(s.main, { startSpeed: constant(0), startSize: constant(0.4), startLifetime: constant(9), scalingMode: 'Hierarchy' }); s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [{ ...defaultBurst(), count: constant(6) }] }; from('MeshRenderer')(s); s.main.scalingMode = 'Hierarchy'; return s; })(), body('MeshRenderer')], [1]);
}
