import { between, constant, curve, defaultBurst, gradient, key, linearKeys, over, rgba, solid } from '../core/defaults';
import type { MaterialConfig, MaterialProperty, MinMaxCurve, ParticleSystemConfig, ShaderFile, Vec3, VertexStream } from '../core/types';
import { loaded } from '../shader/registry';
import type { BenchCase } from './cases';
import classic from './shaders/Classic.shader?raw';
import coords from './shaders/Coords.shader?raw';
import dissolve from './shaders/Dissolve.shader?raw';
import language from './shaders/Language.shader?raw';
import instanced from './shaders/Instanced.shader?raw';
import passes from './shaders/Passes.shader?raw';
import sheetShader from './shaders/Sheet.shader?raw';
import shield from './shaders/Shield.shader?raw';
import shine from './shaders/Shine.shader?raw';
import streams from './shaders/Streams.shader?raw';

type Edit = (s: ParticleSystemConfig) => void;
type Add = (id: string, group: string, title: string, systems: ParticleSystemConfig[], steps: number[], extra?: Partial<BenchCase>) => void;
type Values = Record<string, number | number[] | string | { map: string; st?: number[]; linear?: boolean }>;
const xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
/** A round mesh of its own: Unity's sphere is only close to the one here, which bright edges would show. */
const BALL = (() => {
  const v: string[] = [], t: string[] = [], n: string[] = [], f: string[] = [], W = 32, H = 16;
  for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) {
    const a = x / W * 2 * Math.PI, b = y / H * Math.PI, p = [Math.sin(b) * Math.cos(a), -Math.cos(b), Math.sin(b) * Math.sin(a)];
    v.push(`v ${p.map(k => (k / 2).toFixed(5)).join(' ')}`); n.push(`vn ${p.map(k => k.toFixed(5)).join(' ')}`); t.push(`vt ${(x / W).toFixed(5)} ${(y / H).toFixed(5)}`);
    if (x < W && y < H) { const i = y * (W + 1) + x + 1, q = [i, i + W + 1, i + W + 2, i + 1].map(k => `${k}/${k}/${k}`); if (y > 0) f.push(`f ${q[0]} ${q[2]} ${q[3]}`); if (y < H - 1) f.push(`f ${q[0]} ${q[1]} ${q[2]}`); }
  }
  return `data:model/obj;name=Ball;base64,${btoa([...v, ...t, ...n, ...f].join('\n'))}`;
})();
const nameOf = (source: string) => /^\s*(?:\/\/[^\n]*\s*)*Shader\s+"([^"]+)"/.exec(source)![1];

