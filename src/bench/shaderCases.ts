import { between, constant, curve, defaultBurst, emptyNode, gradient, key, linearKeys, over, rgba, solid } from '../core/defaults';
import type { MaterialConfig, MaterialProperty, MinMaxCurve, ParticleSystemConfig, ShaderFile, Vec3, VertexStream } from '../core/types';
import { VERTEX_STREAMS } from '../core/types';
import { withLook, type TextureLook } from '../core/textureRef';
import { loaded } from '../shader/registry';
import type { BenchCase } from './cases';
import classic from './shaders/Classic.shader?raw';
import builtins from './shaders/Builtins.shader?raw';
import clock from './shaders/Clock.shader?raw';
import expanded from './shaders/Expanded.shader?raw';
import packed from './shaders/Packed.shader?raw';
import edges from './shaders/Edges.shader?raw';
import globalShader from './shaders/Globals.shader?raw';
import aroundShader from './shaders/Around.shader?raw';
import sceneDepth from './shaders/SceneDepth.shader?raw';
import coords from './shaders/Coords.shader?raw';
import cubeShader from './shaders/Cube.shader?raw';
import dissolve from './shaders/Dissolve.shader?raw';
import face from './shaders/Face.shader?raw';
import facePasses from './shaders/FacePasses.shader?raw';
import language from './shaders/Language.shader?raw';
import graph from './shaders/Graph.shader?raw';
import instanced from './shaders/Instanced.shader?raw';
import rim from './shaders/Rim.shader?raw';
import passes from './shaders/Passes.shader?raw';
import sheetShader from './shaders/Sheet.shader?raw';
import blockShader from './shaders/Block.shader?raw';
import rampShader from './shaders/Ramp.shader?raw';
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
/** The same with what models of all kinds bring along, or lack. */
const ODD = (() => {
  const lines = atob(BALL.slice(BALL.indexOf(',') + 1)).split('\n'), n = lines.filter(l => l.startsWith('vn ')).map(l => l.split(' ').slice(1).map(Number)), rest = lines.filter(l => !l.startsWith('vn '));
  const mesh = (name: string, normals: string[], more: string[], list = rest) => `data:model/obj;name=${name};base64,${btoa(['# UnityParticleWeb: one vertex per line', ...list.filter(l => l[0] === 'v'), ...normals, ...more, ...list.filter(l => l[0] === 'f')].join('\n'))}`;
  const vn = (scale: (y: number) => number) => n.map(([x, y, z]) => 'vn ' + [x, y, z].map(k => (k * scale(y)).toFixed(5)).join(' ')), numbers = (tag: string, f: (x: number, y: number, z: number) => number[]) => n.map(([x, y, z]) => `#${tag} ${f(-x, y, z).map(k => k.toFixed(5)).join(' ')}`), plain = ['#no tangents'];
  return {
    bare: mesh('Bare', [], plain, rest.map(l => l.replace(/(\d+)\/\d+\/\d+/g, '$1/$1'))), long: mesh('Long', vn(y => 1.5 + y), plain), none: mesh('None', vn(() => 1), plain),
    own: mesh('Own', vn(() => 1), numbers('t', (x, y, z) => [y * 0.8, -x * 0.8, 0.3 * z, x > 0 ? 1 : -1])), painted: mesh('Painted', vn(() => 1), [...numbers('t', (x, y, z) => [y * 0.8, -x * 0.8, 0.3 * z, x > 0 ? 1 : -1]), ...numbers('uv2', (x, y) => [x / 2 + 0.5, y / 2 + 0.5]), ...numbers('uv3', (x, _, z) => [z / 2 + 0.5, x * x]), ...numbers('uv4', (_, y, z) => [y * y, z * z])], rest.map(l => { const [k, x, y, z] = l.split(' '); return k === 'v' ? `${l} ${(+x + 0.5).toFixed(4)} ${(+y + 0.5).toFixed(4)} ${(+z + 0.5).toFixed(4)} 0.8` : l; })),
    sets: mesh('Sets', vn(() => 1), [...plain, ...numbers('uv2', (x, y) => [x / 2 + 0.5, y / 2 + 0.5]), ...numbers('uv3', (x, _, z) => [z / 2 + 0.5, x * x]), ...numbers('uv4', (_, y, z) => [y * y, z * z])]),
  };
})();
/** Two triangles apart from each other, one the other way round. */
const SIDES = `data:model/obj;name=Sides;base64,${btoa('v -0.5 -0.4 0\nv -0.05 -0.4 0\nv -0.3 0.4 0\nv 0.05 -0.4 0\nv 0.5 -0.4 0\nv 0.3 0.4 0\nvn 0 0 -1\nvt 0 0\nf 1/1/1 2/1/1 3/1/1\nf 4/1/1 6/1/1 5/1/1')}`;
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
/** One that asks for another picture where none is given. */
const PLAINS = ['white', 'black', 'gray', 'bump', 'red'], cubeFor = (plain: string) => cubeShader.replace('Cube) = ""', `Cube) = "${plain}"`).replace('Bench/Cube', `Bench/Cube-${plain}`);
const BUILTINS_3 = builtins.replace('Bench/Builtins', 'Bench/Builtins-3').replace('#pragma vertex', '#pragma target 3.0\n            #pragma vertex');
const EXPANDED_3 = expanded.replace('Bench/Expanded', 'Bench/Expanded-3').replace('#pragma vertex', '#pragma target 3.0\n            #pragma vertex');
/** As node editors write them: ready for instances, but not in the way that particles are drawn. */
const STREAMS_MANY = streams.replace('Bench/Streams', 'Bench/Streams-Many').replace('#pragma vertex', '#pragma multi_compile_instancing\n            #pragma instancing_options renderinglayer\n            #pragma vertex')
  .replace('struct Attributes { ', 'struct Attributes { UNITY_VERTEX_INPUT_INSTANCE_ID ').replace('Varyings o;', 'UNITY_SETUP_INSTANCE_ID(i); Varyings o;');
const STREAMS_PARITY = streams.replace('Bench/Streams', 'Bench/Streams-Parity').replace('i.uv0, i.uv1', 'float4(unity_WorldTransformParams.w * 0.3 + 0.5, GetOddNegativeScale() * 0.3 + 0.5, 0, 1), i.uv1');
/** Switched off in the code instead of by a keyword. */
const SHINE_DULL = shine.replace('Bench/Shine', 'Bench/Shine-Dull').replace('HLSLPROGRAM', 'HLSLPROGRAM\n            #define _ENVIRONMENTREFLECTIONS_OFF');
const GRAPH_LIT = graph.replace('Bench/Graph', 'Bench/Graph-Lit').replace('GRAPH_KIND 0', 'GRAPH_KIND 1');
const PACKED_ADD = packed.replace('Bench/Packed', 'Bench/Packed-Add').replace('multi_compile_fwdbasealpha noshadow', 'multi_compile_fwdadd');
export const benchShaders = (): ShaderFile[] => [...[...PLAINS.map(cubeFor), streams, STREAMS_MANY, STREAMS_PARITY, rim, dissolve, cubeShader, face, facePasses, shield, language, instanced, passes, coords, classic, builtins, BUILTINS_3, expanded, EXPANDED_3, clock, packed, PACKED_ADD, sceneDepth, SHINE_DULL, aroundShader, globalShader, edges, graph, GRAPH_LIT, shine, sheetShader, UNMARKED, rampShader, blockShader, ...local.values()].map(source => ({ name: nameOf(source), source })), ...samples, ...includes];

const values = (v: Values): MaterialProperty[] => Object.entries(v).map(([name, x]) => (typeof x === 'number' ? { name, value: [x], texture: '', linear: false } : Array.isArray(x) ? { name, value: x, texture: '', linear: false }
  : typeof x === 'string' ? { name, value: [1, 1, 0, 0], texture: x, linear: false } : { name, value: x.st ?? [1, 1, 0, 0], texture: x.map, linear: !!x.linear }));

