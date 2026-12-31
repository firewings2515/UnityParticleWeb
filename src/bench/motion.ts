import { between, constant, curve, defaultBurst, defaultCollider, defaultField, defaultSubEmitter, emptyNode, gradient, key, linearKeys, over } from '../core/defaults';
import { FIELD_SHAPES, TRIGGER_SHAPES, type ForceField, type MinMaxCurve, type ParticleSystemConfig, type SubEmitter, type Vec3 } from '../core/types';
import type { BenchCase } from './cases';

type Add = (id: string, group: string, title: string, systems: ParticleSystemConfig[], steps: number[], extra?: Partial<BenchCase>) => void;
type Make = (edit: (s: ParticleSystemConfig) => void) => ParticleSystemConfig;
type Edit = (s: ParticleSystemConfig) => void;
const xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const lin = (from: number, to: number): MinMaxCurve => { const k = Math.max(Math.abs(from), Math.abs(to), 1e-6); return curve(linearKeys(from / k, to / k), k); };

/** The modules that change how particles move, and what depends on their speed. */
export function motionCases(add: Add, one: Make, many: Make, TILES: string, oblique: BenchCase['camera']) {
  const M = '運動模組', SPACES = ['Local', 'World'] as const;
  const fly = (edit: Edit) => one(s => {
    s.transform.rotation = xyz(-40, 60, 0); s.transform.position.y = 1;
    Object.assign(s.main, { startSpeed: constant(1.5), startSize: constant(0.35), startLifetime: constant(1.4) });
    s.emission.rateOverTime = constant(7.3);
    edit(s);
  });
  const on = <K extends 'velocityOverLifetime' | 'limitVelocityOverLifetime' | 'inheritVelocity' | 'lifetimeByEmitterSpeed' | 'forceOverLifetime' | 'colorBySpeed' | 'externalForces' | 'trigger' | 'collision' | 'trails' | 'sizeBySpeed' | 'rotationBySpeed' | 'noise'>(k: K, o: Partial<ParticleSystemConfig[K]>): Edit => s => { Object.assign(s[k], { enabled: true }, o); };
  const all = (...e: Edit[]): Edit => s => { for (const f of e) f(s); };
  const world: Edit = s => { s.main.simulationSpace = 'World'; }, scaled: Edit = s => { s.transform.scale = xyz(1.5, 0.7, 1.2); }, stretch: Edit = s => { Object.assign(s.renderer, { renderMode: 'Stretch', lengthScale: 1, velocityScale: 0.3 }); };
  const fall: Edit = s => { s.main.gravityModifier = constant(0.3); };
  const vol = (o: Partial<ParticleSystemConfig['velocityOverLifetime']>) => on('velocityOverLifetime', o), axes = { x: constant(0.8), y: constant(-0.5), z: constant(1) };
  const bend = { x: curve([key(0, 0, 4), key(0.4, 1, 0), key(1, -0.6, -2)], 2), y: lin(1, -1), z: constant(0) };
  const orbit = { orbitalX: constant(0.5), orbitalY: constant(2.5), orbitalZ: constant(1), orbitalOffsetX: constant(0.6), radial: constant(0.4) };

  add('shape-off-scaled', M, 'Shape 關閉、不等比縮放、World', [fly(all(world, scaled))], [40]);
  for (const sim of SPACES) for (const space of SPACES) add(`vol-${sim.toLowerCase()}-${space.toLowerCase()}`, M, `Velocity，${sim} 模擬、${space} 速度，縮放過`, [fly(all(scaled, vol({ ...axes, space }), s => { s.main.simulationSpace = sim; }))], [20, 70]);
  add('vol-curve', M, 'Velocity 曲線，Stretch', [fly(all(vol(bend), stretch))], [20, 80]);
  add('vol-mixed-modes', M, 'Velocity 三軸模式不同，加重力', [fly(all(vol({ x: constant(1), y: lin(0, 1.5), z: constant(-0.5) }), fall))], [70]);
  for (const sim of SPACES) add(`orbital-${sim.toLowerCase()}`, M, `Orbital、Offset、Radial，${sim}`, [fly(all(vol({ ...orbit, x: constant(0.3) }), s => { s.main.simulationSpace = sim; }))], [10, 80]);
  add('orbital-scaled', M, 'Orbital 曲線，World 模擬、縮放過', [fly(all(world, scaled, vol({ orbitalZ: lin(0, 4), radial: lin(1, -1), orbitalOffsetY: constant(0.4) })))], [80]);
  add('vol-modifier', M, 'Speed Modifier 1.8，Orbital，Stretch', [fly(all(vol({ ...orbit, speedModifier: constant(1.8) }), stretch, fall))], [30, 70]);
  add('vol-align', M, 'Velocity Alignment 用總速度', [fly(all(vol(bend), s => { s.renderer.alignment = 'Velocity'; }))], [60], { camera: oblique });
  for (const sim of SPACES) for (const space of SPACES) add(`force-${sim.toLowerCase()}-${space.toLowerCase()}`, M, `Force，${sim} 模擬、${space} 力，縮放過`, [fly(all(scaled, on('forceOverLifetime', { x: constant(2), y: constant(1), z: constant(-3), space }), s => { s.main.simulationSpace = sim; }))], [20, 70]);
  add('force-curve', M, 'Force 曲線加重力', [fly(all(on('forceOverLifetime', { x: lin(-6, 6), y: lin(3, 0), z: lin(0, 0) }), fall))], [70]);
  add('limit', M, 'Limit Velocity，Dampen 0.2', [fly(on('limitVelocityOverLifetime', { limit: constant(0.5), dampen: 0.2 }))], [10, 80]);
  add('limit-curve', M, 'Limit 曲線，加 Velocity 與重力', [fly(all(on('limitVelocityOverLifetime', { limit: lin(1.5, 0.2), dampen: 0.15 }), vol(axes), fall, stretch))], [80]);
  for (const sim of SPACES) for (const space of SPACES) add(`limit-${sim.toLowerCase()}-${space.toLowerCase()}`, M, `Limit 分軸，${sim} 模擬、${space} 限制，縮放過`, [fly(all(scaled, on('limitVelocityOverLifetime', { separateAxes: true, limit: constant(0.3), limitY: constant(0.6), limitZ: constant(0.2), dampen: 0.1, space }), s => { s.main.simulationSpace = sim; }))], [80]);
  add('drag', M, 'Drag 乘大小與速度，Size over Lifetime', [fly(all(on('limitVelocityOverLifetime', { limit: constant(100), drag: constant(6) }), s => { s.main.startSize = constant(0.8); Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(0.2, 1) }); }))], [80]);
  add('drag-plain', M, 'Drag 固定值，會停下來', [fly(on('limitVelocityOverLifetime', { limit: constant(100), drag: lin(0, 3), multiplyDragByParticleSize: false, multiplyDragByParticleVelocity: false }))], [80]);
  const ramp = over(gradient([[0, 1, 0.1, 0.1], [0.5, 0.2, 1, 0.3], [1, 0.3, 0.4, 1]], [[0, 0.4], [1, 1]]));
  add('by-speed', M, 'Color、Size、Rotation by Speed，加重力', [fly(all(fall, s => { s.main.gravityModifier = constant(0.6); }, on('colorBySpeed', { color: ramp, range: { min: 1, max: 4 } }), on('sizeBySpeed', { size: lin(0.3, 1.6), range: { min: 0.5, max: 4 } }), on('rotationBySpeed', { z: lin(0, 300), range: { min: 0, max: 4 } })))], [20, 80]);
  add('by-speed-axes', M, 'Size、Rotation by Speed 分軸，Velocity 也算，加 over Lifetime', [fly(all(vol(bend), on('sizeBySpeed', { separateAxes: true, size: lin(0.3, 1.6), y: lin(1, 0.5), z: constant(1), range: { min: 0, max: 3 } }), on('rotationBySpeed', { separateAxes: true, x: lin(0, 100), y: lin(50, 0), z: lin(0, 300), range: { min: 0, max: 3 } }), s => { Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(0.5, 1.5) }); Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(40) }); }))], [30, 80]);
  add('by-speed-modifier', M, 'by Speed 不受 Speed Modifier 影響', [fly(all(vol({ x: constant(1), speedModifier: constant(2) }), on('sizeBySpeed', { size: lin(0, 1), range: { min: 0, max: 5 } })))], [50]);
  add('vol-hierarchy', M, 'World 模擬、父物件縮放過，Velocity 與 Force', [Object.assign(emptyNode('Parent'), { transform: { position: xyz(0.3, 0.2, 0), rotation: xyz(0, 20, 15), scale: xyz(1.4, 0.8, 1.1) } }), Object.assign(fly(all(world, vol({ ...axes, space: 'World' }), on('forceOverLifetime', { x: constant(1), space: 'World' }), s => { s.main.scalingMode = 'Hierarchy'; })), { depth: 1 })], [70]);

  for (const mode of ['PauseUntilReplaced', 'LoopUntilReplaced'] as const) add(`ring-${mode === 'PauseUntilReplaced' ? 'pause' : 'loop'}`, M, `Ring Buffer，${mode}`, [fly(s => {
    Object.assign(s.main, { ringBufferMode: mode, ringBufferLoop: { min: 0.25, max: 0.75 }, maxParticles: 6, startLifetime: constant(0.5), startSpeed: constant(0.7) }); s.emission.bursts = [];
    Object.assign(s.colorOverLifetime, { enabled: true, color: ramp }); Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(0.3, 1) });
  })], [20, 45, 80, 130, 200]);
  add('sheet-speed', M, 'Texture Sheet 依速度，Range 1–4', [fly(all(fall, s => { s.main.startSize = constant(0.6); s.renderer.material.baseMap = TILES; Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 4, numTilesY: 4, timeMode: 'Speed', speedRange: { min: 1, max: 4 } }); }))], [5, 40, 80]);
  add('sheet-speed-cycles', M, 'Texture Sheet 依速度，2 Cycles、Start Frame', [fly(all(fall, s => { s.main.startSize = constant(0.6); s.renderer.material.baseMap = TILES; Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 4, numTilesY: 4, timeMode: 'Speed', cycleCount: 2, startFrame: constant(0.3), speedRange: { min: 0, max: 5 } }); }))], [5, 40, 80]);

  // Collision: size and speed are such that every particle touches a plane.
  const C = '碰撞', hit = (o: Partial<ParticleSystemConfig['collision']>, ...e: Edit[]) => fly(all(s => { s.transform.rotation = xyz(0, 90, 0); s.main.startSize = constant(0.3); }, on('collision', { planes: [{ position: xyz(1, 0, 0), rotation: xyz(0, 0, 60) }, { position: xyz(0, -0.3, 0), rotation: xyz(0, 0, 0) }], ...o }), ...e));
  for (const sim of SPACES) add(`hit-${sim.toLowerCase()}`, C, `兩個平面，${sim}`, [hit({ bounce: constant(0.6), dampen: constant(0.1) }, fall, s => { s.main.simulationSpace = sim; })], [40, 60, 90]);
  add('hit-loss', C, 'Lifetime Loss、Radius Scale', [hit({ lifetimeLoss: constant(0.3), radiusScale: 0.5 }, fall)], [50, 80]);
  add('hit-kill', C, 'Max Kill Speed', [hit({ maxKillSpeed: 1.7 }, s => { s.main.gravityModifier = constant(0.2); })], [40, 45, 80]);
  add('hit-size', C, 'Size over Lifetime、Velocity、Drag', [hit({ bounce: lin(1, 0.2) }, fall, vol({ x: constant(0.4) }), on('limitVelocityOverLifetime', { limit: constant(100), drag: constant(1) }), s => { Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(0.5, 1.5) }); })], [40, 80]);
  add('hit-scaled', C, '縮放過的 Local 系統', [hit({}, fall, scaled)], [40, 80]);
  add('hit-scaled-world', C, '縮放過的 World 系統', [hit({}, fall, scaled, world)], [40, 80]);

  // Trails: the picture shows them, the numbers only their particles.
  const G = '力場', fields = (o: Partial<ForceField>[], ...e: Edit[]) => fly(all(s => { s.transform.rotation = xyz(0, 90, 0); s.main.startSpeed = constant(1.5); s.main.startSize = constant(0.4); }, on('externalForces', { fields: o.map(f => ({ ...defaultField(), position: xyz(0.5, 1.8, 0), gravity: constant(0), endRange: 2.5, ...f })) }), ...e));
  const turn = { rotationSpeed: constant(2), rotationAttraction: constant(0.1) }, inward = lin(1, 0.2);
  for (const shape of FIELD_SHAPES) for (const [id, o] of [['push', { directionX: constant(1), directionY: inward, directionZ: constant(0.5) }], ['pull', { gravity: constant(0.15) }], ['turn', turn]] as const)
    add(`field-${shape.toLowerCase()}-${id}`, G, `${shape}，${id === 'push' ? 'Direction' : id === 'pull' ? 'Gravity' : 'Rotation'}`, [fields([{ shape, length: 3, rotation: xyz(20, 0, 30), ...o }])], [20, 60]);
  add('field-focus', G, 'Gravity Focus、Start Range', [fields([{ gravity: lin(0.1, 0.2), gravityFocus: 0.5, startRange: 0.3 }])], [20, 60]);
  for (const size of [false, true]) for (const speed of [false, true]) add(`field-drag${size ? '-size' : ''}${speed ? '-speed' : ''}`, G, `Drag${size ? '，乘上大小' : ''}${speed ? '，乘上速度' : ''}`, [fields([{ drag: constant(1.2), multiplyDragByParticleSize: size, multiplyDragByParticleVelocity: speed }], s => { Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(1, 3) }); })], [20, 60]);
  add('field-all', G, '全部一起，Multiplier 1.5', [fields([{ directionX: constant(0.5), gravity: constant(0.05), ...turn, drag: constant(0.5) }], s => { s.externalForces.multiplier = 1.5; })], [20, 60]);
  // Only what adds up: in which order Unity takes several fields differs from run to run.
  add('field-two', G, '兩個力場', [fields([{ directionX: constant(0.5) }, { position: xyz(1, 1, 0), directionY: lin(1, -1) }])], [20, 60]);
  add('field-world', G, 'World 空間', [fields([{ gravity: constant(0.05), ...turn }], world)], [20, 60]);
  add('field-scaled', G, '不等比縮放的系統', [fields([{ directionX: constant(1), gravity: constant(0.05), drag: constant(1) }], scaled)], [20, 60]);
  add('field-modules', G, '加上 Gravity、Force、Velocity 和 Limit', [fields([{ gravity: constant(0.05), ...turn }], fall, on('forceOverLifetime', { x: constant(1) }), vol({ y: constant(0.5) }), on('limitVelocityOverLifetime', { limit: constant(2), dampen: 0.1 }))], [20, 60]);

  const Y = '觸發', gate = (o: Partial<ParticleSystemConfig['trigger']>, ...e: Edit[]) => many(all(s => { Object.assign(s.shape, { shapeType: 'Rectangle', scale: xyz(0.001, 0.001, 0.001) }); s.transform.position = xyz(-2, 1.4, 0); s.transform.rotation = xyz(0, 90, 0); Object.assign(s.main, { startSpeed: constant(2.3), startSize: constant(0.3), startLifetime: constant(3) }); s.emission.bursts = []; s.emission.rateOverTime = constant(12); },
    on('trigger', { inside: 'Ignore', colliders: [{ ...defaultCollider(), position: xyz(0.3, 1.6, 0), rotation: xyz(0, 0, 25), scale: xyz(1, 0.6, 0.8) }], ...o }), ...e));
  for (const k of ['inside', 'outside', 'enter', 'exit'] as const) add(`trigger-${k}`, Y, `${k} 時消失`, [gate({ [k]: 'Kill' }, ...(k === 'outside' ? [((s) => { s.transform.position = xyz(-0.2, 1.4, 0); }) as Edit] : []))], [30, 100]);
  for (const shape of TRIGGER_SHAPES) add(`trigger-${shape.toLowerCase()}`, Y, `${shape}，粒子從旁邊擦過、變大`, [gate({ inside: 'Kill', radiusScale: 0.8, colliders: [{ shape, position: xyz(0.3, 1.9, 0.1), rotation: xyz(10, 0, 65), scale: xyz(0.5, 0.7, 0.6) }] }, s => { s.shape.scale = xyz(0.001, 1.5, 1); Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(0.5, 2) }); })], [30, 100], { random: true, camera: { position: xyz(0, 1, -14), target: xyz(0, 1, 0) } });
  add('trigger-fast', Y, '一步就穿過去', [gate({ enter: 'Kill' }, s => { s.main.startSpeed = constant(90); s.main.startLifetime = constant(0.1); s.emission.rateOverTime = constant(60); })], [10]);
  add('collision-gone', C, '碰撞的那一步就看不見', [gate({ enabled: false }, on('collision', { planes: [{ position: xyz(0.3, 0, 0), rotation: xyz(0, 0, 90) }], lifetimeLoss: constant(1) }))], [58, 59, 60, 61, 62, 63]);
  add('trigger-trail', Y, '有拖尾的粒子', [gate({ inside: 'Kill' }, on('trails', { lifetime: constant(0.2) }))], [58, 59, 60, 61, 62, 70]);
  add('trigger-scaled', Y, '不等比縮放、World 空間、兩個碰撞體', [gate({ exit: 'Kill', colliders: [{ ...defaultCollider(), position: xyz(-0.5, 1.5, 0) }, { ...defaultCollider(), position: xyz(0.9, 1.5, 0), scale: xyz(0.5, 0.5, 0.5) }] }, scaled, world)], [30, 100]);

  const T = '拖尾', paint = over(gradient([[0, 1, 0.9, 0.3], [1, 0.9, 0.2, 0.6]], [[0, 1], [1, 0.2]]));
  const trail = (o: Partial<ParticleSystemConfig['trails']>, ...e: Edit[]) => fly(all(s => { Object.assign(s.main, { startSize: constant(0.3), gravityModifier: constant(0.5), startSpeed: constant(3) }); s.emission.rateOverTime = constant(3.7); s.renderer.trailMaterial.baseMap = TILES; }, on('trails', { minVertexDistance: 0.21, ...o }), ...e));
  add('trail', T, '基本', [trail({})], [10, 40, 80]);
  add('trail-short', T, 'Lifetime 0.15、點距 0.05、寬度與顏色', [trail({ lifetime: constant(0.15), minVertexDistance: 0.05, widthOverTrail: lin(1, 0), colorOverTrail: paint })], [40, 80]);
  add('trail-wide', T, '寬拖尾，線段比寬度短', [trail({ lifetime: constant(0.5), minVertexDistance: 0.05 }, s => { s.main.startSize = constant(1); })], [40, 80]);
  for (const mode of ['Tile', 'DistributePerSegment', 'RepeatPerSegment', 'Static'] as const) add(`trail-${mode.toLowerCase()}`, T, `Texture Mode ${mode}`, [trail({ textureMode: mode, textureScale: { x: 0.7, y: 1 }, lifetime: constant(0.3) })], [60]);
  add('trail-color', T, '粒子顏色、Color over Lifetime、Size over Lifetime', [trail({ colorOverLifetime: paint, lifetime: constant(0.3) }, s => { Object.assign(s.colorOverLifetime, { enabled: true, color: ramp }); Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(0.3, 1.5) }); })], [40, 80]);
  add('trail-life', T, 'Size affects Lifetime，不影響寬度', [trail({ sizeAffectsLifetime: true, sizeAffectsWidth: false, widthOverTrail: constant(0.1), minVertexDistance: 0.05, inheritParticleColor: false })], [60]);
  const straight = (size: number, o: Partial<ParticleSystemConfig['trails']> = {}) => trail({ lifetime: constant(0.5), minVertexDistance: 0.1, ...o }, s => { Object.assign(s.main, { gravityModifier: constant(0), startSize: constant(size), startSpeed: constant(3) }); });
  for (const [id, size] of [['wide', 0.4], ['thin', 0.06], ['hair', 0.02], ['speck', 0.006]] as const) {
    add(`trail-line-${id}`, T, `等速直線，寬 ${size}`, [straight(size)], [23, 40, 80]);
    add(`trail-line-${id}-taper`, T, `等速直線，寬 ${size}，漸窄、點距 0.03`, [straight(size, { widthOverTrail: lin(1, 0), minVertexDistance: 0.03 })], [23, 40, 80]);
  }
  add('trail-scaled', T, '縮放過，World 模擬', [trail({ lifetime: constant(0.3) }, scaled, world)], [60]);
  add('trail-scaled-local', T, '縮放過，Local 模擬', [trail({ lifetime: constant(0.3) }, scaled)], [60]);
  add('trail-orbital', T, '繞圈的拖尾', [trail({ lifetime: constant(0.6), minVertexDistance: 0.05, widthOverTrail: lin(1, 0) }, s => { s.main.gravityModifier = constant(0); s.main.startSpeed = constant(0.5); s.main.startLifetime = constant(3); }, vol({ orbitalY: constant(4), orbitalZ: constant(2), orbitalOffsetX: constant(0.8), y: constant(0.4) }))], [60, 120], { camera: oblique });
  add('trail-hit', T, '碰撞後的拖尾', [trail({ lifetime: constant(0.4) }, on('collision', { bounce: constant(0.7) }))], [60, 90]);
  add('trail-grow', T, '尾端比頭端寬', [trail({ lifetime: constant(0.4), widthOverTrail: lin(0.2, 2) })], [60]);
  add('trail-large', T, '放大三倍', [trail({ lifetime: constant(0.4), minVertexDistance: 0.11 }, s => { s.transform.scale = xyz(2.5, 2.5, 2.5); s.main.startSpeed = constant(1.3); s.main.startSize = constant(0.12); })], [60]);
  add('ribbon-grow', T, 'Ribbon，大小隨壽命改變', [trail({ mode: 'Ribbon' }, s => { s.emission.rateOverTime = constant(11); Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(2, 0.3) }); })], [60]);
  add('trail-only', T, '粒子不顯示，只有拖尾', [trail({ lifetime: constant(0.4), widthOverTrail: lin(1, 0) }, s => { s.renderer.renderMode = 'None'; })], [60]);
  add('ribbon', T, 'Ribbon', [trail({ mode: 'Ribbon', widthOverTrail: lin(1, 0.3), colorOverTrail: paint }, s => { s.emission.rateOverTime = constant(11); })], [60]);
  add('ribbon-3', T, 'Ribbon Count 3，Attach', [trail({ mode: 'Ribbon', ribbonCount: 3, attachRibbonsToTransform: true }, s => { s.emission.rateOverTime = constant(21); s.transform.rotation = xyz(-70, 60, 0); }, vol({ x: lin(-3, 3) }))], [60]);

  // Sub-emitters: the second system is fed by the first.
  const U = 'Sub Emitters', fed = (item: Partial<SubEmitter>, parent: Edit, child: Edit): ParticleSystemConfig[] => {
    const a = fly(all(s => { s.main.startSize = constant(0.3); s.subEmitters = { enabled: true, items: [{ ...defaultSubEmitter('Child'), ...item }] }; }, parent)), b = fly(all(s => {
      s.name = 'Child'; s.depth = 1; Object.assign(s.main, { startLifetime: constant(0.5), startSpeed: constant(0.7), startSize: constant(0.25) }); s.emission.rateOverTime = constant(11); s.transform.rotation = xyz(0, 0, 0); s.transform.position = xyz(0, 0, 0);
    }, child));
    return [a, b];
  };
  const puff = (n = 3): Edit => s => { s.emission.rateOverTime = constant(0); s.emission.bursts = [{ ...defaultBurst(), count: constant(n) }]; }, side: Edit = s => { Object.assign(s.shape, { enabled: true, shapeType: 'SingleSidedEdge', radiusMode: 'BurstSpread', radius: 0.3 }); };
  for (const sim of SPACES) add(`sub-birth-${sim.toLowerCase()}`, U, `Birth，子系統 ${sim} 模擬`, fed({}, fall, s => { s.main.simulationSpace = sim; }), [30, 60, 100]);
  add('sub-birth-shape', U, 'Birth，子系統有發射形狀、旋轉和縮放', fed({}, fall, all(world, side, s => { s.emission.rateOverTime = constant(7); s.transform.rotation = xyz(20, 30, 40); s.transform.scale = xyz(1, 2, 0.5); s.main.scalingMode = 'Local'; })), [60], { camera: oblique });
  add('sub-birth-shape-local', U, '同上，Local 模擬', fed({}, fall, all(side, s => { s.emission.rateOverTime = constant(7); s.transform.rotation = xyz(20, 30, 40); s.transform.scale = xyz(1, 2, 0.5); s.main.scalingMode = 'Local'; })), [60], { camera: oblique });
  add('sub-birth-parent-scaled', U, '父系統縮放過', fed({}, all(fall, scaled), s => { s.main.scalingMode = 'Hierarchy'; }), [60], { camera: oblique });
  for (const mode of ['Local', 'Shape'] as const) add(`sub-birth-parent-scaled-${mode.toLowerCase()}`, U, `父系統縮放過，子系統 Scaling Mode ${mode}`, fed({}, all(fall, scaled, s => { s.main.scalingMode = 'Hierarchy'; }), all(side, s => { s.main.scalingMode = mode; s.transform.rotation = xyz(20, 30, 40); s.transform.scale = xyz(1, 2, 0.5); })), [60], { camera: oblique });
  for (const a of SPACES) for (const b of SPACES) add(`sub-birth-parent-scaled-${a}-${b}`.toLowerCase(), U, `父系統縮放過，父 ${a}、子 ${b} 模擬`, fed({}, all(fall, scaled, s => { s.main.simulationSpace = a; s.main.scalingMode = 'Hierarchy'; }), all(side, s => { s.main.simulationSpace = b; s.main.scalingMode = 'Hierarchy'; s.transform.rotation = xyz(20, 30, 40); s.transform.scale = xyz(1, 2, 0.5); })), [60], { camera: oblique });
  add('sub-birth-ends', U, '子系統的 Duration 在一步的中間結束', fed({}, fall, s => { s.main.duration = 0.43; s.main.loop = false; s.emission.rateOverTime = constant(53); }), [30, 60]);
  add('sub-birth-delay', U, 'Start Delay 和隨時間變化的 Rate', fed({}, fall, s => { s.main.startDelay = constant(0.23); s.main.duration = 0.6; s.main.loop = false; s.emission.rateOverTime = lin(3, 60); }), [30, 60]);
  add('sub-birth-fast', U, '一步發射很多顆', fed({}, fall, all(world, s => { s.emission.rateOverTime = constant(187); s.main.startLifetime = constant(0.213); })), [40]);
  add('sub-birth-rolled', U, '父系統歪著', fed({}, all(fall, s => { s.transform.rotation = xyz(20, 90, 50); }), all(side, puff(3))), [40], { camera: oblique });
  add('sub-birth-bursts', U, 'Birth，Bursts、Start Delay、Duration', fed({}, fall, s => { s.main.startDelay = constant(0.1); s.main.duration = 0.4; s.main.loop = false; s.emission.bursts = [{ ...defaultBurst(), time: 0.05, count: constant(2), cycleCount: 3, repeatInterval: 0.13 }]; }), [30, 60]);
  add('sub-birth-loop', U, 'Birth，子系統 Looping', fed({}, fall, all(puff(2), s => { s.main.duration = 0.31; s.emission.rateOverTime = lin(4, 30); s.main.startSize = lin(0.1, 0.6); })), [30, 60, 90]);
  add('sub-birth-inherit', U, 'Birth，繼承顏色、大小、旋轉、壽命', fed({ inheritColor: true, inheritSize: true, inheritRotation: true, inheritLifetime: true }, all(fall, s => { s.main.startRotation = constant(30); s.main.startSize = constant(1); Object.assign(s.colorOverLifetime, { enabled: true, color: ramp }); Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(0.3, 1.5) }); }), s => { s.main.startLifetime = constant(1); s.main.startRotation = constant(15); }), [60, 100]);
  add('sub-birth-distance', U, 'Birth，Rate over Distance、Inherit Velocity', fed({}, fall, all(world, s => { s.emission.rateOverTime = constant(0); s.emission.rateOverDistance = constant(6); Object.assign(s.inheritVelocity, { enabled: true, curve: constant(0.4) }); })), [60]);
  add('sub-death', U, 'Death', fed({ type: 'Death' }, s => { s.main.startLifetime = constant(0.63); }, all(world, side, puff(5))), [50, 80]);
  add('sub-death-inherit', U, 'Death，繼承顏色和大小', fed({ type: 'Death', inheritColor: true, inheritSize: true }, all(fall, s => { s.main.startLifetime = constant(0.63); s.main.startSize = constant(0.8); Object.assign(s.colorOverLifetime, { enabled: true, color: ramp }); }), all(side, puff(2))), [50, 80]);
  add('sub-collision', U, 'Collision', fed({ type: 'Collision' }, all(fall, on('collision', { bounce: constant(0.7) })), all(world, side, puff(4))), [60, 90]);
  add('sub-nested', U, '兩層：子系統的粒子再觸發下一層', (() => { const [a, b] = fed({}, fall, all(world, s => { s.emission.rateOverTime = constant(4.1); s.main.startLifetime = constant(0.41); s.subEmitters = { enabled: true, items: [{ ...defaultSubEmitter('Last'), type: 'Death' }] }; })), c = fed({}, fall, all(world, side, puff(3)))[1]; c.name = 'Last'; c.depth = 2; return [a, b, c]; })(), [50, 80]);
  add('sub-nested-birth', U, '兩層都是 Birth', (() => { const [a, b] = fed({}, fall, all(world, side, s => { s.emission.rateOverTime = constant(4.1); s.main.startLifetime = constant(0.41); s.subEmitters = { enabled: true, items: [{ ...defaultSubEmitter('Last') }] }; })), c = fed({}, fall, all(world, s => { s.main.startLifetime = constant(0.31); }))[1]; c.name = 'Last'; c.depth = 2; return [a, b, c]; })(), [50, 80]);
  add('sub-nested-trail', U, '煙火：Death 的碎片再拖出 Birth', (() => { const [a, b] = fed({ type: 'Death' }, all(fall, s => { s.main.startLifetime = constant(0.43); }), all(world, side, puff(4), s => { s.main.startLifetime = constant(0.61); s.subEmitters = { enabled: true, items: [{ ...defaultSubEmitter('Last'), inheritSize: true }] }; })), c = fed({}, fall, all(world, puff(1), s => { s.emission.rateOverTime = constant(17); s.main.startSpeed = constant(0.1); s.main.startLifetime = constant(0.31); }))[1]; c.name = 'Last'; c.depth = 2; return [a, b, c]; })(), [50, 80]);
  add('sub-birth-deep', U, '中間隔著空物件', (() => { const [a, b] = fed({}, all(fall, scaled, s => { s.main.scalingMode = 'Hierarchy'; }), all(side, s => { s.main.scalingMode = 'Hierarchy'; s.transform.rotation = xyz(20, 30, 40); })); b.depth = 2; const e = emptyNode('Between'); e.depth = 1; e.transform = { rotation: xyz(15, -40, 25), scale: xyz(1, 1.6, 0.8), position: xyz(0.3, 0.2, 0.1) }; return [a, e, b]; })(), [60], { camera: oblique });
  add('sub-two', U, '同一個子系統給 Birth 和 Death 共用', (() => { const s = fed({}, fall, all(world, side, puff(2), s => { s.emission.rateOverTime = constant(6); })); s[0].main.startLifetime = constant(0.63); s[0].subEmitters.items.push({ ...defaultSubEmitter('Child'), type: 'Death' }); return s; })(), [50, 80]);
  add('sub-all', U, 'Birth、Collision、Death 各有子系統，父系統有 Noise 以外的運動', (() => { const [a, b] = fed({}, all(fall, on('collision', { bounce: constant(0.6) }), s => { Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(90) }); s.main.startLifetime = constant(1.03); }), all(world, s => { s.emission.rateOverTime = constant(9.1); })), c = fed({}, fall, all(world, side, puff(3)))[1], d = fed({}, fall, all(side, puff(5)))[1]; c.name = 'Hit'; d.name = 'End'; a.subEmitters.items.push({ ...defaultSubEmitter('Hit'), type: 'Collision', inheritRotation: true }, { ...defaultSubEmitter('End'), type: 'Death', inheritSize: true }); return [a, b, c, d]; })(), [60, 90]);
  add('sub-trails', U, '子系統有拖尾', fed({}, fall, all(world, s => { s.main.startSpeed = constant(1.5); s.main.startLifetime = constant(0.47); s.emission.rateOverTime = constant(4.3); s.renderer.trailMaterial.baseMap = TILES; }, on('trails', { minVertexDistance: 0.05, widthOverTrail: lin(1, 0) }))), [60]);

  // Emitters on the move.
  const move = { velocity: xyz(1.6, 0.4, 0), acceleration: xyz(-0.5, 0.6, 0.3) }, E = '移動的發射器';
  for (const sim of SPACES) add(`move-rate-${sim.toLowerCase()}`, E, `Rate over Time，${sim}`, [fly(s => { s.main.simulationSpace = sim; s.emission.rateOverTime = constant(33); s.main.startSize = constant(0.12); })], [20, 70], { move });
  for (const sim of SPACES) add(`move-distance-${sim.toLowerCase()}`, E, `Rate over Distance 加 Rate over Time，${sim}`, [fly(s => { s.main.simulationSpace = sim; s.emission.rateOverDistance = constant(9); s.main.startSize = constant(0.12); })], [20, 70], { move });
  add('move-distance-off', E, 'Rate over Distance，超過 Duration', [fly(all(world, s => { s.main.duration = 0.6; s.emission.rateOverDistance = constant(20); s.main.startSize = constant(0.12); }))], [30, 60], { move });
  for (const mode of ['Initial', 'Current'] as const) for (const [id, c] of [['', constant(0.7)], ['-curve', lin(1, 0)]] as const) add(`inherit-${mode.toLowerCase()}${id}`, E, `Inherit Velocity，${mode}${id && '，曲線'}`, [fly(all(world, on('inheritVelocity', { mode, curve: c }), stretch, s => { s.main.startSize = constant(0.12); s.emission.rateOverTime = constant(20); }))], [20, 70], { move });
  add('lifetime-emitter-speed', E, 'Lifetime by Emitter Speed', [fly(all(world, on('lifetimeByEmitterSpeed', { curve: lin(1, 0.2), range: { min: 1.2, max: 2 } }), s => { s.emission.rateOverTime = constant(21); s.main.startSize = constant(0.12); }))], [20, 70], { move });
  for (const worldSpace of [false, true]) add(`trail-move${worldSpace ? '-world' : ''}`, E, `拖尾，World Space ${worldSpace ? '開' : '關'}`, [trail({ worldSpace, lifetime: constant(0.5), minVertexDistance: 0.05 })], [60], { move });
  add('trail-move-sim', E, '拖尾，World 模擬', [trail({ lifetime: constant(0.5) }, world)], [60], { move });
  add('sub-move', E, 'Sub Emitters，World 模擬', fed({}, all(fall, world), world), [60], { move });
  add('sub-move-distance', E, 'Sub Emitters，Rate over Distance 和 Inherit Velocity', fed({}, fall, all(world, s => { s.emission.rateOverTime = constant(0); s.emission.rateOverDistance = constant(6); Object.assign(s.inheritVelocity, { enabled: true, curve: constant(0.4) }); })), [80], { move });
  add('sub-move-local', E, 'Sub Emitters，Local 模擬', fed({}, fall, () => {}), [60], { move });
  add('move-orbital', E, 'World 模擬的 Orbital 跟著發射器', [fly(all(world, vol(orbit)))], [70], { move });

  // Known in advance or not, prewarming takes another path.
  const loop: Edit = s => { Object.assign(s.main, { loop: true, prewarm: true, duration: 2 }); s.transform.position = xyz(0, 1.2, 0); };
  for (const [id, title, e] of [['vol', 'Velocity 曲線', vol(bend)], ['force', 'Force 曲線與重力', all(on('forceOverLifetime', { x: lin(-6, 6), y: lin(3, 0), z: lin(0, 0) }), fall)], ['orbital', 'Orbital', vol(orbit)], ['limit', 'Limit 與 Drag', on('limitVelocityOverLifetime', { limit: constant(0.6), dampen: 0.1, drag: constant(1) })], ['by-speed', 'Rotation by Speed', on('rotationBySpeed', { z: lin(0, 300), range: { min: 0, max: 4 } })]] as const)
    add(`prewarm-${id}`, M, `Prewarm，${title}`, [fly(all(loop, e))], [2, 50]);

  // Random ones: only the distributions can agree.
  const N = '雜訊與隨機', cloud = (e: Edit) => many(all(s => { Object.assign(s.shape, { shapeType: 'Box', scale: xyz(9, 9, 9) }); s.transform = { position: xyz(0, 1, 0), rotation: xyz(0, 0, 0), scale: xyz(1, 1, 1) }; Object.assign(s.main, { startSpeed: constant(0), startLifetime: constant(2), startSize: constant(0.1) }); }, e));
  // The box holds one whole period of the noise, so it does not matter where in it a system starts.
  const noise = (o: Partial<ParticleSystemConfig['noise']>) => cloud(on('noise', { frequency: 256 / 9, ...o })), R = { random: true, camera: { position: xyz(0, 1, -14), target: xyz(0, 1, 0) } };
  for (const quality of ['Low', 'Medium', 'High'] as const) add(`noise-${quality.toLowerCase()}`, N, `Noise，Quality ${quality}`, [noise({ quality, strength: constant(0.1) })], [1, 40], R);
  add('noise-octaves', N, 'Noise，3 Octaves、不 Damping、Scroll', [noise({ octaveCount: 3, octaveMultiplier: 0.6, octaveScale: 1.7, damping: false, scrollSpeed: constant(0.5), quality: 'High' })], [1, 40], R);
  add('noise-axes', N, 'Noise 分軸、曲線、Remap', [noise({ separateAxes: true, strength: lin(0, 0.3), strengthY: lin(0.1, 0.1), strengthZ: lin(0.2, 0), remapEnabled: true, remap: lin(0, 1), remapY: lin(-1, 0.5), remapZ: lin(1, -1) })], [20, 60], R);
  // What noise does to the size does not show in GetCurrentSize; tests/motion.test.ts has what BakeMesh gave.
  add('noise-amounts', N, 'Noise 影響旋轉', [noise({ positionAmount: constant(0.3), rotationAmount: constant(90) })], [40], R);
  add('noise-limit', N, 'Noise 加 Velocity 與 Limit', [cloud(all(on('noise', { frequency: 1.5, strength: constant(2) }), vol({ x: constant(1) }), on('limitVelocityOverLifetime', { limit: constant(1), dampen: 0.1 })))], [30], R);
  add('motion-random', N, '隨機的 Velocity、Force、Limit', [cloud(all(vol({ x: between(-1, 1), y: between(0, 2), z: between(0, 0), orbitalY: between(0, 2), speedModifier: constant(1) }), on('forceOverLifetime', { x: between(-2, 2), y: between(0, 1), z: between(-1, 0) }), on('limitVelocityOverLifetime', { limit: between(0.2, 3), dampen: 0.1 })))], [30, 70], R);
  add('force-randomized', N, 'Force Randomize，每步重抽', [cloud(on('forceOverLifetime', { x: between(-20, 20), y: between(0, 10), z: between(-5, 5), randomized: true }))], [30, 70], R);
}