/** Shaders by others, made with Amplify Shader Editor. They are not part of the repository: docs/BENCH.md tells where they are from. */
export const LOCAL = [['LTY', 'external/shaders/LTY.shader'], ['SinC', 'external/shaders/SinC.shader']] as const;
const local = new Map<string, string>();
export async function loadShaders(read: (path: string) => Promise<ArrayBuffer | null>) {
  await Promise.all(LOCAL.map(async ([id, path]) => { const b = local.has(id) ? null : await read(path); if (b) local.set(id, new TextDecoder().decode(b).replace(/^\uFEFF/, '')); }));
}
/** Any number of shaders by others, each drawn once as it comes: external/samples.json, made by scripts/pack-samples.mjs. */
interface Samples { repo: string; inc: [string, string][]; files: [string, string][] }
export const SAMPLES = 'external/samples.json';
let samples: ShaderFile[] = [], includes: ShaderFile[] = [];
export async function loadSamples(read: (path: string) => Promise<ArrayBuffer | null>) {
  const b = await read(SAMPLES);
  if (!b) return;
  const all = JSON.parse(new TextDecoder().decode(b)) as Samples[], once = new Map(all.flatMap(r => r.inc).reverse());
  includes = [...once].map(([name, source]) => ({ name, source }));
  // Many carry the same name, so each gets one of its own.
  samples = all.flatMap(r => r.files.map(([file, source], i) => ({ name: `Sample/${r.repo}-${i}-${file.replace(/\.shader$/, '').replace(/[^\w-]+/g, '_')}`, source })))
    .map(({ name, source }) => ({ name, source: source.replace(/^\uFEFF/, '').replace(/(^|\n)([ \t]*)Shader\s*"[^"]*"/, `$1$2Shader "${name}"`) }));
}
const UNMARKED = sheetShader.replace('[MainTexture] ', '').replace('Bench/Sheet', 'Bench/Unmarked');
export const benchShaders = (): ShaderFile[] => [...[streams, dissolve, shield, language, instanced, passes, coords, classic, shine, sheetShader, UNMARKED, ...local.values()].map(source => ({ name: nameOf(source), source })), ...samples, ...includes];

const values = (v: Values): MaterialProperty[] => Object.entries(v).map(([name, x]) => (typeof x === 'number' ? { name, value: [x], texture: '', linear: false } : Array.isArray(x) ? { name, value: x, texture: '', linear: false }
  : typeof x === 'string' ? { name, value: [1, 1, 0, 0], texture: x, linear: false } : { name, value: x.st ?? [1, 1, 0, 0], texture: x.map, linear: !!x.linear }));

export function shaderCases(add: Add, one: (edit: Edit) => ParticleSystemConfig, wall: () => ParticleSystemConfig, maps: { LETTER: string; RAMP: string; BUMPS: string; NOISE: string }, oblique: BenchCase['camera'], roll: BenchCase['camera']) {
  const G = '自訂 Shader', { LETTER, RAMP, BUMPS, NOISE } = maps;
  const look = (m: MaterialConfig, source: string, v: Values) => { m.shader = nameOf(source); m.properties = values(v); };
  const draw = (source: string, v: Values, edit: Edit = () => {}) => one(s => { look(s.renderer.material, source, v); edit(s); });
  const send = (...list: VertexStream[]): Edit => s => { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Color', 'UV', ...list]; };
  const all = (...e: Edit[]): Edit => s => { for (const f of e) f(s); };
  const custom = (which: 1 | 2, ...v: MinMaxCurve[]): Edit => s => { s.customData.enabled = true; const c = s.customData[which === 1 ? 'custom1' : 'custom2']; c.customMode = 'Vector'; c.components = v.length; v.forEach((x, i) => { c[(['x', 'y', 'z', 'w'] as const)[i]] = x; }); };

  // Every stream, as numbers turned into colours. Turned, scaled and moving, so that spaces show.
  const busy: Edit = s => {
    s.transform = { position: xyz(0.3, 1.4, 0.2), rotation: xyz(20, 30, 10), scale: xyz(1.2, 0.8, 1.1) };
    Object.assign(s.main, { startSpeed: constant(0.4), startSize3D: true, startSize: constant(2.4), startSizeY: constant(1.8), startSizeZ: constant(1.2), startRotation3D: true, startRotationX: constant(20), startRotationY: constant(-15), startRotation: constant(35), startColor: solid(rgba(0.8, 0.4, 0.2, 0.6)) });
  };
  const DEFAULT = 'default';
  const LIST: [string, VertexStream[] | typeof DEFAULT, number, number[], number[]][] = [
    ['normal', DEFAULT, 0, [0.5, 0.5, 0.5, 1], [0.5, 0.5, 0.5, 0]], ['color', DEFAULT, 2, [1, 1, 1, 1], [0, 0, 0, 0]], ['uv', DEFAULT, 3, [1, 1, 1, 0.5], [0, 0, 0.3, 0]], ['missing', DEFAULT, 4, [1, 1, 1, 0.5], [0, 0, 0.3, 0]],
    ['position', DEFAULT, 7, [0.25, 0.25, 0.25, 0.5], [0.5, 0, 0.5, 0]], ['center', ['SizeXY', 'Center'], 4, [0.5, 0.5, 0.5, 0.5], [0.3, 0, 0.3, 0]], ['size', ['UV2', 'SizeXYZ'], 4, [0.3, 0.3, 0.3, 0.5], [0, 0, 0, 0]],
    ['size-x', ['UV2', 'SizeX'], 4, [0.3, 0.3, 0.3, 0.5], [0, 0, 0, 0]], ['rotation', ['UV2', 'Rotation3D'], 4, [1, 1, 1, 0.5], [0.5, 0.5, 0, 0]], ['velocity', ['UV2', 'Velocity', 'Speed'], 4, [1, 1, 1, 1], [0.5, 0.5, 0.5, 0]],
    ['life', ['UV2', 'AgePercent', 'InvStartLifetime'], 4, [2, 1, 1, 0.5], [0, 0, 0, 0]], ['uv2', ['UV2'], 3, [1, 1, 1, 1], [0, 0, 0, 0]], ['straddle', ['AgePercent', 'Center'], 4, [0.5, 0.5, 0.5, 0.5], [0.3, 0, 0.3, 0]],
    ['tangent', ['Tangent'], 1, [0.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]], ['no-tangent', DEFAULT, 1, [0.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]], ['vertex', ['UV2', 'VertexID'], 4, [0.25, 0.25, 0.25, 0.5], [0, 0, 0, 0]],
  ];
  for (const [id, list, which, scale, bias] of LIST) for (const mode of ['Billboard', 'Mesh'] as const) {
    // Unity numbers a mesh's corners in an order of its own.
    if (id === 'vertex' && mode === 'Mesh') continue;
    for (const last of [0, 1]) add(`shader-stream-${id}${mode === 'Mesh' ? '-mesh' : ''}${last ? '-w' : ''}`, G, `頂點資料 ${id}${last ? ' 的第 4 個數' : ''}，${mode}`, [draw(streams, { _Which: which, _Scale: scale, _Bias: bias, _Last: last, _Cull: 2 }, all(busy, list === DEFAULT ? () => {} : send(...list), s => { Object.assign(s.renderer, { renderMode: mode, mesh: BALL }); }))], [1, 30]);
  }
  for (const mode of ['Stretch', 'HorizontalBillboard', 'VerticalBillboard'] as const) for (const [id, which] of [['normal', 0], ['tangent', 1]] as const)
    add(`shader-stream-${id}-${mode.toLowerCase()}`, G, `頂點資料 ${id}，${mode}`, [draw(streams, { _Which: which, _Scale: [0.5, 0.5, 0.5, 1], _Bias: [0.5, 0.5, 0.5, 0] }, all(busy, send('Tangent'), s => { s.renderer.renderMode = mode; }))], [20], { camera: oblique });
  for (const a of ['View', 'World', 'Local', 'Facing', 'Velocity'] as const) add(`shader-stream-tangent-${a.toLowerCase()}`, G, `頂點資料 tangent，Alignment ${a}`, [draw(streams, { _Which: 1, _Scale: [0.5, 0.5, 0.5, 1], _Bias: [0.5, 0.5, 0.5, 0] }, all(busy, send('Tangent'), s => { s.renderer.alignment = a; }))], [20], { camera: oblique });
  const sheet: Edit = s => { Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 4, numTilesY: 2, frameOverTime: curve(linearKeys(0, 1)) }); };
  for (const [id, list, scale] of [['uv2', ['UV2'], [1, 1, 1, 1]], ['blend', ['UV2', 'AnimBlend'], [1, 1, 1, 1]], ['frame', ['UV2', 'AnimFrame'], [0.125, 0.125, 0.125, 0.5]]] as const)
    add(`shader-sheet-${id}`, G, `序列圖的 ${list.join('、')}`, [draw(streams, { _Which: id === 'uv2' ? 3 : 4, _Scale: [...scale] }, all(send(...list), sheet))], [1, 30, 37, 71]);
  add('shader-trail', G, '拖尾的頂點資料', [one(s => { s.main.startSpeed = constant(2); s.main.startSize = constant(0.6); s.transform.rotation = xyz(-30, 60, 0); s.main.gravityModifier = constant(0.2); s.trails.enabled = true; s.trails.colorOverTrail = over(gradient([[0, 1, 0.2, 0.1], [1, 0.1, 0.4, 1]], [[0, 1], [1, 0.3]])); look(s.renderer.trailMaterial, streams, { _Which: 3 }); })], [40]);
  add('shader-trail-color', G, '拖尾的頂點顏色', [one(s => { s.main.startSpeed = constant(2); s.main.startSize = constant(0.6); s.transform.rotation = xyz(-30, 60, 0); s.trails.enabled = true; s.trails.colorOverTrail = over(gradient([[0, 1, 0.2, 0.1], [1, 0.1, 0.4, 1]], [[0, 1], [1, 0.3]])); look(s.renderer.trailMaterial, streams, { _Which: 2 }); })], [40]);

  // Custom Data.
  const show = (which: number, edit: Edit, scale = [1, 1, 1, 1]) => draw(streams, { _Which: which, _Scale: scale }, all(send('UV2', 'Custom1XYZW', 'Custom2XYZW'), edit));
  const ramp = custom(1, constant(0.7), curve(linearKeys(0, 1)), curve([key(0, 0), key(0.3, 1), key(1, 0.2)], 0.8), constant(0.4));
  add('shader-custom-vector', G, 'Custom Data，Vector 四個分量', [show(4, ramp)], [1, 30, 70]);
  add('shader-custom-vector-w', G, 'Custom Data，Vector 的 w', [draw(streams, { _Which: 4, _Last: 1 }, all(send('UV2', 'Custom1XYZW'), ramp))], [30]);
  add('shader-custom-two', G, 'Custom Data，只有 2 個分量', [show(4, custom(1, constant(0.3), constant(0.9)))], [1]);
  add('shader-custom-speed', G, 'Custom Data，Simulation Speed 3', [show(4, all(custom(1, curve(linearKeys(0, 1)), constant(0), curve(linearKeys(1, 0))), s => { s.main.simulationSpeed = 3; }))], [10, 30]);
  const tint: Edit = s => { s.customData.enabled = true; s.customData.custom2 = { ...s.customData.custom2, customMode: 'Color', color: over(gradient([[0, 1, 0.5, 0.1], [1, 0.1, 0.3, 0.9]], [[0, 1], [1, 0.2]])) }; };
  add('shader-custom-color', G, 'Custom Data，Color 漸層', [show(5, tint)], [1, 60]);
  add('shader-custom-off', G, 'Custom Data，模組關閉', [show(4, all(ramp, s => { s.customData.enabled = false; }))], [1]);
  add('shader-custom-partial', G, 'Custom1.xy 接在 UV 後面', [draw(streams, { _Which: 3 }, all(ramp, s => { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Color', 'UV', 'Custom1XY']; }))], [30]);

  // Colours, tiling and the language itself.
  add('shader-language', G, 'HLSL 語法的 16 種寫法', [draw(language, { _M: LETTER }, s => { s.main.startSize = constant(4.5); })], [1]);
  add('shader-language-2', G, 'HLSL 語法，換一組數值', [draw(language, { _V: [0.8, 0.2, 0.45, 1], _N: 3, _M: { map: RAMP, linear: true } }, s => { s.main.startSize = constant(4.5); })], [1]);
  add('shader-color', G, '材質顏色，超過 1 與 HDR', [draw(dissolve, { _MainTex: LETTER, _Color: [1.6, 0.5, 0.25, 0.8], _Amount: 0, _Source: 2 })], [1]);

  // Dissolve.
  const D: Values = { _MainTex: LETTER, _NoiseTex: { map: NOISE, linear: true } };
  add('shader-dissolve', G, '溶解，進度來自 Custom1.x', [draw(dissolve, D, all(custom(1, curve(linearKeys(0, 1))), s => { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Color', 'UV', 'Custom1X']; }))], [10, 50, 90]);
  add('shader-dissolve-alpha', G, '溶解，進度來自粒子透明度', [draw(dissolve, { ...D, _Source: 1, _EdgeColor: [0.1, 0.6, 3, 1] }, s => { s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 1, 1], [1, 1, 0.6, 0.3]], [[0, 1], [1, 0]])) }; })], [30, 80]);
  add('shader-dissolve-polar', G, '溶解，極座標與捲動', [draw(dissolve, { ...D, _Polar: 1, _Source: 2, _Amount: 0.45, _Speed: [0, 0, 0.1, -0.7], _MainTex: { map: RAMP, st: [2, 1.5, 0.25, 0.1] } })], [1, 45]);
  for (const [id, src, dst] of [['additive', 5, 1], ['screen', 4, 1], ['premultiply', 1, 10], ['multiply', 2, 0]] as const) add(`shader-blend-${id}`, G, `Blend [_Src] [_Dst]，${id}`, [wall(), draw(dissolve, { ...D, _Source: 2, _Amount: 0.4, _Src: src, _Dst: dst }, s => { s.transform.position.z = -1.5; s.main.startSize = constant(2); })], [20]);
  add('shader-dissolve-many', G, '溶解，很多粒子的隨機 Custom Data', [one(s => {
    Object.assign(s.main, { startSpeed: constant(0), startLifetime: constant(1), startSize: constant(0.5) }); s.emission.bursts = [{ ...defaultBurst(), count: constant(300) }];
    look(s.renderer.material, dissolve, D); custom(1, between(0.2, 0.8))(s); s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Color', 'UV', 'Custom1X'];
  })], [10], { random: true });
  add('shader-queue', G, 'Render Queue 不同的兩個 shader', [draw(dissolve, { _MainTex: RAMP, _Amount: 0, _Source: 2, _Dst: 0, _Src: 1 }, s => { s.main.startSize = constant(1.6); }), draw(language, { _M: LETTER }, s => { s.transform.position.z = -1; })], [1]);

  // Shield.
  const axes: Edit = s => { Object.assign(s.main, { startRotation3D: true, startRotationX: constant(35), startRotationY: constant(25), startRotation: constant(10) }); };
  const ball: Edit = s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: BALL }); s.main.startSize = constant(2.6); };
  add('shader-shield', G, '護盾：頂點波動、邊緣光、接觸面', [wall(), draw(shield, {}, ball)], [1, 40]);
  add('shader-shield-roll', G, '護盾，歪的視角', [wall(), draw(shield, { _Rings: 5, _Wave: [0.3, 5, 2, 0] }, ball)], [25], { camera: roll });
  add('shader-shield-bend', G, '護盾，扭曲後面', [wall(), draw(shield, { _Bend: 0.08, _BumpMap: { map: BUMPS, st: [3, 2, 0, 0] }, _Fade: 0 }, all(ball, s => { s.transform.position.z = -1.2; s.main.startSize = constant(1.8); }))], [1]);
  add('shader-shield-billboard', G, '護盾，用在 Billboard', [wall(), draw(shield, { _Wave: [0, 0, 0, 0], _Fade: 1.2 }, s => { s.transform.position.z = -0.3; s.main.startRotation = constant(20); })], [1]);

  // Written by hand: several passes, all eight sets of coordinates, CG for the Built-in pipeline, URP's lighting functions.
  add('shader-passes', G, '多個 Pass 的取捨與順序', [wall(), draw(passes, { _Map: LETTER }, s => { s.transform.position.z = -1.4; })], [1]);
  add('shader-passes-two', G, '多個 Pass，兩個系統重疊', [draw(passes, { _Map: RAMP }, s => { s.transform.position.x = -0.5; }), draw(passes, { _Map: LETTER, _Off: 0.9 }, s => { s.transform.position.x = 0.5; s.transform.position.z = -0.5; })], [1]);
  add('shader-passes-many', G, '多個 Pass，粒子之間重疊', [one(s => { Object.assign(s.main, { startLifetime: constant(2), startSpeed: constant(0) }); s.emission.bursts = [{ ...defaultBurst(), count: constant(5) }]; Object.assign(s.velocityOverLifetime, { enabled: true }); s.shape.enabled = true; Object.assign(s.shape, { shapeType: 'SingleSidedEdge', radius: 1.2, radiusMode: 'BurstSpread', arc: 360 }); look(s.renderer.material, passes, { _Map: RAMP }); })], [10]);
  add('shader-passes-trail', G, '多個 Pass 的拖尾', [one(s => { s.main.startSpeed = constant(2); s.main.startSize = constant(0.6); s.transform.rotation = xyz(-30, 60, 0); s.trails.enabled = true; look(s.renderer.trailMaterial, passes, { _Map: RAMP }); })], [40]);
  const eight = all(custom(1, constant(0.1), constant(0.3), constant(0.5), constant(0.7)), custom(2, constant(0.9), constant(0.6), constant(0.4), constant(0.2)));
  for (const [id, list] of [['few', []], ['four', ['UV2', 'Custom1XYZW', 'Custom2XYZW', 'AgePercent']], ['all', ['UV2', 'Custom1XYZW', 'Custom2XYZW', 'SizeXYZ', 'AgePercent', 'Velocity', 'InvStartLifetime', 'Center', 'SizeX', 'Rotation3D', 'AnimBlend']]] as [string, VertexStream[]][]) for (const mode of ['Billboard', 'Mesh'] as const) for (const last of [0, 1])
    add(`shader-coords-${id}${mode === 'Mesh' ? '-mesh' : ''}${last ? '-w' : ''}`, G, `TEXCOORD0–7，${id}，${mode}${last ? '，第 4 個數' : ''}`, [draw(coords, { _Last: last }, all(eight, send(...list), s => { s.renderer.renderMode = mode; }))], [20]);
  for (const k of ['PLAIN', 'GRAY', 'NORMAL', 'LIGHT', 'SCREEN', 'MATH']) add(`shader-classic-${k.toLowerCase()}`, G, `CG 寫法，MODE_${k}`, [draw(classic, { _MainTex: k === 'PLAIN' || k === 'GRAY' ? LETTER : '', _TintColor: [0.8, 0.5, 0.3, 0.45] }, all(k === 'NORMAL' || k === 'LIGHT' ? ball : () => {}, s => { s.renderer.material.keywords = [`MODE_${k}`]; }))], [1]);
  add('shader-classic-rim', G, 'CG 寫法，兩個關鍵字', [draw(classic, { _TintColor: [0.5, 0.2, 0.2, 0.5], _Cull: 2 }, all(ball, s => { s.renderer.material.keywords = ['RIM_ON', 'MODE_GRAY']; }))], [1]);
  for (const [how, id] of ['pbr', 'blinn', 'hand', 'unlit'].entries()) add(`shader-shine-${id}`, G, `URP 光照函式，${id}`, [draw(shine, { _How: how }, ball)], [1], { camera: oblique });
  const turnedMesh: Edit = s => {
    Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Cube', pivot: { x: 0.2, y: -0.1, z: 0 } }); s.transform.scale = { x: 1, y: 1.4, z: 0.8 };
    Object.assign(s.main, { startSize3D: true, startSizeX: constant(1.5), startSizeY: constant(0.9), startSizeZ: constant(1.2), startRotation3D: true, startRotationX: constant(30), startRotationY: constant(40), startRotationZ: constant(15), scalingMode: 'Hierarchy' });
  };
  for (const [show, id] of ['place', 'normal', 'back'].entries()) {
    add(`shader-instanced-${id}`, G, `GPU Instancing，${id}`, [draw(instanced, { _Show: show, _Out: 0.25 }, turnedMesh)], [1], { camera: oblique });
    add(`shader-instanced-off-${id}`, G, `GPU Instancing 關閉，${id}`, [draw(instanced, { _Show: show, _Out: 0.25 }, all(turnedMesh, s => { s.renderer.enableGPUInstancing = false; }))], [1], { camera: oblique });
  }
  add('shader-instanced-billboard', G, 'GPU Instancing 的 shader 用在 Billboard', [draw(instanced, { _Show: 0, _Out: 0.25 })], [1]);
  add('shader-instanced-many', G, 'GPU Instancing，每顆大小、角度與位置不同', [draw(instanced, { _Show: 0, _Out: 0.3 }, all(turnedMesh, s => {
    s.emission.rateOverTime = constant(4); s.emission.bursts = []; Object.assign(s.main, { startSpeed: constant(1), startLifetime: constant(2) }); s.transform.position.y = -1; s.transform.rotation = xyz(-90, 0, 0);
    Object.assign(s.sizeOverLifetime, { enabled: true, size: curve(linearKeys(0.2, 1)) }); Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(120) });
  }))], [100]);
  add('shader-shine-metal', G, 'UniversalFragmentPBR，金屬', [draw(shine, { _How: 0, _Metallic: 0.8, _Smoothness: 0.7 }, ball)], [1]);
  add('shader-shine-rough', G, 'UniversalFragmentPBR，粗糙、半透明、發光', [wall(), draw(shine, { _How: 0, _Smoothness: 0.1, _BaseColor: [0.3, 0.5, 0.9, 0.5], _Glow: [0.3, 0.1, 0, 1] }, all(ball, s => { s.transform.position.z = -1.2; s.main.startSize = constant(1.8); }))], [1]);
  add('shader-shine-gloss', G, 'UniversalFragmentBlinnPhong，光滑', [draw(shine, { _How: 1, _Smoothness: 0.9 }, ball)], [1]);

  // By others, as they come.
  for (const { name } of samples) {
    const props = loaded(name)?.shader?.props ?? [], maps = [LETTER, { map: NOISE, linear: true }, RAMP];
    const given: Values = Object.fromEntries(props.filter(p => p.kind === '2D').map((p, i) => [p.name, p.value === 'bump' ? { map: BUMPS, linear: true } : maps[i % 3]]));
    add(`sample-${name.slice(7)}`, '樣本 Shader', name.slice(7), [wall(), one(s => {
      s.renderer.material.shader = name; s.renderer.material.properties = values(given);
      s.main.startSize = constant(2.6); s.main.startColor = solid(rgba(0.9, 0.7, 0.5, 0.8)); s.transform.position.z = -1.4;
      all(custom(1, constant(0.2), constant(0.35), constant(0.15), constant(0.6)), custom(2, constant(0.5), constant(0.3), constant(0.8), constant(0.7)))(s);
      s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Tangent', 'Color', 'UV', 'UV2', 'Custom1XYZW', 'Custom2XYZW'];
    })], [20]);
  }

  // The ones worth a closer look, with their features on.
  const NUMBERS = { map: NOISE, linear: true }, seven = send('UV2', 'Custom1XYZW', 'Custom2XYZW');
  const pick = (repo: string, file: string) => samples.find(x => x.name.startsWith(`Sample/${repo}-`) && x.name.endsWith(`-${file}`))?.name;
  const closer = (id: string, title: string, name: string, v: Values, on: string[], edit: Edit, steps: number[], back: boolean) => add(`shader-${id}`, G, title, [...(back ? [wall()] : []), one(s => {
    Object.assign(s.renderer.material, { shader: name, properties: values(v), keywords: on });
    eight(s); edit(s);
  })], steps);
  const near: Edit = s => { s.main.startSize = constant(3.2); };
  const ess = pick('ess', 'VFXEssential');
  if (ess) {
    const E = (id: string, v: Values, edit: Edit = () => {}, steps = [1, 40], back = false) => closer(`ess-${id}`, `VFX Essential：${id}`, ess, { _DiffuseTex1: LETTER, ...v }, [], all(seven, edit), steps, back);
    E('main', { _ColorRGBA: [1.2, 0.6, 0.3, 0.9], _EmissionScaler: 1.5, _Saturation: -0.3, _Contrast: 0.2 });
    E('scroll', { _DiffuseTex1Speed: [0.3, -0.2, 0, 0], _Diff1Angle: 30, _Diff1AngleSpeed: 20, _Diff1WrapMode: 0, _Diff1WrapModeU: 0 });
    E('second', { _DiffuseTex2On: 1, _DiffuseTex2: RAMP, _Diff2BlendMode: 1, _Diff2EmissionScaler: 1.4, _Diff2Intensity: 0.7 });
    E('screen', { _DiffuseTex2On: 1, _DiffuseTex2: RAMP, _Diff2UVMode: 2 });
    E('dissolve', { _DissolveOn: 1, _DissolveTex: NUMBERS, _DissolveRangeCustom2x: 0.45, _SmoothIntensityCustom2y: 0.1, _DissolveEdgeRange: 0.1, _DissolveEdgeColor: [3, 1, 0.2, 1] });
    E('dissolve-custom', { _UseCustomData: 1, _DissolveOn: 1, _DissolveTex: NUMBERS, _DissolveMaskOn: 1, _DissolveMask: RAMP, _DissolveBlendType: 2, _DissolveEdgeRange: 0.15, _DissolveEdgeColor: [0.3, 1, 2, 1] });
    E('noise', { _NoiseTexOn: 1, _NoiseTex: NUMBERS, _NoiseIntensityCustom2z: 0.2, _NoiseSpeed: [0.2, 0.1, 0, 0], _MaskTexOn: 1, _MaskTex: RAMP });
    E('flow', { _NoiseTexOn: 1, _NoiseTex: BUMPS, _NoiseFlowMode: 1, _NoiseIntensityCustom2z: 0.3, _UseUVMask: 1, _NoiseUVMask: RAMP });
    E('fresnel', { _DiffuseTex1: '', _RimMode: 1, _FresnelColor: [0.3, 1, 2.5, 1], _FresnelBlendMode: 2, _CullMode: 2 }, ball);
    E('matcap', { _DiffuseTex1: '', _RimMode: 2, _MatCapTex: LETTER, _MatCapNormalOn: 1, _MatCapNormalTex: { map: BUMPS, linear: true }, _MatCapHue: 60, _CullMode: 2 }, ball);
    E('offset', { _DiffuseTex1: '', _VertexOffsetOn: 1, _VertexOffsetTex: NUMBERS, _VertexOffsetIntensityCustom2w: 0.4, _OffsetSpeed: [0.2, 0, 0, 0], _CullMode: 2, _ZWriteMode: 1 }, ball);
    E('depth', { _DepthOn: 1, _DepthSoftness: 0.8 }, near, [1], true);
    E('edge', { _DepthOn: 1, _EdgeMode: 1, _EdgeColor: [2, 0.5, 0.1, 1], _DepthSoftness: 0.6 }, near, [1], true);
    E('camera', { _CameraFadeOn: 1, _CameraFadeNear: 3, _CameraFadeFar: 7, _CameraFadeWidth: 3 });
  }
  const NOVA_ON = ['_BASE_MAP_MODE_2D', '_PARALLAX_MAP_MODE_2D', '_ALPHA_TRANSITION_MAP_MODE_2D', '_EMISSION_MAP_MODE_2D'];
  for (const [kind, name] of [['unlit', pick('nova', 'ParticlesUberUnlit')], ['lit', pick('nova', 'ParticlesUberLit')]] as const) if (name) {
    const lit = kind === 'lit', N = (id: string, v: Values, on: string[], edit: Edit = () => {}, steps = [1], back = false) =>
      closer(`nova-${kind}-${id}`, `NOVA ${kind}：${id}`, name, { _BaseMap: LETTER, _BlendSrc: 5, _BlendDst: 10, _ZWrite: 0, _Cull: 0, ...v }, [...NOVA_ON, ...(lit ? ['_RECEIVE_SHADOWS_ENABLED', '_SPECULAR_HIGHLIGHTS_ENABLED'] : []), ...on],
        all(s => { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Color', 'UV', 'UV2', 'Custom1XYZW', 'Custom2XYZW', 'Tangent']; s.renderer.material.queueOffset = 1000; }, edit), steps, back);
    const M: Edit = all(ball), clear: Values = { _BaseMap: '', _Cull: 2, _ZWrite: 1 };
    N('base', { _BaseColor: [0.9, 0.7, 0.4, 0.9] }, []);
    N('tint', { _TintMap: RAMP, _TintBlendRate: 0.7 }, ['_TINT_AREA_ALL', '_TINT_MAP_ENABLED']);
    N('dissolve', { _AlphaTransitionMap: NUMBERS, _AlphaTransitionProgress: 0.45, _DissolveSharpness: 0.8 }, ['_DISSOLVE_TRANSITION_ENABLED']);
    N('emission', { _EmissionMap: RAMP, _EmissionColor: [1.5, 0.4, 0.1, 1], _EmissionIntensity: 0.8 }, ['_EMISSION_AREA_MAP', '_EMISSION_COLOR_COLOR']);
    N('ball', { ...clear, _TintColor: [0.2, 0.8, 1.6, 1], _TintRimProgress: 0.4 }, ['_TINT_AREA_RIM', '_TINT_COLOR_ENABLED'], M);
    N('deform', { ...clear, _VertexDeformationMap: NUMBERS, _VertexDeformationIntensity: 0.4 }, ['_VERTEX_DEFORMATION_ENABLED'], M);
    if (lit) {
      N('normal', { ...clear, _NormalMap: { map: BUMPS, linear: true, st: [1, 1, 0, 0] }, _Metallic: 0.3, _Smoothness: 0.7 }, ['_NORMAL_MAP_ENABLED'], M);
      N('specular', { ...clear, _SpecularColor: [0.6, 0.4, 0.2, 1], _Smoothness: 0.6 }, ['_SPECULAR_SETUP'], M);
      N('matte', { ...clear, _Metallic: 0.9, _Smoothness: 0.2 }, [], M);
      N('reflect', { ...clear, _Metallic: 0.9, _Smoothness: 0.8 }, ['_ENVIRONMENT_REFLECTIONS_ENABLED'], M);
      continue;
    }
    N('rotate', { _BaseMapRotation: 0.1, _BaseMapRotationCoord: 1, _BaseMapOffsetXCoord: 11 }, []);
    N('tritone', { _BaseMap: RAMP, _BaseMapToneMode: 1 }, ['_BASE_MAP_TONE_MODE_TRITONE']);
    N('pentone', { _BaseMap: RAMP, _BaseMapToneMode: 2 }, ['_BASE_MAP_TONE_MODE_PENTONE']);
    N('gray', {}, ['_GREYSCALE_ENABLED']);
    N('gradient', { _GradientMap: RAMP }, ['_GRADIENT_MAP_ENABLED']);
    N('flow', { _FlowMap: BUMPS, _FlowIntensity: 0.3, _FlowMapTarget: 1 }, ['_FLOW_MAP_TARGET_BASE']);
    N('parallax', { _ParallaxMap: NUMBERS, _ParallaxStrength: 0.8 }, ['_PARALLAX_MAP_TARGET_BASE'], s => { axes(s); });
    N('fade', { _AlphaTransitionMap: NUMBERS, _AlphaTransitionProgressCoord: 21 }, ['_FADE_TRANSITION_ENABLED']);
    N('two', { _AlphaTransitionMap: NUMBERS, _AlphaTransitionMapSecondTexture: RAMP, _AlphaTransitionProgress: 0.4, _AlphaTransitionProgressSecondTexture: 0.3 }, ['_DISSOLVE_TRANSITION_ENABLED', '_ALPHA_TRANSITION_BLEND_SECOND_TEX_MULTIPLY', '_ALPHA_TRANSITION_MAP_SECOND_TEXTURE_MODE_2D']);
    N('vertex-alpha', { _AlphaTransitionMap: NUMBERS }, ['_DISSOLVE_TRANSITION_ENABLED', '_VERTEX_ALPHA_AS_TRANSITION_PROGRESS'], s => { s.main.startColor = solid(rgba(1, 0.8, 0.6, 0.6)); });
    N('emission-ramp', { _EmissionMap: NUMBERS, _EmissionColorRamp: RAMP, _EmissionIntensityCoord: 2 }, ['_EMISSION_AREA_ALPHA', '_EMISSION_COLOR_MAP']);
    N('rim', { ...clear, _RimTransparencyProgress: 0.4 }, ['_TRANSPARENCY_BY_RIM'], M);
    N('luminance', { _BaseMap: RAMP, _LuminanceTransparencyProgress: 0.4 }, ['_TRANSPARENCY_BY_LUMINANCE']);
    N('soft', { _SoftParticlesIntensity: 1.2 }, ['_SOFT_PARTICLES_ENABLED'], near, [1], true);
    N('depth-fade', { _DepthFadeNear: 3, _DepthFadeFar: 7, _DepthFadeWidth: 3 }, ['_DEPTH_FADE_ENABLED']);
    N('modulate', { _BlendSrc: 2, _BlendDst: 0 }, ['_ALPHAMODULATE_ENABLED'], s => { s.transform.position.z = -1.5; }, [1], true);
  }
  const INNO: [string, string, Values][] = [
    ['multi', 'Multi_Dynamic_Particle', { _AlphaTex: LETTER, _MaskTex: RAMP, _DisTex: NUMBERS, _DistTex: BUMPS, _RampBlend: [1, 0.5, 0.2, 0], _RampColor: [0.2, 0.5, 1.5, 1], _DistAlpha: 1, _AlphaTrans: [1, 1, 0.2, 0.1] }],
    ['multi-glow', 'Multi_Dynamic_Particle', { _AlphaTex: RAMP, _DisTex: NUMBERS, _GlowRed: 1, _ColorTint: [0.2, 0.1, 0.4, 1], _ColorAdd: 0.7, _AlphaRotate: 1, _AlphaSwirl: 0.4 }],
    ['fluid', 'Fluid_Particle', { _AlphaR: NUMBERS, _AlphaG: LETTER, _Mask: RAMP, _Fusion: 0.8, _Edge: 0.4, _ShadeEdge: 0.6, _LightEnable: 1, _LightHardness: 2 }],
    ['fluid-custom', 'Fluid_Particle', { _AlphaR: NUMBERS, _AlphaG: RAMP, _useCustom: 1, _multiAlpha: 1, _shrinkM: 0.5, _Fusion: 0.5 }],
    ['swipe', 'TrueColor_SwipeDistortion_Particle', { _Alpha: LETTER, _Mask: RAMP, _DistortionTex: NUMBERS, _useRed: 1, _useGreen: 0.5, _disHardness: 3 }],
  ];
  for (const [id, file, v] of INNO) { const name = pick('inno', file); if (name) closer(`inno-${id}`, `InnoGames：${id}`, name, v, [], seven, [1], false); }

  // By others, from Amplify Shader Editor.
  const lty = local.get('LTY'), sinc = local.get('SinC');
  const four = custom(1, curve(linearKeys(0, 1)), constant(0.5), curve(linearKeys(0, 0.5)), constant(0.2));
  const NOISY = { map: NOISE, linear: true };
  if (lty) {
    const L = (id: string, title: string, v: Values, edit: Edit = () => {}, steps = [1, 40], extra: Partial<BenchCase> = {}, back = false) => add(`shader-lty-${id}`, G, `ASE LTY：${title}`, [...(back ? [wall()] : []), draw(lty, { _Main_Tex: LETTER, _Dst: 10, _Main_Tex_A_R: 1, ...v }, all(s => { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Color', 'UV', 'UV2', 'Custom1XYZW']; }, four, edit))], steps, extra);
    const dis: Values = { _Dissolve_Switch: 1, _Dissolve_Tex: NOISY };
    L('main', '主貼圖', {});
    L('add', '相加、HDR 顏色、旋轉', { _Dst: 1, _Main_Tex_Color: [2, 0.8, 0.3, 1], _Main_Tex_Rotator: 30 });
    L('scroll', '捲動與 Clamp', { _Main_Tex_U_speed: 0.4, _Main_Tex_V_speed: -0.2, _Mask_Tex: RAMP, _Mask_Tex_A_R: 1, _Mask_Tex_ClampSwitch: 1, _Mask_Tex_Rotator: 90 });
    L('custom-uv', '主貼圖位移來自 Custom1.zw', { _Main_Tex_Custom_ZW: 1 });
    L('dissolve', '溶解來自 Custom1.x', { ...dis, _Dissolve_Tex_Custom_X: 1, _Dissolve_Tex_smooth: 0.7 }, undefined, [20, 70]);
    L('dissolve-hard', '硬邊溶解', { ...dis, _Dissolve_Tex_power: 0.5, _Dissolve_Tex_smooth: 0.51 });
    L('remap', '顏色貼圖與去飽和', { _Remap_Tex: RAMP, _Remap_Tex_Desaturate: 0.4, _Remap_Tex_V_speed: 0.3, _Remap_Tex_Followl_Main_Tex: 1, _Main_Tex_U_speed: 0.2 });
    L('distort', '扭曲', { _Distortion_Switch: 1, _Distortion_Tex: NOISY, _Distortion_Tex_Power: 0.15, _Distortion_Tex_U_speed: 0.2, ...dis, _Dissolve_Tex_power: 0.3, _Dissolve_Tex_smooth: 0.8 });
    L('fresnel', '球體 Fresnel', { _Main_Tex: '', _Main_Tex_A_R: 0, _Fresnel_Switch: 1, _Fresnel_Color: [0.4, 1.5, 3, 1], _Fresnel_power: 2 }, ball);
    L('bokeh', '球體 Bokeh', { _Main_Tex: '', _Main_Tex_A_R: 0, _Fresnel_Switch: 1, _Fresnel_Bokeh: 1, _Fresnel_power: 3, _CullMode: 2 }, ball);
    L('wpo', '頂點位移', { _WPO_Switch: 1, _WPO_Tex: NOISY, _WPO_tex_power: 0.5, _WPO_Tex_U_speed: 0.3, _CullMode: 2, _Zwrite: 1 }, ball);
    L('wpo-custom', '頂點位移來自 Custom1.y', { _WPO_Switch: 1, _WPO_Tex: NOISY, _WPO_CustomSwitch_Y: 1, _WPO_Tex_Direction: [1, 0.5, 0, 0], _CullMode: 2 }, ball);
    L('soft', 'Soft Particle', { _SoftParticle: 0.8 }, s => { s.main.startSize = constant(3.2); }, [1], {}, true);
    L('sheet', '配序列圖', { _Main_Tex: RAMP, _Main_Tex_A_R: 1 }, sheet, [30], { camera: oblique });
  }
  if (sinc) {
    const N = (id: string, title: string, v: Values, edit: Edit = () => {}, steps = [1, 40], back = false) => add(`shader-sinc-${id}`, G, `ASE SinC：${title}`, [...(back ? [wall()] : []), draw(sinc, { _MainTex: LETTER, _SoftDissolveSwitch: 0, ...v }, all(s => { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Color', 'UV', 'Custom1XYZW']; }, four, edit))], steps);
    const dis: Values = { _SoftDissolveSwitch: 1, _SoftDissolveTex: NOISY, _SoftDissolveSoft: 0.2, _LineColor: [3, 1, 0.2, 1] };
    N('main', '主貼圖', { _Color: [1.5, 0.6, 0.3, 0.8], _Indensity: 1.3 });
    N('masks', '兩張遮罩與漸層', { _AlphaTex: RAMP, _AlphaU: 0.3, _AlphaTex2: { map: LETTER, st: [2, 2, 0, 0] }, _GradientTex: RAMP, _GradientTexV: 0.2 });
    N('dissolve', '軟溶解與描邊', { ...dis, _SoftDissolveIndensity: 0.5 });
    N('dissolve-custom', '溶解來自 Custom1.x', { ...dis, _CustomDataUV2XInfluenceSoftDissolve: 1, _LineWidth: 0.2 }, undefined, [20, 70]);
    N('dissolve-color', '溶解受頂點色影響', { ...dis, _VertexColorInfluenceSoftDissolve: 1, _DissolveTexPlusValue: 0.1 }, s => { s.main.startColor = solid(rgba(1, 1, 1, 0.6)); });
    N('distort', '扭曲影響全部', { ...dis, _SoftDissolveIndensity: 0.4, _DistortionTex: NOISY, _DistortionIndensity: 0.2, _DistortionU: 0.2, _DistortionInfluenceGradient: 1, _DistortionInfluenceSoft: 1, _GradientTex: RAMP });
    N('uv2', '貼圖改用第二組 UV', { _AlphaTex: RAMP, _AlphaTexUV2: 1, _Distortion2UV: 1, _DistortionTex: NOISY, _DistortionIndensity: 0.2 });
    N('offset', '頂點偏移', { _MainTex: '', _VertexOffsetTex: NOISY, _VertexOffsetIndensity: 0.4, _VertexOffsetTexU: 0.2 }, ball);
    N('depth', '深度消隱', { _DepthFade: 1, _DepthFadeIndensity: 0.7 }, s => { s.main.startSize = constant(3.2); }, [1], true);
  }
  /** For the cases about something else that want such a shader. */
  return {
    streams: (which: number, scale: number[], list: VertexStream[]): Edit => all(s => { look(s.renderer.material, streams, { _Which: which, _Scale: scale }); }, send(...list)),
    sheet: (which: number, marked: boolean, st = [1, 1, 0, 0]) => (s: ParticleSystemConfig) => { look(s.renderer.material, marked ? sheetShader : UNMARKED, { _MainTex: { map: LETTER, st }, _BaseMap: LETTER, _Marked: LETTER, _Map: LETTER, _Which: which }); },
    passes: (s: ParticleSystemConfig) => { look(s.renderer.material, passes, { _Map: LETTER }); },
  };
}