export function shaderCases(add: Add, one: (edit: Edit) => ParticleSystemConfig, wall: () => ParticleSystemConfig, maps: { LETTER: string; BUSY: string; FINE: string; RAMP: string; BUMPS: string; NOISE: string; SIX: string }, oblique: BenchCase['camera'], roll: BenchCase['camera']) {
  const G = '自訂 Shader', { LETTER, BUSY, RAMP, BUMPS, NOISE, SIX, FINE } = maps;
  const look = (m: MaterialConfig, source: string, v: Values) => { m.shader = nameOf(source); m.properties = values(v); };
  const draw = (source: string, v: Values, edit: Edit = () => {}) => one(s => { look(s.renderer.material, source, v); edit(s); });
  const send = (...list: VertexStream[]): Edit => s => { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Color', 'UV', ...list]; };
  const all = (...e: Edit[]): Edit => s => { for (const f of e) f(s); };
  const custom = (which: 1 | 2, ...v: MinMaxCurve[]): Edit => s => { s.customData.enabled = true; const c = s.customData[which === 1 ? 'custom1' : 'custom2']; c.customMode = 'Vector'; c.components = v.length; v.forEach((x, i) => { c[(['x', 'y', 'z', 'w'] as const)[i]] = x; }); };

  // How a texture is read: beyond its edges, enlarged and made smaller.
  const LOOKS: [string, string, Partial<TextureLook>][] = [['repeat', 'Repeat', {}], ['clamp', 'Clamp', { wrapU: 'Clamp', wrapV: 'Clamp' }], ['mirror', 'Mirror', { wrapU: 'Mirror', wrapV: 'Mirror' }], ['once', 'Mirror Once', { wrapU: 'MirrorOnce', wrapV: 'MirrorOnce' }],
    ['mixed', 'U Clamp、V Mirror', { wrapU: 'Clamp', wrapV: 'Mirror' }], ['point', 'Point', { filter: 'Point' }], ['point-clamp', 'Point、Clamp', { filter: 'Point', wrapU: 'Clamp', wrapV: 'Clamp' }], ['trilinear', 'Trilinear', { filter: 'Trilinear' }], ['no-mips', '沒有 Mipmap', { mips: false }]];
  for (const [id, title, how] of LOOKS) {
    add(`shader-look-${id}`, G, `貼圖 ${title}，超出邊緣`, [draw(sheetShader, { _MainTex: { map: withLook(LETTER, how), st: [3, 3, -1, -1] } })], [1]);
    add(`shader-look-${id}-small`, G, `貼圖 ${title}，縮小`, [draw(sheetShader, { _MainTex: { map: withLook(LETTER, how), st: [11, 11, -5, -5] } })], [1]);
    add(`shader-look-${id}-urp`, G, `貼圖 ${title}，URP Unlit`, [one(s => { s.renderer.material.baseMap = withLook(LETTER, how); })], [1]);
  }
  // Apply Active Color Space, switched off: whatever a colour goes through on its way to the shader.
  const raw: Edit = s => { s.renderer.applyActiveColorSpace = false; }, hued: Edit = s => { Object.assign(s.main.startColor, { mode: 'Color', colorMax: { r: 0.5, g: 0.2, b: 0.8, a: 0.7 } }); };
  const fades: Edit = s => { Object.assign(s.colorOverLifetime, { enabled: true, color: over(gradient([[0, 1, 0.4, 0.7], [1, 0.3, 1, 0.5]], [[0, 1], [1, 0.5]])) }); };
  const cube: Edit = s => { s.renderer.renderMode = 'Mesh'; s.renderer.mesh = 'builtin:Cube'; };
  for (const [id, title, make] of [
    ['urp', 'URP Unlit', (e: Edit) => one(e)], ['shader', '自訂 shader', (e: Edit) => draw(streams, { _Which: 2 }, e)],
    ['mesh-off', 'Mesh，GPU Instancing 關閉', (e: Edit) => one(all(cube, s => { s.renderer.enableGPUInstancing = false; }, e))], ['mesh', 'Mesh', (e: Edit) => one(all(cube, e))],
    ['lit', 'URP Lit', (e: Edit) => one(all(s => { s.renderer.material.shader = 'Universal Render Pipeline/Particles/Lit'; }, e))],
  ] as [string, string, (e: Edit) => ParticleSystemConfig][]) for (const on of [false, true]) add(`shader-space-${id}${on ? '-on' : ''}`, G, `Apply Active Color Space ${on ? '開' : '關'}，${title}`, [make(all(hued, fades, on ? () => {} : raw))], [1, 30]);
  for (const on of [false, true]) add(`shader-space-trail${on ? '-on' : ''}`, G, `Apply Active Color Space ${on ? '開' : '關'}，拖尾`, [one(all(hued, fades, on ? () => {} : raw, s => { s.main.startSpeed = constant(2); s.trails.enabled = true; s.trails.lifetime = constant(0.5); }))], [30]);
  add('shader-block', G, 'CBUFFER 裡宣告的 struct', [draw(blockShader, { _Wave: 4 })], [1]);
  for (const fixed of [0, 1]) add(`shader-ramp${fixed ? '-fixed' : ''}`, G, `shader 裡的 Gradient${fixed ? '，Fixed' : ''}`, [draw(rampShader, { _Fixed: fixed })], [1]);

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
  for (const [id, flip] of [['x', xyz(1, 0, 0)], ['y', xyz(0, 1, 0)], ['xy', xyz(1, 1, 0)]] as const) for (const last of [0, 1]) add(`shader-stream-tangent-flip-${id}${last ? '-w' : ''}`, G, `頂點資料 tangent，Flip ${id}${last ? '，第 4 個數' : ''}`, [draw(streams, { _Which: 1, _Scale: [0.5, 0.5, 0.5, 0.5], _Bias: [0.5, 0.5, 0.5, 0.5], _Last: last }, all(busy, send('Tangent'), s => { s.renderer.flip = flip; }))], [20], { camera: oblique });
  const sheet: Edit = s => { Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 4, numTilesY: 2, frameOverTime: curve(linearKeys(0, 1)) }); };
  for (const [id, list, scale] of [['uv2', ['UV2'], [1, 1, 1, 1]], ['blend', ['UV2', 'AnimBlend'], [1, 1, 1, 1]], ['frame', ['UV2', 'AnimFrame'], [0.125, 0.125, 0.125, 0.5]]] as const)
    add(`shader-sheet-${id}`, G, `序列圖的 ${list.join('、')}`, [draw(streams, { _Which: id === 'uv2' ? 3 : 4, _Scale: [...scale] }, all(send(...list), sheet))], [1, 30, 37, 71]);
  add('shader-trail', G, '拖尾的頂點資料', [one(s => { s.main.startSpeed = constant(2); s.main.startSize = constant(0.6); s.transform.rotation = xyz(-30, 60, 0); s.main.gravityModifier = constant(0.2); s.trails.enabled = true; s.trails.colorOverTrail = over(gradient([[0, 1, 0.2, 0.1], [1, 0.1, 0.4, 1]], [[0, 1], [1, 0.3]])); look(s.renderer.trailMaterial, streams, { _Which: 3 }); })], [40]);
  add('shader-trail-color', G, '拖尾的頂點顏色', [one(s => { s.main.startSpeed = constant(2); s.main.startSize = constant(0.6); s.transform.rotation = xyz(-30, 60, 0); s.trails.enabled = true; s.trails.colorOverTrail = over(gradient([[0, 1, 0.2, 0.1], [1, 0.1, 0.4, 1]], [[0, 1], [1, 0.3]])); look(s.renderer.trailMaterial, streams, { _Which: 2 }); })], [40]);

  // The rest of the streams. What is shown is TEXCOORD1, after UV and UV2.
  const S = '更多 Vertex Streams', half = [0.5, 0.5, 0.5, 0.5], none = [0, 0, 0, 0], whole = [1, 1, 1, 1];
  const both = (id: string, title: string, list: VertexStream[], scale: number[], bias: number[], edit: Edit, steps = [1, 2, 30], extra: Partial<BenchCase> = {}) => {
    for (const mode of ['Billboard', 'Mesh'] as const) for (const last of list.reduce((n, v) => n + VERTEX_STREAMS[v], 0) > 3 ? [0, 1] : [0]) add(`stream-${id}${mode === 'Mesh' ? '-mesh' : ''}${last ? '-w' : ''}`, S, `${title}，${mode}${last ? '，第 4 個數' : ''}`,
      [draw(streams, { _Which: 4, _Scale: scale, _Bias: bias, _Last: last }, all(send('UV2', ...list), edit, s => { s.renderer.renderMode = mode; }))], steps, extra);
  };
  const turning: Edit = s => { Object.assign(s.rotationOverLifetime, { enabled: true, separateAxes: true, x: constant(30), y: constant(60), z: curve(linearKeys(0, 1), 180) }); };
  both('spin', '旋轉速度', ['RotationSpeed'], [0.3, 1, 1, 1], none, s => { Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(90) }); });
  both('spin-3d', '三軸的旋轉速度', ['RotationSpeed3D'], [0.5, 0.5, 0.3, 0.5], none, turning, [1, 2, 30, 90]);
  both('spin-flip', '旋轉速度，Flip Rotation 1', ['RotationSpeed'], [0.3, 1, 1, 1], half, all(turning, s => { s.main.flipRotation = 1; }), [60]);
  both('spin-speed', '旋轉速度，Rotation by Speed', ['RotationSpeed'], [0.3, 1, 1, 1], none, s => { s.main.startSpeed = constant(0.6); Object.assign(s.rotationBySpeed, { enabled: true, range: { min: 0, max: 2 }, z: curve(linearKeys(0, 1), 180) }); Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(45) }); }, [1, 30]);
  both('spin-noise', '旋轉速度，Noise 的 Rotation Amount', ['RotationSpeed'], [0.3, 1, 1, 1], half, s => { Object.assign(s.noise, { enabled: true, rotationAmount: constant(90), positionAmount: constant(0) }); }, [30], { random: true, colours: true });
  const noisy = (edit: Edit = () => {}): Edit => s => { Object.assign(s.noise, { enabled: true, strength: constant(0.5), frequency: 3, damping: false, positionAmount: constant(0) }); edit(s); };
  // Where in the noise a system lies is up to chance: only many particles compare.
  const crowd: Edit = s => { Object.assign(s.main, { startLifetime: constant(2), startSpeed: constant(0), startSize: constant(0.12) }); s.emission.bursts = [{ ...defaultBurst(), count: constant(300) }]; Object.assign(s.shape, { enabled: true, shapeType: 'Sphere', radius: 2 }); };
  for (const [id, title, edit] of [['', '', () => {}], ['-move', '，會移動', s => { s.noise.positionAmount = constant(1); }], ['-turned', '，物件轉向並縮放', s => { s.transform.rotation = xyz(20, 40, 0); s.transform.scale = xyz(1.4, 1, 0.8); }],
    ['-world', '，World 空間並轉向', s => { s.transform.rotation = xyz(20, 40, 0); s.main.simulationSpace = 'World'; }], ['-axes', '，每軸不同', s => { Object.assign(s.noise, { separateAxes: true, strengthY: constant(1), strengthZ: constant(0.2) }); }], ['-fast', '，Simulation Speed 3', s => { s.main.simulationSpeed = 3; }],
    ['-modifier', '，Speed Modifier 0.5', s => { Object.assign(s.velocityOverLifetime, { enabled: true, speedModifier: constant(0.5) }); s.noise.positionAmount = constant(1); }]] as [string, string, Edit][]) {
    both(`noise-sum${id}`, `Noise Sum${title}`, ['NoiseSumXYZ'], half, half, all(crowd, noisy(edit)), [1, 2, 30], { random: true, colours: true });
    both(`noise-impulse${id}`, `Noise Impulse${title}`, ['NoiseImpulseXYZ'], [0.3, 0.3, 0.3, 1], half, all(crowd, noisy(edit)), [1, 2, 30], { random: true, colours: true });
  }
  both('noise-off', 'Noise 關閉', ['NoiseSumX', 'NoiseImpulseXY'], half, half, () => {}, [30]);
  both('packed', '顏色壓成兩個數', ['ColorPackedAsTwoFloats'], [0.004, 0.004, 1, 1], none, s => { s.main.startColor = solid(rgba(0.8, 0.4, 0.2, 0.6)); }, [1]);
  both('packed-fine', '顏色壓成兩個數，小數部分', ['ColorPackedAsTwoFloats'], whole, [-154, -8, 0, 0], s => { s.main.startColor = solid(rgba(0.8, 0.4, 0.2, 0.6)); }, [1]);
  both('index', 'Mesh Index 與 Particle Index', ['MeshIndex', 'ParticleIndex'], [1, 0.25, 1, 1], none, () => {}, [1]);
  both('index-several', 'Mesh Index，3 個 Mesh', ['MeshIndex', 'ParticleIndex'], [0.3, 0.25, 1, 1], none, s => { s.renderer.moreMeshes = ['builtin:Sphere', 'builtin:Quad']; }, [1, 30]);
  for (const sort of ['None', 'Distance', 'OldestInFront', 'YoungestInFront'] as const) both(`index-${sort.toLowerCase()}`, `Particle Index，Sort Mode ${sort}`, ['MeshIndex', 'ParticleIndex'], [1, 0.25, 1, 1], none, s => {
    Object.assign(s.main, { startLifetime: constant(5), startSize: constant(1) }); Object.assign(s.emission, { rateOverTime: constant(12), bursts: [] });
    s.transform.rotation = xyz(0, 60, 0); Object.assign(s.main, { startSpeed: constant(3) }); s.renderer.sortMode = sort;
  }, [16]);
  both('axis', '旋轉軸', ['MeshAxisOfRotation'], half, half, s => { s.main.startRotation = constant(30); }, [1]);
  both('axis-3d', '旋轉軸，3D 旋轉', ['MeshAxisOfRotation'], half, half, busy, [1]);
  both('axis-cone', '旋轉軸，從 Cone 斜著發射', ['MeshAxisOfRotation'], half, half, s => { Object.assign(s.shape, { enabled: true, shapeType: 'SingleSidedEdge', radius: 0.001, rotation: xyz(20, 30, 40) }); s.transform.rotation = xyz(10, 20, 0); s.main.startRotation = constant(30); }, [1]);
  both('varying', '每一步都變的隨機數', ['VaryingRandomXYZW'], whole, none, s => { Object.assign(s.main, { startLifetime: constant(2), startSpeed: constant(0), startSize: constant(0.12) }); s.emission.bursts = [{ ...defaultBurst(), count: constant(300) }]; Object.assign(s.shape, { enabled: true, shapeType: 'Sphere', radius: 2 }); }, [1, 30], { random: true, colours: true });
  // Not here: particles that ask for NextTrailCenter, PreviousTrailCenter, PercentageAlongTrail or TrailWidth get whatever was in memory.
  // Trails.
  const tail = (which: number, scale: number[], bias: number[], last: number, list: VertexStream[], edit: Edit = () => {}): ParticleSystemConfig => one(s => {
    Object.assign(s.main, { startSpeed: constant(2), startSize: constant(0.6), startLifetime: constant(3), startRotation: constant(20), startColor: solid(rgba(0.8, 0.4, 0.2, 0.6)), gravityModifier: constant(0.2) });
    s.transform.rotation = xyz(-30, 60, 0); Object.assign(s.trails, { enabled: true, lifetime: constant(0.4), widthOverTrail: curve(linearKeys(1, 0.3)), minVertexDistance: 0.3 }); s.renderer.enabled = true;
    Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(90) });
    look(s.renderer.trailMaterial, streams, { _Which: which, _Scale: scale, _Bias: bias, _Last: last }); s.renderer.customTrailStreams = true; s.renderer.trailVertexStreams = ['Position', 'Normal', 'Color', 'UV', 'UV2', ...list]; edit(s);
  });
  const TRAILS: [string, VertexStream[], number[], number[]][] = [
    ['center', ['Center'], half, [0.3, 0, 0.3, 0]], ['next', ['NextTrailCenter'], half, [0.3, 0, 0.3, 0]], ['previous', ['PreviousTrailCenter'], half, [0.3, 0, 0.3, 0]], ['along', ['PercentageAlongTrail', 'TrailWidth', 'VertexID'], [1, 1, 0.1, 1], none],
    ['size', ['SizeXYZ', 'Rotation'], half, none], ['rotation', ['Rotation3D', 'RotationSpeed'], half, none], ['velocity', ['Velocity', 'Speed'], [0.25, 0.25, 0.25, 0.25], [0.5, 0.5, 0.5, 0]], ['life', ['AgePercent', 'InvStartLifetime', 'ParticleIndex'], whole, none],
    ['custom', ['Custom1XYZW'], whole, none], ['custom-2', ['Custom2XYZW'], whole, none], ['packed', ['ColorPackedAsTwoFloats'], [0.004, 0.004, 1, 1], none], ['axis', ['MeshAxisOfRotation', 'MeshIndex'], half, half], ['anim', ['AnimFrame', 'AnimBlend'], [0.125, 1, 1, 1], none],
  ];
  const data: Edit = all(custom(1, constant(0.7), curve(linearKeys(0, 1)), constant(0.2), constant(0.4)), custom(2, constant(0.1), constant(0.8)));
  for (const [id, list, scale, bias] of TRAILS) for (const last of list.reduce((n, v) => n + VERTEX_STREAMS[v], 0) > 3 ? [0, 1] : [0]) for (const [how, note, edit] of [['', '', () => {}], ['-local', '，Local 空間，轉向並縮放', s => { s.transform.scale = xyz(1.3, 0.9, 1.1); }], ['-dead', '，粒子已死', s => { s.main.startLifetime = constant(0.5); s.trails.dieWithParticles = false; s.trails.lifetime = constant(1); }]] as [string, string, Edit][])
    add(`stream-trail-${id}${how}${last ? '-w' : ''}`, S, `拖尾的 ${list.join('、')}${note}${last ? '，第 4 個數' : ''}`, [tail(4, scale, bias, last, list, all(data, id === 'anim' ? sheet : () => {}, how === '-local' ? () => {} : s => { s.main.simulationSpace = 'World'; }, edit))], [40]);
  for (const [id, which] of [['normal', 0], ['tangent', 1]] as const) for (const last of [0, 1]) add(`stream-trail-${id}${last ? '-w' : ''}`, S, `拖尾的 ${id}${last ? '，第 4 個數' : ''}`, [tail(which, half, half, last, ['Tangent'])], [40], { camera: oblique });
  add('stream-trail-velocity-turned', S, '拖尾的 Velocity，World 空間，轉向並縮放', [tail(4, [0.25, 0.25, 0.25, 0.25], [0.5, 0.5, 0.5, 0], 0, ['Velocity'], s => { s.main.simulationSpace = 'World'; s.transform.scale = xyz(1.3, 0.9, 1.1); s.transform.rotation = xyz(-30, 60, 40); })], [40]);
  add('stream-trail-index-of-mesh', S, '拖尾的 Mesh Index，粒子有 3 個 Mesh', [tail(4, [0.3, 1, 1, 1], none, 0, ['MeshIndex'], s => { Object.assign(s.renderer, { renderMode: 'Mesh', moreMeshes: ['builtin:Sphere', 'builtin:Quad'] }); s.main.startSize = constant(0.4); })], [40]);
  add('stream-trail-axis-of-mesh', S, '拖尾的旋轉軸，粒子是 Mesh', [tail(4, half, half, 0, ['MeshAxisOfRotation'], s => { s.renderer.renderMode = 'Mesh'; s.main.startSize = constant(0.4); Object.assign(s.shape, { enabled: true, shapeType: 'SingleSidedEdge', radius: 0.001, rotation: xyz(20, 30, 40) }); })], [40]);
  // From the first step on, as Unity takes no account of the noise before it has drawn the particles.
  for (const own of [true, false]) for (const [id, stream, scale] of [['sum', 'NoiseSumXYZ', half], ['impulse', 'NoiseImpulseXYZ', [0.3, 0.3, 0.3, 1]]] as [string, VertexStream, number[]][]) add(`stream-trail-noise-${id}${own ? '-both' : ''}`, S, `拖尾的 ${stream}${own ? '，粒子也有要求' : ''}`, [tail(4, scale, half, 0, [stream], all(crowd, noisy(), s => {
    s.main.simulationSpace = 'World'; s.main.startSize = constant(0.02); s.main.startSpeed = constant(8); s.main.gravityModifier = constant(0); Object.assign(s.trails, { sizeAffectsWidth: false, widthOverTrail: constant(0.12), minVertexDistance: 0.1 });
    look(s.renderer.material, streams, { _Which: 4, _Scale: scale, _Bias: half }); if (own) { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Color', 'UV', 'UV2', stream]; }
  }))], [1, 2, 12], { random: true, colours: true });
  // The dead that wait for their trails stay in the list.
  for (const [id, title, edit] of [['', '', () => {}], ['-many', '，不同壽命', s => { s.main.startLifetime = curve(linearKeys(0.3, 1)); Object.assign(s.emission, { rateOverTime: constant(12), bursts: [] }); }], ['-full', '，佔滿 Max Particles', s => { s.main.maxParticles = 5; Object.assign(s.emission, { rateOverTime: constant(20), bursts: [] }); }],
    ['-spin', '，會旋轉、縮小', s => { Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(90) }); Object.assign(s.sizeOverLifetime, { enabled: true, size: curve(linearKeys(1, 0.5)) }); }], ['-fall', '，World 空間、有重力', s => { s.main.simulationSpace = 'World'; s.main.gravityModifier = constant(1); s.transform.rotation = xyz(0, 50, 0); }]] as [string, string, Edit][])
    add(`trail-outlives${id}`, S, `粒子死後拖尾還在${title}`, [one(s => { Object.assign(s.main, { startSpeed: constant(2), startSize: constant(0.4), startLifetime: constant(0.5) }); s.transform.rotation = xyz(-30, 60, 0); Object.assign(s.trails, { enabled: true, dieWithParticles: false, lifetime: constant(1), minVertexDistance: 0.21 }); edit(s); })], [28, 30, 31, 45, 59, 60, 61, 62, 90]);
  add('stream-trail-uv2', S, '拖尾的 UV2', [tail(3, whole, none, 1, [])], [40]);
  add('stream-trail-ribbon', S, 'Ribbon 的拖尾：粒子各自的資料', [tail(4, [0.3, 0.3, 0.5, 1], none, 0, ['AgePercent', 'ParticleIndex', 'PercentageAlongTrail'], s => { s.trails.mode = 'Ribbon'; s.main.simulationSpace = 'World'; Object.assign(s.emission, { rateOverTime: constant(8), bursts: [] }); })], [40]);
  add('stream-trail-off', S, '拖尾要求了串流但沒有開啟', [tail(4, whole, none, 0, ['SizeXYZ'], s => { s.renderer.customTrailStreams = false; })], [40]);

  // Custom Data.
  const show = (which: number, edit: Edit, scale = [1, 1, 1, 1]) => draw(streams, { _Which: which, _Scale: scale }, all(send('UV2', 'Custom1XYZW', 'Custom2XYZW'), edit));
  const ramp = custom(1, constant(0.7), curve(linearKeys(0, 1)), curve([key(0, 0), key(0.3, 1), key(1, 0.2)], 0.8), constant(0.4));
  add('shader-custom-vector', G, 'Custom Data，Vector 四個分量', [show(4, ramp)], [1, 30, 70]);
  add('shader-custom-vector-w', G, 'Custom Data，Vector 的 w', [draw(streams, { _Which: 4, _Last: 1 }, all(send('UV2', 'Custom1XYZW'), ramp))], [30]);
  add('shader-custom-two', G, 'Custom Data，只有 2 個分量', [show(4, custom(1, constant(0.3), constant(0.9)))], [1]);
  add('shader-custom-speed', G, 'Custom Data，Simulation Speed 3', [show(4, all(custom(1, curve(linearKeys(0, 1)), constant(0), curve(linearKeys(1, 0))), s => { s.main.simulationSpeed = 3; }))], [10, 30]);
  const tint: Edit = s => { s.customData.enabled = true; s.customData.custom2 = { ...s.customData.custom2, customMode: 'Color', color: over(gradient([[0, 1, 0.5, 0.1], [1, 0.1, 0.3, 0.9]], [[0, 1], [1, 0.2]])) }; };
  add('shader-custom-color', G, 'Custom Data，Color 漸層', [show(5, tint)], [1, 60]);
  add('shader-custom-color-raw', G, 'Custom Data，Color 漸層，Apply Active Color Space 關', [show(5, all(tint, raw))], [1, 60]);
  // Imported models have no Read/Write unless one ticks it; the recorder gets the numbers all the same (measured).
  for (const sealed of [false, true]) add(`shader-custom-mesh${sealed ? '-sealed' : ''}`, G, `Custom Data 用在 Mesh${sealed ? '，模型沒有 Read/Write' : ''}`, [show(4, all(ramp, s => { s.renderer.renderMode = 'Mesh'; s.renderer.mesh = BALL; }))], [1, 30, 70]);
  for (const [id, title] of [['bare', '沒有法線與切線'], ['long', '法線長度不是 1'], ['none', '沒有切線'], ['own', '自帶切線'], ['sets', '四組 UV']] as const) {
    const m: Edit = s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ODD[id] }); }, half = [0.4, 0.4, 0.4, 0.4], mid = [0.5, 0.5, 0.5, 0.5];
    const S = (name: string, which: number, last: number, more: Edit, scale = half, bias = mid) => add(`shader-model-${id}-${name}`, G, `模型${title}：${name}`, [draw(streams, { _Which: which, _Scale: scale, _Bias: bias, _Last: last, _Cull: 2 }, all(busy, m, more))], [1]);
    if (id === 'sets') { for (const last of [0, 1]) { S(`uv12-${last}`, 3, last, send('UV2', 'UV3', 'UV4'), [1, 1, 1, 1], [0, 0, 0, 0]); S(`uv34-${last}`, 4, last, send('UV2', 'UV3', 'UV4'), [1, 1, 1, 1], [0, 0, 0, 0]); } S('uv-tiles', 3, 0, all(send('UV2', 'UV3', 'UV4'), s => { Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 2, numTilesY: 2, startFrame: constant(0.5), frameOverTime: constant(0) }); }), [1, 1, 1, 1], [0, 0, 0, 0]); S('uv-tiles-34', 4, 0, all(send('UV2', 'UV3', 'UV4'), s => { Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 2, numTilesY: 2, startFrame: constant(0.5), frameOverTime: constant(0) }); }), [1, 1, 1, 1], [0, 0, 0, 0]); continue; }
    S('normal', 0, 0, () => {}, [0.2, 0.2, 0.2, 1]); S('normal-size', 0, 0, s => { s.transform.scale = xyz(1, 1, 1); s.main.startSizeY = s.main.startSizeZ = constant(2.4); }, [0.2, 0.2, 0.2, 1]);
    S('tangent', 1, 0, () => {}); S('tangent-w', 1, 1, () => {}); S('tangent-sent', 1, 0, send('Tangent')); S('tangent-sent-w', 1, 1, send('Tangent')); S('tangent-flip-w', 1, 1, all(send('Tangent'), s => { s.renderer.flip = xyz(1, 0, 0); }));
    for (const [short, shader] of [['lit', 'Universal Render Pipeline/Particles/Lit'], ['simple', 'Universal Render Pipeline/Particles/Simple Lit']] as const) add(`shader-model-${id}-${short}`, G, `模型${title}：${short}，Normal Map`, [one(s => { busy(s); m(s); Object.assign(s.renderer.material, { shader, surfaceType: 'Opaque', normalMap: BUMPS, metallic: 0.3, smoothness: 0.6 }); })], [1]);
  }
  const quarter: Edit = s => { Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 2, numTilesY: 2, startFrame: constant(0.5), frameOverTime: constant(0) }); };
  for (const id of ['painted', 'none'] as const) for (const which of [3, 4]) for (const last of [0, 1]) for (const cut of [false, true])
    add(`shader-tiled-${id}-${which}${last ? '-w' : ''}${cut ? '' : '-whole'}`, G, `模型${id === 'none' ? '只有一組 UV' : '有四組 UV'}，${cut ? '序列圖' : '整張圖'}，讀 UV${which - 3}${last ? ' 的第 4 個數' : ''}`, [draw(streams, { _Which: which, _Scale: [0.6, 0.6, 0.6, 0.6], _Bias: [0.1, 0.1, 0.1, 0.1], _Last: last, _Cull: 2 }, all(busy, send('UV2', 'UV3', 'UV4'), cut ? quarter : () => {}, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ODD[id] }); }))], [1]);
  for (const [id, colour, linear] of [['white', rgba(1, 1, 1, 1), true], ['tint', rgba(0.8, 0.4, 0.2, 0.6), true], ['tint-raw', rgba(0.8, 0.4, 0.2, 0.6), false]] as const) {
    const painted: Edit = s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ODD.painted, applyActiveColorSpace: linear }); s.main.startColor = solid(colour); };
    for (const last of [0, 1]) add(`shader-painted-${id}${last ? '-w' : ''}`, G, `模型的頂點色，${id}${last ? '，第 4 個數' : ''}`, [draw(streams, { _Which: 2, _Last: last, _Cull: 2 }, all(busy, painted))], [1]);
    for (const shader of ['Unlit', 'Lit'] as const) add(`shader-painted-${id}-${shader.toLowerCase()}`, G, `模型的頂點色，${id}，Particles/${shader}`, [one(s => { busy(s); painted(s); Object.assign(s.renderer.material, { shader: `Universal Render Pipeline/Particles/${shader}`, surfaceType: 'Opaque', baseMap: '' }); })], [1]);
  }
  for (const [id, list] of [['usual', null], ['none', []], ['uv', ['UV', 'Color']], ['custom', ['Normal', 'UV', 'Custom1XYZW']]] as [string, VertexStream[] | null][]) for (const [name, which] of [['normal', 0], ['tangent', 1], ['color', 2], ['uv0', 3], ['uv1', 4], ['uv2', 5], ['uv3', 6], ['position', 7]] as const) for (const ticked of [false, true])
    add(`shader-many-${id}-${name}${ticked ? '-ticked' : ''}`, G, `有 multi_compile_instancing${ticked ? '，材質勾選 GPU Instancing' : ''}，${list ? `只送 ${['位置', ...list].join('、')}` : '預設串流'}，讀 ${name}`, [draw(STREAMS_MANY, { _Which: which, _Scale: [0.2, 0.2, 0.2, 0.2], _Bias: [0.5, 0.5, 0.5, 0.5], _Cull: 2 }, all(busy, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ODD.painted, ...(list ? { customStreams: true, vertexStreams: ['Position', ...list] } : {}) }); }))], [1]);
  for (const which of [3, 4, 5, 6]) for (const last of which === 4 ? [0] : [0, 1]) for (const id of ['painted', 'none'] as const) add(`shader-brought-${id}-${which}${last ? '-w' : ''}`, G, `預設串流加序列圖，模型${id === 'none' ? '只有一組 UV' : '有四組 UV'}，讀 UV${which - 3}${last ? ' 的第 4 個數' : ''}`, [draw(streams, { _Which: which, _Scale: [0.6, 0.6, 0.6, 0.6], _Bias: [0.1, 0.1, 0.1, 0.1], _Last: last, _Cull: 2 }, all(busy, quarter, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ODD[id] }); }))], [1]);
  // Turned inside out: by a scale below zero or a size below zero.
  const size = (x: number, y: number, z: number): Edit => s => { Object.assign(s.main, { startSize3D: true, startSize: constant(x), startSizeY: constant(y), startSizeZ: constant(z) }); }, scale = (x: number, y: number, z: number): Edit => s => { s.transform.scale = xyz(x, y, z); };
  for (const [id, title, edit] of [['scale-x', '縮放 X 是負的', scale(-1.2, 0.8, 1.1)], ['scale-xy', '縮放 X、Y 是負的', scale(-1.2, -0.8, 1.1)], ['scale-all', '縮放都是負的', scale(-1.2, -0.8, -1.1)], ['size-x', '大小 X 是負的', size(-2.4, 1.8, 1.2)], ['size-z', '大小 Z 是負的', size(2.4, 1.8, -1.2)], ['size-all', '大小都是負的', size(-2.4, -1.8, -1.2)], ['size-flat', '大小 Z 是 0', size(2.4, 1.8, 0)]] as const)
    for (const [name, source, v] of [['normal', streams, { _Which: 0 }], ['tangent', streams, { _Which: 1 }], ['tangent-w', streams, { _Which: 1, _Last: 1 }]] as [string, string, Values][]) for (const cull of [2, 1])
      add(`shader-inside-${id}-${name}${cull === 1 ? '-front' : ''}`, G, `Mesh，${title}，讀 ${name}，${cull === 1 ? 'Cull Front' : 'Cull Back'}`, [draw(source, { ...v, _Scale: [0.2, 0.2, 0.2, 0.2], _Bias: [0.5, 0.5, 0.5, 0.5], _Cull: cull }, all(busy, send('Tangent'), s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ODD.painted }); }, edit))], [1]);
  for (const [id, edit] of [['scale-x', scale(-1.2, 0.8, 1.1)], ['scale-xy', scale(-1.2, -0.8, 1.1)], ['scale-all', scale(-1.2, -0.8, -1.1)], ['size-flat', size(2.4, 1.8, 0)], ['size-x', size(-2.4, 1.8, 1.2)], ['size-all', size(-2.4, -1.8, -1.2)]] as const) for (const shader of ['Lit', 'Simple Lit'] as const) for (const many of [true, false])
    add(`shader-inside-${id}-${shader === 'Lit' ? 'lit' : 'simple'}${many ? '' : '-single'}`, G, `Mesh，負的大小或縮放，${id}，Particles/${shader}${many ? '' : '，關閉 GPU Instancing'}`, [one(s => { busy(s); Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ODD.painted, enableGPUInstancing: many }); edit(s); Object.assign(s.renderer.material, { shader: `Universal Render Pipeline/Particles/${shader}`, surfaceType: 'Opaque', normalMap: BUMPS }); })], [1]);
  // The sign with which bitangents are made.
  for (const [id, edit] of [['plain', scale(1.2, 0.8, 1.1)], ['scale-x', scale(-1.2, 0.8, 1.1)], ['scale-xy', scale(-1.2, -0.8, 1.1)], ['flip', all(scale(1.2, 0.8, 1.1), s => { s.renderer.flip = xyz(1, 0, 0); })]] as const) for (const mode of ['Mesh', 'Billboard'] as const) for (const space of ['Local', 'World'] as const)
    add(`shader-parity-${id}-${mode.toLowerCase()}-${space.toLowerCase()}`, G, `unity_WorldTransformParams.w，${id}，${mode}，${space}`, [draw(STREAMS_PARITY, { _Which: 3, _Scale: [1, 1, 1, 1], _Bias: [0, 0, 0, 0], _Cull: 0 }, all(busy, s => { Object.assign(s.renderer, { renderMode: mode, mesh: BALL }); s.main.simulationSpace = space; }, edit))], [1]);
  // Seen from the side. Where it says forced, the quality level of the project asks for it on every texture.
  for (const filter of ['Bilinear', 'Trilinear', 'Point'] as const) for (const mips of [true, false]) for (const [aniso, forced] of [[1, false], [2, false], [3, false], [8, false], [16, false], [9, true]] as const)
    add(`shader-aniso-${filter.toLowerCase()}${mips ? '' : '-flat'}-${aniso}${forced ? '-forced' : ''}`, G, `Aniso Level ${aniso}，${filter}${mips ? '' : '，沒有 Mipmap'}${forced ? '，畫質強制開啟' : ''}`, [draw(sheetShader, { _MainTex: { map: withLook(LETTER, { filter, mips, aniso }), st: [9, 9, 0, 0] } }, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Quad' }); Object.assign(s.main, { startSpeed: constant(0), startSize: constant(7), startRotation3D: true, startRotationX: constant(78), startRotationY: constant(0), startRotation: constant(20) }); })], [1]);
  // Packed as projects have them: the smaller pictures are made before that, not of what comes out.
  for (const [id, x, st] of [['near', 0, 1], ['far', 0, 5], ['side', 70, 3]] as const) for (const forced of [false, true]) for (const packed of [true, false])
    add(`shader-packing-${id}${forced ? '-forced' : ''}${packed ? '-dxt' : ''}`, G, `${packed ? '壓縮' : '沒有壓縮'}的貼圖，${id}${forced ? '，畫質強制開啟' : ''}`, [draw(sheetShader, { _MainTex: { map: withLook(BUSY, { aniso: forced ? 9 : 1 }), st: [st, st, 0, 0] } }, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Quad' }); Object.assign(s.main, { startSpeed: constant(0), startSize: constant(4), startRotation3D: true, startRotationX: constant(x), startRotationY: constant(0), startRotation: constant(20) }); })], [1]);
  // Custom Vertex Streams switched off again: the list is still there, and scripts see it.
  for (const [left, list] of [['frame', ['Position', 'Color', 'UV', 'AnimFrame']], ['more', ['Position', 'Normal', 'Color', 'UV', 'UV2', 'Custom1XYZW', 'Tangent']], ['few', ['Position']]] as [string, VertexStream[]][])
    for (const [id, mode, mesh] of [['billboard', 'Billboard', ''], ['mesh', 'Mesh', ODD.painted], ['own', 'Mesh', ODD.own], ['bare', 'Mesh', ODD.bare]] as const) for (const sheet of [false, true]) for (const [name, which] of [['normal', 0], ['tangent', 1], ['color', 2], ['uv0', 3], ['uv1', 4]] as const) for (const last of [0, 1])
      add(`shader-switched-${left}-${id}${sheet ? '-sheet' : ''}-${name}${last ? '-w' : ''}`, G, `串流關閉但留有清單 ${list.join('、')}，${id}${sheet ? '，序列圖' : ''}，讀 ${name}${last ? ' 的第 4 個數' : ''}`, [draw(streams, { _Which: which, _Scale: [0.2, 0.2, 0.2, 0.2], _Bias: [0.4, 0.4, 0.4, 0.4], _Last: last, _Cull: 2 }, all(busy, sheet ? quarter : () => {}, s => { Object.assign(s.renderer, { renderMode: mode, customStreams: false, vertexStreams: list, ...(mesh ? { mesh } : {}) }); }))], [1]);
  // Between two frames of the sheet.
  for (const [id, mesh] of [['painted', ODD.painted], ['sets', ODD.sets], ['none', ODD.none]] as const) for (const which of [3, 4, 5, 6]) for (const last of [0, 1]) for (const many of [true, false])
    add(`shader-between-${id}-${which}${last ? '-w' : ''}${many ? '' : '-single'}`, G, `預設串流，序列圖在兩格之間，${id}，UV${which - 3}${last ? ' 的第 4 個數' : ''}`, [draw(streams, { _Which: which, _Scale: [0.2, 0.2, 0.2, 0.2], _Bias: [0.1, 0.1, 0.1, 0.1], _Last: last, _Cull: 2 }, all(busy, quarter, s => { s.textureSheetAnimation.startFrame = constant(0.6); Object.assign(s.renderer, { renderMode: 'Mesh', mesh, enableGPUInstancing: many }); }))], [1]);
  // A direction of the material, in one space after another.
  const SPACES = ['世界', '物件轉世界', '物件法線', '世界轉物件', '視角法線', '視角轉世界', 'unity_WorldToCamera', 'unity_CameraToWorld', '乘在左邊的視角矩陣', '乘在左邊的物件視角矩陣', '物件空間的視線', '由導數求法線', 'GetViewForwardDir', '視角矩陣第三列', '點光', '離物件中心的方向'];
  for (const [i, title] of SPACES.entries()) for (const many of [true, false]) for (const named of [false, true])
    add(`shader-rim-${i}${many ? '' : '-single'}${named ? '-named' : ''}`, G, `邊緣光，${title}${many ? '' : '，關閉 GPU Instancing'}${named ? '，自訂串流' : ''}`, [draw(rim, { _Which: i }, all(busy, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ODD.painted, enableGPUInstancing: many }); }, named ? send('Custom1XYZW') : () => {}))], [1], { camera: oblique });
  // What a system does not send: a mesh may still bring it along.
  for (const mode of ['Mesh', 'Billboard'] as const) for (const [list, streamsOf] of [['none', []], ['uv', ['UV']], ['color', ['Color']], ['mixed', ['UV', 'Custom1XYZW', 'Color']], ['normal', ['Normal']], ['tangent', ['Tangent']], ['usual', ['Normal', 'Color']], ['custom', ['Custom1XYZW']], ['uv34', ['UV', 'UV2', 'UV3', 'UV4']]] as [string, VertexStream[]][])
    if (list !== 'uv34' || mode === 'Mesh') for (const [name, which, scale, bias] of [['normal', 0, 0.2, 0.5], ['tangent', 1, 0.4, 0.5], ['color', 2, 1, 0], ['uv0', 3, 0.6, 0.1], ['uv1', 4, 0.6, 0.1], ['uv2', 5, 0.6, 0.1], ['uv3', 6, 0.6, 0.1]] as const) for (const last of name === 'normal' ? [0] : [0, 1])
      add(`shader-unsent-${mode.toLowerCase()}-${list}-${name}${last ? '-w' : ''}`, G, `只送${list === 'none' ? '位置' : ` ${streamsOf.join('、')}`}，讀 ${name}${last ? ' 的第 4 個數' : ''}，${mode}`, [draw(streams, { _Which: which, _Scale: [scale, scale, scale, scale], _Bias: [bias, bias, bias, bias], _Last: last, _Cull: 2 }, all(busy, s => { Object.assign(s.renderer, { renderMode: mode, mesh: ODD.painted, customStreams: true, vertexStreams: ['Position', ...streamsOf] }); }))], [1]);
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
  for (const k of ['SHADE', 'CODE', 'LIGHTS']) add(`shader-builtins-${k.toLowerCase()}`, G, `Built-in 的函式，MODE_${k}`, [draw(builtins, {}, s => { s.renderer.material.keywords = [`MODE_${k}`]; })], [1]);
  add('shader-builtins-3', G, 'Built-in 的函式，target 3.0', [draw(BUILTINS_3, {}, s => { s.renderer.material.keywords = ['MODE_SHADE']; })], [1]);
  for (const k of ['LAMBERT', 'BLINN', 'STANDARD', 'SPECULAR']) for (const on of [false, true]) add(`shader-expanded-${k.toLowerCase()}${on ? '-3' : ''}`, G, `展開後的光照 shader，${k}${on ? '，target 3.0，自己帶光' : ''}`, [draw(on ? EXPANDED_3 : expanded, { _Own: +on }, all(ball, s => { s.renderer.material.keywords = [`MODE_${k}`]; }))], [1]);
  add('shader-classic-rim', G, 'CG 寫法，兩個關鍵字', [draw(classic, { _TintColor: [0.5, 0.2, 0.2, 0.5], _Cull: 2 }, all(ball, s => { s.renderer.material.keywords = ['RIM_ON', 'MODE_GRAY']; }))], [1]);
  for (const [how, id] of ['pbr', 'blinn', 'hand', 'unlit'].entries()) add(`shader-shine-${id}`, G, `URP 光照函式，${id}`, [draw(shine, { _How: how }, ball)], [1], { camera: oblique });
  // Cube maps: every side, the seams between them, what a surface mirrors.
  for (const [id, title, v, camera] of [['normal', '依法線', { _How: 0 }, undefined], ['normal-top', '依法線，從上往下', { _How: 0 }, { position: xyz(0.5, 7, 1), target: xyz(0, 1.5, 0) }], ['normal-behind', '依法線，從後面往上', { _How: 0 }, { position: xyz(-2, -2, 5), target: xyz(0, 1.5, 0) }], ['mirror', '反射', { _How: 1 }, oblique],
    ['small', 'Lod 3', { _How: 2, _Lod: 3 }, oblique], ['between', 'Lod 1.5', { _How: 2, _Lod: 1.5 }, oblique], ['old', 'samplerCUBE', { _How: 3, _Lod: 2 }, oblique], ['packed', '_HDR', { _How: 4 }, undefined]] as [string, string, Values, BenchCase['camera'] | undefined][])
    add(`shader-cube-${id}`, G, `Cubemap，${title}`, [draw(cubeShader, { ...v, _Sky: SIX }, ball)], [1], camera ? { camera } : {});
  add('shader-cube-linear', G, 'Cubemap，存的是數值', [draw(cubeShader, { _How: 0, _Sky: { map: SIX, linear: true } }, ball)], [1]);
  add('shader-cube-point', G, 'Cubemap，Point', [draw(cubeShader, { _How: 0, _Sky: withLook(SIX, { filter: 'Point' }) }, ball)], [1]);
  add('shader-cube-none', G, 'Cubemap，沒有指定', [draw(cubeShader, { _How: 0 }, ball)], [1]);

  // Its levels: read from the side, and where they are not what comes of halving the largest (Bench.cs makes those, so only what Unity exports knows them).
  for (const filter of ['Bilinear', 'Trilinear', 'Point'] as const) for (const mips of [true, false]) for (const [aniso, forced] of [[1, false], [4, false], [16, false], [9, true]] as const)
    add(`shader-cube-aniso-${filter.toLowerCase()}${mips ? '' : '-flat'}-${aniso}${forced ? '-forced' : ''}`, G, `Cubemap，Aniso Level ${aniso}，${filter}${mips ? '' : '，沒有 Mipmap'}${forced ? '，畫質強制開啟' : ''}`, [draw(cubeShader, { _How: 1, _Sky: withLook(FINE, { filter, mips, aniso }) }, ball)], [1], { camera: oblique });
  for (const [id, title, v] of [['plain', '反射', { _How: 1 }], ['lod', 'Lod 1.5', { _How: 2, _Lod: 1.5 }], ['last', 'Lod 6', { _How: 2, _Lod: 6 }]] as [string, string, Values][]) for (const how of ['painted', 'packed', 'bright', 'point'] as const) for (const forced of [false, true])
    add(`shader-levels-cube-${id}-${how}${forced ? '-forced' : ''}-baked`, G, `Cubemap 自己的縮小版，${title}，${how}${forced ? '，畫質強制開啟' : ''}`, [draw(cubeShader, { ...v, _Sky: FINE }, ball)], [1], { camera: oblique });
  for (const forced of [false, true]) add(`shader-levels-flat-painted${forced ? '-forced' : ''}-baked`, G, `程式產生的貼圖，自己的縮小版${forced ? '，畫質強制開啟' : ''}`, [draw(sheetShader, { _MainTex: { map: LETTER, st: [9, 9, 0, 0] } }, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Quad' }); Object.assign(s.main, { startSpeed: constant(0), startSize: constant(7), startRotation3D: true, startRotationX: constant(70), startRotationY: constant(0), startRotation: constant(20) }); })], [1]);
  // Many that are only some pixels wide, where a pixel takes in much of a side: the least that is wrong in a normal map shows.
  const tiny = (mesh: string): Edit => s => {
    Object.assign(s.renderer, { renderMode: 'Mesh', mesh }); s.emission.bursts[0].count = constant(40); Object.assign(s.shape, { enabled: true, shapeType: 'Sphere', radius: 1.8 }); Object.assign(s.main, { startSize: between(0.2, 0.5), startRotation3D: true, startRotationX: between(0, 6), startRotationY: between(0, 6), startRotation: between(0, 6) });
  };
  for (const [id, title, v] of [['mirror', '反射', { _How: 1 }], ['bumpy', '反射，法線貼圖', { _How: 5 }], ['smooth', '反射，法線貼圖強度 0', { _How: 5, _Strength: 0 }]] as [string, string, Values][]) for (const mips of [true, false]) for (const [name, mesh] of [['ball', BALL], ['odd', ODD.painted]] as const)
    add(`shader-cube-tiny-${id}-${name}${mips ? '' : '-flat'}`, G, `Cubemap，許多小網格，${title}，${name}${mips ? '' : '，沒有 Mipmap'}`, [draw(cubeShader, { ...v, _Sky: withLook(FINE, { mips }), _Bumps: { map: BUMPS, linear: true } }, tiny(mesh))], [1], { camera: oblique });
  for (const mips of [true, false]) for (const forced of [false, true]) for (const packed of [true, false])
    add(`shader-packing-bumps${mips ? '' : '-flat'}${forced ? '-forced' : ''}${packed ? '-dxt' : ''}`, G, `${packed ? '壓縮' : '沒有壓縮'}的法線貼圖，小網格反射 Cubemap${mips ? '' : '，Cubemap 沒有 Mipmap'}${forced ? '，畫質強制開啟' : ''}`, [draw(cubeShader, { _How: 5, _Sky: withLook(FINE, { mips, aniso: forced ? 9 : 1 }), _Bumps: withLook(BUMPS, { aniso: forced ? 9 : 1 }) }, tiny(ODD.painted))], [1], { camera: oblique });

  for (const plain of PLAINS) add(`shader-cube-none-${plain}`, G, `Cubemap，沒有指定，預設「${plain}」`, [draw(cubeFor(plain), { _How: 0 }, ball)], [1]);

  // Which side is seen, however it came to be that way round.
  const sides: Edit = s => { s.renderer.renderMode = 'Mesh'; s.renderer.mesh = SIDES; }, CULL = ['off', 'front', 'back'];
  for (const [ask, id] of ['vface', 'system', 'macro'].entries()) for (const [cull, c] of CULL.entries()) for (const clear of [0, 1])
    add(`shader-face-${id}-${c}${clear ? '-clear' : ''}`, G, `正反面，${id}，Cull ${c}${clear ? '，半透明' : ''}`, [draw(face, { _Ask: ask, _Cull: cull, _Clear: clear }, sides)], [1]);
  const WAYS: [string, Edit][] = [['mirror', all(sides, s => { s.transform.scale = xyz(-1, 1, 1); })], ['mirror-off', all(sides, s => { s.transform.scale = xyz(-1, 1, 1); s.renderer.enableGPUInstancing = false; })], ['mirror-two', all(sides, s => { s.transform.scale = xyz(-1, -1, 1); })],
    ['size', all(sides, s => { Object.assign(s.main, { startSize3D: true, startSizeX: constant(-2), startSizeY: constant(2), startSizeZ: constant(2) }); })], ['flip', all(sides, s => { s.renderer.flip = xyz(1, 0, 0); })], ['still', all(sides, s => { s.renderer.enableGPUInstancing = false; })],
    ['billboard', () => {}], ['billboard-flip', s => { s.renderer.flip = xyz(1, 0, 0); }], ['billboard-mirror', s => { s.transform.scale = xyz(-1, 1, 1); }], ['stretch', s => { s.renderer.renderMode = 'Stretch'; s.main.startSpeed = constant(0.5); }],
    ['local-turned', s => { s.renderer.alignment = 'Local'; s.transform.rotation = xyz(0, 150, 0); }]];
  for (const [id, how] of WAYS) for (const [cull, c] of CULL.entries()) add(`shader-face-${id}-${c}`, G, `正反面，${id}，Cull ${c}`, [draw(face, { _Cull: cull }, how)], [1]);
  for (const mirrored of [false, true]) add(`shader-face-parent${mirrored ? '-mirror' : ''}`, G, `正反面，父物件${mirrored ? '鏡像' : ''}`, [Object.assign(emptyNode('Turned'), mirrored ? { transform: { position: xyz(0, 0, 0), rotation: xyz(0, 0, 0), scale: xyz(-1, 1, 1) } } : {}), ...CULL.map((_, cull) => Object.assign(draw(face, { _Cull: cull }, all(sides, s => { s.main.startSize = constant(0.9); s.transform.position = xyz(cull - 1, 0, 0); s.main.scalingMode = 'Hierarchy'; })), { name: `Side ${cull}`, depth: 1 }))], [1]);
  for (const [cull, c] of CULL.entries()) add(`shader-face-trail-${c}`, G, `正反面，拖尾，Cull ${c}`, [one(s => { s.main.startSpeed = constant(2); s.main.startSize = constant(0.6); s.transform.rotation = xyz(-30, 60, 0); s.trails.enabled = true; look(s.renderer.trailMaterial, face, { _Cull: cull }); })], [40]);
  add('shader-face-passes', G, '正反面，兩個 Pass 各有自己的 Cull', [draw(facePasses, {}, ball)], [1], { camera: oblique });
  add('shader-face-passes-sides', G, '正反面，兩個 Pass，三角形', [draw(facePasses, {}, sides)], [1]);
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

  const nodes = (id: string, title: string, v: Values, edit: Edit = () => {}, source = graph) => add(`shader-graph-${id}`, G, `Shader Graph 產生的程式碼，${title}`, [wall(), draw(source, { _Base: { map: LETTER, st: [1.5, 1.25, 0.1, 0.2] }, _Tint: [1.6, 1, 0.7, 0.8], ...v }, all(edit, s => { s.transform.position.z = -1.2; }))], [1]);
  nodes('map', '貼圖經過兩層子圖', { _Mode: 0 }); nodes('clamp', '節點自己的取樣器', { _Mode: 1 }); nodes('mirror', '節點自己的取樣器，Mirror', { _Mode: 4.6 });
  nodes('repeat', '節點自己的取樣器，Repeat', { _Mode: 4.8 }); nodes('repeat-clamped', '節點自己的取樣器 Repeat，貼圖是 Clamp', { _Mode: 4.8, _Base: { map: withLook(LETTER, { wrapU: 'Clamp', wrapV: 'Clamp' }), st: [1.5, 1.25, 0.1, 0.2] } });
  nodes('chosen', '在節點上選的貼圖', { _Mode: 2, _Node_Texture: BUSY }); nodes('split', 'Split Texture Transform', { _Mode: 3 });
  nodes('hash', '雜訊節點的亂數', { _Mode: 4 }); nodes('vertex', '頂點位移、自訂插值與正反面', { _Mode: 5, _Push: 0.2 }, ball); nodes('clip', 'Alpha Clip', { _Mode: 0 }, s => { s.renderer.material.keywords = ['_ALPHATEST_ON']; });
  for (const [id, metal, smooth] of [['lit', 0, 0.5], ['lit-metal', 0.8, 0.8]] as const) nodes(id, 'Lit，法線與發光', { _Mode: 6, _Tint: [0.8, 0.5, 0.3, 1], _Metal: metal, _Smooth: smooth, _Push: 0.1 }, ball, GRAPH_LIT);

  for (const [id, source, name] of [['', packed, '主要 Pass'], ['-add', PACKED_ADD, '加光 Pass']] as const) for (const [on, edit] of [['', () => {}], ['-ball', ball]] as [string, Edit][])
    add(`shader-packed${id}${on}`, G, `展開後的 Surface Shader，${name}${on && '，球'}`, [draw(source, { _BumpMap: { map: BUMPS, linear: true } }, all(edit, s => { s.renderer.customStreams = true; s.renderer.vertexStreams = ['Position', 'Normal', 'Tangent', 'Color', 'UV']; }))], [1]);
  for (const raw of [0, 1]) add(`shader-edges${raw ? '-raw' : ''}`, G, `函式在範圍邊緣與之外的結果${raw ? '，直接輸出' : ''}`, [draw(edges, { _Raw: raw }, s => { s.main.startSize = constant(5); })], [1]);
  add('shader-globals', G, '腳本用 SetGlobal 設定的變數', [draw(globalShader, { _Tint: [1, 0.8, 0.6, 1] })], [1]);
  add('shader-clock', G, '改寫 _Time', [draw(clock, {})], [40]);
  // The same balls in other surroundings: ambient light that differs by direction, and something to be mirrored.
  for (const [around, title] of [['gradient', '三段漸層'], ['custom', '自訂 SH 與反射'], ['sky', '天空盒'], ['warm', '主光源有色溫'], ['dark', '沒有燈']] as const) {
    const A = (id: string, name: string, s: ParticleSystemConfig) => add(`around-${around}-${id}`, '環境光與反射', `${name}，${title}`, [s], [1], { around, camera: oblique });
    const lit = (id: string, name: string, shader: string, edit: Edit) => A(id, name, one(s => { ball(s); s.renderer.material.shader = shader; s.renderer.material.surfaceType = 'Opaque'; edit(s); }));
    lit('lit', 'Lit', 'Universal Render Pipeline/Particles/Lit', () => {}); lit('simple', 'Simple Lit', 'Universal Render Pipeline/Particles/Simple Lit', () => {});
    lit('lit-metal', 'Lit，金屬', 'Universal Render Pipeline/Particles/Lit', s => { s.renderer.material.metallic = 0.9; s.renderer.material.smoothness = 0.85; });
    lit('lit-smooth', 'Lit，光滑', 'Universal Render Pipeline/Particles/Lit', s => { s.renderer.material.smoothness = 1; });
    for (const smoothness of [0.3, 0.9]) lit(`lit-bumps${smoothness * 10}`, `Lit，Normal Map，平滑度 ${smoothness}`, 'Universal Render Pipeline/Particles/Lit', s => { Object.assign(s.renderer.material, { normalMap: BUMPS, smoothness, metallic: 0.4 }); });
    for (const [how, id] of ['pbr', 'blinn', 'hand'].entries()) A(`shine-${id}`, `URP 光照函式，${id}`, draw(shine, { _How: how }, ball));
    A('shine-metal', 'UniversalFragmentPBR，金屬', draw(shine, { _How: 0, _Metallic: 0.8, _Smoothness: 0.7 }, ball));
    A('shine-dull', 'UniversalFragmentPBR，金屬，環境反射關閉', draw(SHINE_DULL, { _How: 0, _Metallic: 0.8, _Smoothness: 0.7 }, ball));
    for (const k of ['LAMBERT', 'BLINN', 'STANDARD', 'SPECULAR']) for (const on of [false, true]) A(`expanded-${k.toLowerCase()}${on ? '-3' : ''}`, `展開後的光照 shader，${k}${on ? '，target 3.0' : ''}`, draw(on ? EXPANDED_3 : expanded, { _Own: +on }, all(ball, s => { s.renderer.material.keywords = [`MODE_${k}`]; })));
    A('classic-light', 'CG 寫法', draw(classic, { _TintColor: [0.8, 0.5, 0.3, 0.45] }, all(ball, s => { s.renderer.material.keywords = ['MODE_LIGHT']; })));
    for (const [mode, name] of ['ShadeSH9', 'unity_SpecCube0', 'unity_SpecCube0，Lod 3', '環境色', 'UNITY_LIGHTMODEL_AMBIENT', 'unity_SpecCube1'].entries()) A(`raw-${mode}`, name, draw(aroundShader, { _Mode: mode }, ball));
  }
  // Something solid behind the left half only, and nothing behind the right one.
  const slab = () => one(s => { s.renderer.renderMode = 'Mesh'; s.renderer.material.surfaceType = 'Opaque'; s.main.startSize = constant(3); s.main.startColor = solid(rgba(0.3, 0.6, 0.4)); s.transform.position = xyz(-1.5, 1.5, 1.8); });
  for (const [view, camera] of [['', undefined], ['-flat', { position: xyz(0, 1.5, -6), target: xyz(0, 1.5, 0), size: 2 }]] as const) for (const late of [false, true]) {
    const D = (id: string, title: string, mode: number, edit: Edit = () => {}) => add(`shader-depth-${id}${view}${late ? '-late' : ''}`, '場景深度', `${title}${view ? '，正交' : ''}${late ? '，After Transparents' : ''}`, [slab(), draw(sceneDepth, { _Mode: mode }, edit)], [1], { late, ...(camera && { camera }) });
    for (const [mode, name] of ['sample', 'load', 'size', 'opaque'].entries()) D(name, name, mode);
    if (late) D('front', 'sample，在最前面的 Sorting Layer', 0, s => { s.renderer.sortingLayer = 'Front'; s.main.startSize = constant(12); });
    D('shell', '雙面的球', 4, ball); D('shell-small', '雙面的球，遠離後方物件', 4, all(ball, s => { s.transform.position.z = -2; s.main.startSize = constant(1.2); }));
  }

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
    shield: all((s: ParticleSystemConfig) => { look(s.renderer.material, shield, {}); }, ball),
    instanced: (s: ParticleSystemConfig) => { look(s.renderer.material, instanced, { _Show: 0, _Out: 0.25 }); },
    normal: (s: ParticleSystemConfig) => { look(s.renderer.material, streams, { _Which: 0, _Scale: [0.5, 0.5, 0.5, 1], _Bias: [0.5, 0.5, 0.5, 0], _Cull: 0 }); },
    tangent: all((s: ParticleSystemConfig) => { look(s.renderer.material, streams, { _Which: 1, _Scale: [0.5, 0.5, 0.5, 1], _Bias: [0.5, 0.5, 0.5, 0], _Cull: 0 }); }, send('Tangent')),
    passes: (s: ParticleSystemConfig) => { look(s.renderer.material, passes, { _Map: LETTER }); },
  };
}
