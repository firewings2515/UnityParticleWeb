// The same effects, camera and moments for Unity and for this project. scripts/export-bench.mjs hands them to Unity.
import { between, constant, curve, defaultBurst, defaultSystem, emptyNode, gradient, key, linearKeys, over, rgba, smoothKeys, solid, growing, spinning } from '../core/defaults';
import { withLook } from '../core/textureRef';
import { motionCases } from './motion';
import { sourceCases } from './sources';
import { shaderCases } from './shaderCases';
import { spriteCases } from './sprites';
import { viewCases } from './views';
import { images } from '../core/images';
import { BUILTIN_MESHES } from '../core/meshes';
import { PRESETS } from '../core/presets';
import { ALIGNMENTS, BLEND_MODES, COLOR_MODES, MESH_SHAPE_TYPES, SCALING_MODES, SORT_MODES, SPREAD_MODES, type ParticleSystemConfig, type Vec3 } from '../core/types';

export interface BenchCase {
  id: string; group: string; title: string;
  systems: ParticleSystemConfig[];
  /** Moments to capture, in 1/60 s steps. */
  steps: number[];
  /** With a `size` it is orthographic: half of what fits into the height. */
  camera: { position: Vec3; target: Vec3; size?: number };
  background: string;
  /** Random cases are judged by their distributions; most have the very particles of Unity, see docs/DIFFERENCES.md for the others. */
  random: boolean;
  /** Share of the pixels that may differ, for what is known to be only close. */
  slack?: number;
  /** Of a random case: the colours have to be distributed alike, too. */
  colours?: boolean;
  /** Moves the nodes without a particle system, which have to be at the top. */
  sourceMove?: { velocity: Vec3; acceleration: Vec3 };
  /** Placed in a running game, playing by itself, rather than step by step in the editor. Its random seeds are not set. */
  play: boolean;
  /** URP copies the depth only after what is transparent, which then cannot read it; the colours of the scene are not asked for at all. */
  late?: boolean;
  /** Other light from everywhere than one colour, see Surround() in Bench.cs. */
  around?: 'gradient' | 'custom' | 'sky' | 'warm' | 'dark';
  /** PixelFX id: Unity plays the package's own prefab instead of `systems`. */
  prefab: string;
  /** The whole effect goes this way: velocity * t + acceleration * t * t. */
  move: { velocity: Vec3; acceleration: Vec3 };
}
export const SIZE = 512, FOV = 60, SEED = 12345;
/** Shines on everything; only Lit and Simple Lit see it. */
export const LIGHT = { rotation: { x: 40, y: -35 }, color: '#fff0d0', intensity: 1.5, ambient: '#303a50' };
const STILL = { velocity: { x: 0, y: 0, z: 0 }, acceleration: { x: 0, y: 0, z: 0 } };
/** From back to front. */
export const SORTING_LAYERS = ['Behind', 'Default', 'Front'];

const front = { position: { x: 0, y: 1.5, z: -6 }, target: { x: 0, y: 1.5, z: 0 } };
const oblique = { position: { x: 3, y: 3.5, z: -5 }, target: { x: 0, y: 1, z: 0 } };

/** Uncompressed PNG, so the page and Node build identical files without a library. */
function png(w: number, h: number, pixel: (x: number, y: number) => number[]) {
  const seen: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const v of pixel(x, y)) seen.push(v);
  const raw: number[] = [];
  for (let y = 0; y < h; y++) { raw.push(0); for (let x = 0; x < w; x++) raw.push(...pixel(x, y)); }
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const u32 = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (type: string, data: number[]) => {
    const body = [...type].map(c => c.charCodeAt(0));
    for (const b of data) body.push(b);
    let c = 0xffffffff;
    for (const b of body) c = table[(c ^ b) & 255] ^ (c >>> 8);
    return [...u32(data.length), ...body, ...u32((c ^ 0xffffffff) >>> 0)];
  };
  const z = [0x78, 1];
  let a = 1, b = 0;
  for (const v of raw) { a = (a + v) % 65521; b = (b + a) % 65521; }
  for (let i = 0; i < raw.length; i += 65535) {
    const part = raw.slice(i, i + 65535), n = part.length;
    z.push(i + n >= raw.length ? 1 : 0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255);
    for (const v of part) z.push(v);
  }
  z.push(b >> 8, b & 255, a >> 8, a & 255);
  const bytes = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...chunk('IDAT', z), ...chunk('IEND', [])];
  let s = '';
  for (const v of bytes) s += String.fromCharCode(v);
  const ref = `data:image/png;base64,${btoa(s)}`;
  // Node has nothing to read pictures with, and the outline of a sprite needs their pixels.
  images.set(ref, { width: w, height: h, data: new Uint8Array(seen) });
  return ref;
}
/** An F on four differently coloured quarters, so any turn or mirroring shows. */
/** Fine coloured detail in every size, which packing cannot keep. */
const BUSY = png(512, 512, (x, y) => { const w = (a: number, b: number, c: number) => Math.sin(x * a + y * b + c + 2 * Math.sin((x - y) * 0.02)); return [128 + 60 * w(0.11, 0.03, 0) + 60 * w(0.5, -0.4, 1), 128 + 60 * w(-0.05, 0.13, 2) + 60 * w(0.3, 0.7, 3), 128 + 60 * w(0.02, 0.02, 4) + 60 * w(0.9, 0.2, 5), 255].map(Math.round) as [number, number, number, number]; });
const LETTER = png(64, 64, (x, y) => (x >= 18 && x < 26 && y >= 10 && y < 54) || (x >= 18 && x < 46 && y >= 10 && y < 18) || (x >= 18 && x < 40 && y >= 28 && y < 36)
  ? [20, 20, 20, 255] : [x < 32 ? 230 : 90, y < 32 ? 210 : 100, x < 32 ? 90 : 220, 255]);
/** 16 tiles of different colours: the tile on show can be told from the picture. */
const TILES = png(128, 128, (x, y) => { const c = x >> 5, r = y >> 5; return (x & 31) < 6 && (y & 31) < 6 ? [255, 255, 255, 255] : [40 + c * 65, 40 + r * 65, (c + r) % 2 ? 200 : 40, 255]; });
/** A lopsided pyramid with a square base; its normals come from its faces. */
const OBJ = `data:model/obj;name=Pyramid;base64,${btoa('v -0.7 -0.5 -0.5\nv 0.5 -0.5 -0.5\nv 0.5 -0.5 0.5\nv -0.5 -0.5 0.5\nv 0.2 0.8 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nvt 0.5 1\nf 1/1 2/2 3/3 4/4\nf 2/1 1/2 5/5\nf 3/1 2/2 5/5\nf 4/1 3/2 5/5\nf 1/1 4/2 5/5\n')}`;
/** Round bumps, as a normal map; metallic in red and smoothness in alpha in a chequered map. */
const BUMPS = png(64, 64, (x, y) => { const u = ((x & 31) - 15.5) / 15, v = (15.5 - (y & 31)) / 15, l = u * u + v * v, k = l < 1 ? 0.8 : 0; return [Math.round(127.5 + 127.5 * u * k), Math.round(127.5 + 127.5 * v * k), Math.round(127.5 + 127.5 * Math.sqrt(1 - Math.min(1, l) * k * k)), 255]; });
const GLOSS = png(64, 64, (x, y) => [(x >> 5) * 255, 160, 90, (y >> 5) * 150 + 50]);
/** The sides of a cube: each of a colour of its own, with a mark in its top left corner and a shade down to its right. */
const SIDE_COLOURS = [[230, 60, 50], [60, 200, 210], [90, 210, 70], [200, 70, 200], [70, 90, 230], [230, 200, 60]];
const SIX = withLook(png(192, 32, (x, y) => { const u = x & 31, k = u < 10 && y < 6 || u < 5 && y < 14 ? 0.1 : 1 - (u + y) / 120; return [...SIDE_COLOURS[x >> 5].map(v => Math.round(v * k)), 255]; }), { cube: true });
/** The same with fine detail, which shows how it is read from the side and far away. */
const FINE = withLook(png(384, 64, (x, y) => { const u = x & 63, k = ((u >> 2) + (y >> 2)) % 2 ? 0.25 : 1 - y / 160; return [...SIDE_COLOURS[x >> 6].map((v, i) => Math.round(v * k * (i === 1 && u % 8 < 2 ? 0.5 : 1))), 255]; }), { cube: true });
/** Colour and alpha ramps, for blending. */
const RAMP = png(64, 64, (x, y) => [60 + x * 3, 220 - x * 2, 120, Math.min(255, y * 4)]);

const one = (edit: (s: ParticleSystemConfig) => void) => {
  const s = defaultSystem('One');
  s.transform = { position: { x: 0, y: 1.5, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } };
  Object.assign(s.main, { startSpeed: constant(0), startLifetime: constant(2), startSize: constant(2.5), duration: 5, loop: false });
  s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [{ ...defaultBurst(), count: constant(1) }] };
  s.shape.enabled = false;
  s.renderer.maxParticleSize = 10;
  s.renderer.material.baseMap = LETTER;
  edit(s);
  return s;
};
const many = (edit: (s: ParticleSystemConfig) => void) => {
  const s = defaultSystem('Many');
  s.main.maxParticles = 4000;
  s.main.startSize = constant(0.05);
  s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [{ ...defaultBurst(), count: constant(4000) }] };
  edit(s);
  return s;
};

export function buildCases(): BenchCase[] {
  const out: BenchCase[] = [];
  const add = (id: string, group: string, title: string, systems: ParticleSystemConfig[], steps: number[], extra: Partial<BenchCase> = {}) => {
    for (const s of systems) Object.assign(s.main, { useAutoRandomSeed: false, randomSeed: SEED });
    out.push({ id, group, title, systems, steps, camera: front, background: '#3a4048', random: false, play: false, prefab: '', move: STILL, ...extra });
  };
  const F = one;

  add('billboard', '方向', 'Billboard，不旋轉', [F(() => {})], [1, 30]);
  add('billboard-rotation', '方向', 'Billboard，Start Rotation 30°', [F(s => { s.main.startRotation = constant(30); })], [1]);
  add('billboard-oblique', '方向', 'Billboard，斜視角', [F(s => { s.main.startRotation = constant(30); })], [1], { camera: oblique });
  for (const [id, title, rot] of [['x', '往右飛', { x: 0, y: 90, z: 0 }], ['up', '往上飛', { x: -90, y: 0, z: 0 }], ['diag', '斜飛', { x: -40, y: 60, z: 0 }]] as const)
    add(`stretch-${id}`, '方向', `Stretched Billboard，${title}`, [F(s => {
      s.transform.rotation = { ...rot }; s.main.startSpeed = constant(1); s.main.startSize = constant(1);
      Object.assign(s.renderer, { renderMode: 'Stretch', lengthScale: 2, velocityScale: 0.5 });
    })], [1, 30]);
  add('stretch-rotation', '方向', 'Stretched Billboard，Start Rotation 30°', [F(s => {
    s.transform.rotation.x = -90; s.main.startSpeed = constant(1); s.main.startSize = constant(1); s.main.startRotation = constant(30);
    Object.assign(s.renderer, { renderMode: 'Stretch', lengthScale: 2, velocityScale: 0 });
  })], [30]);
  add('horizontal', '方向', 'Horizontal Billboard，旋轉 30°', [F(s => { s.main.startRotation = constant(30); s.renderer.renderMode = 'HorizontalBillboard'; })], [1], { camera: oblique });
  add('vertical', '方向', 'Vertical Billboard，旋轉 30°', [F(s => { s.main.startRotation = constant(30); s.renderer.renderMode = 'VerticalBillboard'; })], [1], { camera: oblique });
  for (const [mode, id] of [['HorizontalBillboard', 'horizontal'], ['VerticalBillboard', 'vertical']] as const) for (const deg of [0, 45])
    add(`${id}-${deg}`, '方向', `${id === 'horizontal' ? 'Horizontal' : 'Vertical'} Billboard，旋轉 ${deg}°`, [F(s => { s.main.startRotation = constant(deg); s.renderer.renderMode = mode; })], [1], { camera: oblique });
  const views = { low: { position: { x: -4, y: 2, z: -4 }, target: { x: 0, y: 1.5, z: 0 } }, high: { position: { x: 1, y: 7, z: -2 }, target: { x: 0, y: 1.5, z: 0 } }, roll: { position: { x: 5, y: 4, z: 2 }, target: { x: 1, y: 1, z: 0 } } };
  for (const [mode, id] of [['HorizontalBillboard', 'horizontal'], ['VerticalBillboard', 'vertical']] as const) for (const [name, camera] of Object.entries(views))
    add(`${id}-${name}`, '方向', `${id === 'horizontal' ? 'Horizontal' : 'Vertical'} Billboard，相機 ${name}`, [F(s => { s.renderer.renderMode = mode; })], [1], { camera });
  add('rotation-lifetime', '方向', 'Rotation over Lifetime 90°／秒', [F(s => { s.rotationOverLifetime = spinning(constant(90)); })], [30, 61]);
  add('size-limit', '方向', 'Max Particle Size 0.5', [F(s => { s.main.startSize = constant(8); s.renderer.maxParticleSize = 0.5; })], [1]);

  add('size-curve', '曲線', 'Size over Lifetime 曲線', [F(s => { s.sizeOverLifetime = growing(curve([key(0, 0.2, 3), key(0.4, 1, 0), key(1, 0.3, -2)], 1.2)); })], [1, 24, 60, 100]);
  add('size-weighted', '曲線', '加權切線與階梯切線', [F(s => { s.sizeOverLifetime = growing(curve([{ ...key(0, 0.2, 2), weightedMode: 3, outWeight: 0.8 }, { ...key(0.5, 1, 0, null), weightedMode: 1, inWeight: 0.7 }, key(0.8, 0.4, 0)])); })], [15, 30, 45, 80, 110]);
  add('color-lifetime', '曲線', 'Color over Lifetime 與 Start Color', [F(s => {
    s.main.startColor = solid(rgba(0.8, 0.6, 1, 0.9));
    s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 0.8, 0.2], [0.4, 0.2, 0.9, 0.5], [1, 0.3, 0.2, 1]], [[0, 0.2], [0.3, 1], [1, 0]])) };
  })], [1, 30, 70, 100]);
  add('gradient-fixed', '曲線', 'Fixed 漸層', [F(s => { s.colorOverLifetime = { enabled: true, color: over({ ...gradient([[0.3, 1, 0.3, 0.3], [0.6, 0.3, 1, 0.3], [1, 0.3, 0.3, 1]], [[0, 1], [1, 1]]), mode: 'Fixed' }) }; })], [20, 60, 100]);
  add('gravity', '曲線', '重力與 World 空間', [F(s => {
    s.transform.rotation = { x: -60, y: 90, z: 0 }; s.main.startSpeed = constant(3); s.main.startSize = constant(0.7); s.main.gravityModifier = constant(0.5); s.main.simulationSpace = 'World';
  })], [1, 30, 60]);
  add('gravity-local', '曲線', '重力與 Local 空間（旋轉過）', [F(s => {
    s.transform.rotation = { x: -60, y: 90, z: 0 }; s.main.startSpeed = constant(3); s.main.startSize = constant(0.7); s.main.gravityModifier = constant(0.5);
  })], [30, 60]);
  add('emission-rate', '曲線', 'Rate over Time 10，固定速度', [one(s => { s.emission = { enabled: true, rateOverTime: constant(10), rateOverDistance: constant(0), bursts: [] }; s.main.startSpeed = constant(1); s.main.startSize = constant(0.4); s.transform.rotation.y = 90; })], [33, 93]);
  add('burst-time', '曲線', 'Burst 落在兩步之間', [one(s => { s.emission.bursts = [0.213, 0.42, 0.655].map(time => ({ ...defaultBurst(), time, count: constant(1) })); s.main.startSpeed = constant(2); s.main.startSize = constant(0.4); s.transform.rotation.y = 90; })], [60]);
  // Bursts and rate particles that fall exactly on a step boundary.
  add('burst-boundary', '曲線', 'Burst 每 0.05 秒，落在步的邊界', [one(s => { s.emission.bursts = [{ ...defaultBurst(), count: constant(1), cycleCount: 18, repeatInterval: 0.05 }]; s.main.startSpeed = constant(2); s.main.startSize = constant(0.1); s.transform.rotation.y = 90; })], [30, 60]);
  add('rate-boundary', '曲線', 'Rate 10，每 6 步', [one(s => { s.emission = { enabled: true, rateOverTime: constant(10), rateOverDistance: constant(0), bursts: [] }; s.main.startSpeed = constant(1); s.main.startSize = constant(0.1); s.transform.rotation.y = 90; })], [6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 90]);
  // One particle that lives exactly one cycle, as looping PixelFX effects are set up.
  for (const [sec, steps] of [[1.2, [71, 72, 73, 144, 145, 288, 289, 290, 432, 433, 500, 720, 721, 1152, 1153]], [0.5, [29, 30, 31, 60, 61, 300, 301, 600, 601, 900, 901]]] as const)
    add(`loop-${sec}`, '曲線', `循環，壽命等於週期 ${sec} 秒`, [one(s => { s.main.loop = true; s.main.duration = sec; s.main.startLifetime = constant(sec); s.main.startSpeed = constant(1); s.main.startSize = constant(0.4); s.transform.rotation.y = 90; })], [...steps]);
  add('burst-cycles-off', '曲線', 'Burst 4 次，不對齊步長', [one(s => { s.emission.bursts = [{ ...defaultBurst(), time: 0.213, count: constant(1), cycleCount: 4, repeatInterval: 0.17 }]; s.main.startSpeed = constant(2); s.main.startSize = constant(0.4); s.transform.rotation.y = 90; })], [60]);
  add('delay-off', '曲線', 'Start Delay 0.513，Rate 7', [one(s => { s.main.startDelay = constant(0.513); s.emission = { enabled: true, rateOverTime: constant(7), rateOverDistance: constant(0), bursts: [{ ...defaultBurst(), count: constant(1) }] }; s.main.startSpeed = constant(1); s.main.startSize = constant(0.4); s.transform.rotation.y = 90; })], [60, 100]);
  add('loop-bursts', '曲線', '循環，週期 0.61 秒的 Burst', [one(s => { s.main.loop = true; s.main.duration = 0.61; s.main.startSpeed = constant(1); s.main.startSize = constant(0.4); s.transform.rotation.y = 90; })], [60, 115]);
  add('burst-cycles', '曲線', 'Burst 3 次，間隔 0.25 秒', [one(s => { s.emission.bursts = [{ ...defaultBurst(), time: 0.2, count: constant(1), cycleCount: 3, repeatInterval: 0.25 }]; s.main.startSpeed = constant(2); s.main.startSize = constant(0.4); s.transform.rotation.y = 90; })], [10, 20, 60]);
  add('start-delay', '曲線', 'Start Delay 0.5', [one(s => { s.main.startDelay = constant(0.5); s.main.startSpeed = constant(1); s.main.startSize = constant(0.6); s.transform.rotation.y = 90; })], [20, 60]);

  const sheet = (edit: (t: ParticleSystemConfig['textureSheetAnimation']) => void) => F(s => {
    Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 4, numTilesY: 4 }); s.renderer.material.baseMap = TILES; edit(s.textureSheetAnimation);
  });
  add('sheet', '翻頁', 'Whole Sheet，Lifetime', [sheet(() => {})], [1, 20, 50, 119]);
  add('sheet-cycles', '翻頁', 'Cycles 3', [sheet(t => { t.cycleCount = 3; })], [12, 45, 85, 119]);
  add('sheet-half-cycles', '翻頁', '曲線只到 0.5，Cycles 2', [sheet(t => { t.cycleCount = 2; t.frameOverTime = curve(linearKeys(0, 0.5)); })], [25, 55, 65, 100]);
  add('sheet-start', '翻頁', 'Start Frame 0.5', [sheet(t => { t.startFrame = constant(0.5); })], [10, 50, 70, 110]);
  add('sheet-row', '翻頁', 'Single Row，第 2 列', [sheet(t => { t.animation = 'SingleRow'; t.rowMode = 'Custom'; t.rowIndex = 2; })], [10, 50, 100]);
  add('sheet-fps', '翻頁', 'FPS 12', [sheet(t => { t.timeMode = 'FPS'; t.fps = 12; })], [8, 43, 88]);
  add('flipbook-blend', '翻頁', 'Flip-Book Blending', [(() => { const s = sheet(() => {}); s.renderer.material.flipbookBlending = true; return s; })()], [12, 50]);

  for (const b of BLEND_MODES) add(`blend-${b.toLowerCase()}`, '材質', `混合模式 ${b}`, [F(s => { Object.assign(s.renderer.material, { baseMap: RAMP, blendingMode: b, baseColor: rgba(0.9, 0.8, 1, 0.9) }); s.main.startColor = solid(rgba(1, 0.8, 0.6, 0.8)); })], [1]);
  for (const m of COLOR_MODES) add(`color-${m.toLowerCase()}`, '材質', `Color Mode ${m}`, [F(s => { Object.assign(s.renderer.material, { baseMap: RAMP, colorMode: m }); s.main.startColor = solid(rgba(0.7, 0.4, 0.9, 0.8)); })], [1]);
  add('opaque-clip', '材質', 'Opaque，Alpha Clipping 0.5', [F(s => { Object.assign(s.renderer.material, { baseMap: RAMP, surfaceType: 'Opaque', alphaClipping: true }); })], [1]);
  add('emission', '材質', 'Emission', [F(s => { Object.assign(s.renderer.material, { baseMap: RAMP, emission: true, emissionMap: LETTER, emissionColor: rgba(0.2, 0.6, 0.3), emissionIntensity: 0.5 }); })], [1]);

  // Coloured by birth time, so a picture tells which particle is which.
  const RAINBOW = over(gradient([[0, 1, 0.2, 0.2], [0.25, 1, 0.9, 0.2], [0.5, 0.2, 1, 0.3], [0.75, 0.2, 0.7, 1], [1, 0.9, 0.2, 1]], [[0, 1], [1, 1]]));
  const row = (edit: (s: ParticleSystemConfig) => void) => one(s => {
    s.emission = { enabled: true, rateOverTime: constant(7), rateOverDistance: constant(0), bursts: [] };
    Object.assign(s.main, { duration: 1.3, loop: true, startSpeed: constant(1), startSize: constant(0.5), startColor: RAINBOW });
    s.transform.position.x = -1.5; s.transform.rotation.y = 90;
    edit(s);
  });
  const G = '預熱與速度';
  add('prewarm-rate', G, 'Prewarm，壽命短於週期', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(0.9); })], [1, 2, 30, 79, 200]);
  add('prewarm-aligned', G, 'Prewarm，週期 2 秒、Rate 10', [row(s => { s.main.prewarm = true; s.main.duration = 2; s.main.startLifetime = constant(2); s.emission.rateOverTime = constant(10); })], [1, 60, 121]);
  add('prewarm-long', G, 'Prewarm，壽命 3.5 秒長於週期', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(3.5); })], [1, 60, 300]);
  add('prewarm-bursts', G, 'Prewarm，Burst', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(2); s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [0, 0.313, 0.9].map(time => ({ ...defaultBurst(), time, count: constant(1) })) }; })], [1, 25, 90]);
  add('prewarm-motion', G, 'Prewarm，重力、旋轉、大小曲線', [row(s => {
    s.main.prewarm = true; s.main.startLifetime = constant(1.2); s.main.startSpeed = constant(2); s.main.gravityModifier = constant(0.4); s.main.simulationSpace = 'World';
    s.rotationOverLifetime = spinning(constant(90)); s.sizeOverLifetime = growing(curve(linearKeys(1, 0.3)));
  })], [1, 40]);
  add('prewarm-delay', G, 'Prewarm，同時設了 Start Delay', [row(s => { s.main.prewarm = true; s.main.startDelay = constant(0.5); s.main.startLifetime = constant(1); })], [1, 40, 60, 120, 200]);
  add('prewarm-no-loop', G, 'Prewarm，但沒有循環', [row(s => { s.main.prewarm = true; s.main.loop = false; s.main.startLifetime = constant(1); })], [1, 40]);
  add('prewarm-speed', G, 'Prewarm，Simulation Speed 2.5', [row(s => { s.main.prewarm = true; s.main.simulationSpeed = 2.5; s.main.gravityModifier = constant(0.1); })], [1, 40]);
  add('prewarm-odd', G, 'Prewarm，壽命 0.913 秒，Local 重力', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(0.913); s.main.gravityModifier = constant(0.5); })], [1, 40]);
  add('prewarm-odd-world', G, 'Prewarm，壽命 0.913 秒，World 重力', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(0.913); s.main.gravityModifier = constant(0.5); s.main.simulationSpace = 'World'; })], [1, 40]);
  add('prewarm-gravity-curve', G, 'Prewarm，重力曲線', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(1.1); s.main.gravityModifier = curve(linearKeys(0, 1)); })], [1, 40]);
  add('prewarm-gravity-two', G, 'Prewarm，重力為雙常數', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(0.913); s.main.gravityModifier = between(0.5, 0.5); })], [1, 40]);
  add('prewarm-rotation-curve', G, 'Prewarm，旋轉曲線', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(1.1); s.rotationOverLifetime = spinning(curve(linearKeys(0, 1), 300)); })], [1, 40]);
  add('prewarm-bursts-aligned', G, 'Prewarm，壽命等於週期的 Burst', [row(s => { s.main.prewarm = true; s.main.duration = 1; s.main.startLifetime = constant(1); s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [0, 0.5].map(time => ({ ...defaultBurst(), time, count: constant(1) })) }; })], [1, 2, 31, 61]);
  add('prewarm-life-curve', G, 'Prewarm，壽命曲線', [row(s => { s.main.prewarm = true; s.main.startLifetime = curve([key(0, 0.5, 0), key(0.4, 1.9, 0), key(1, 0.7, 0)]); })], [1, 40]);
  add('start-curves', G, 'Start 屬性與 Rate 隨時間變化', [row(s => {
    Object.assign(s.main, { startSpeed: curve(linearKeys(0.5, 2)), startSize: curve(linearKeys(0.2, 0.7)), startRotation: curve(linearKeys(0, 90)), startLifetime: curve(linearKeys(0.5, 1.5)) });
    s.emission.rateOverTime = curve(linearKeys(2, 20)); s.emission.bursts = [{ ...defaultBurst(), time: 0.413, count: constant(1) }];
  })], [10, 40, 79, 100]);
  for (const v of [0, 0.37, 0.5, 1.7, 2, 3, 10]) add(`speed-${v}`, G, `Simulation Speed ${v}`, [row(s => {
    s.main.simulationSpeed = v; s.main.startSpeed = constant(2); s.main.gravityModifier = constant(0.3); s.emission.bursts = [{ ...defaultBurst(), time: 0.413, count: constant(1) }];
    s.rotationOverLifetime = spinning(constant(90));
  })], [1, 7, 40, 101]);
  add('speed-loop', G, 'Simulation Speed 2.5，循環 Burst 從 0 秒開始', [row(s => { s.main.simulationSpeed = 2.5; s.main.duration = 0.71; s.main.startLifetime = constant(1.5); s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [0, 0.313].map(time => ({ ...defaultBurst(), time, count: constant(1), cycleCount: 2, repeatInterval: 0.21 })) }; })], [10, 30, 50, 90]);
  add('gravity-curve', G, '重力曲線', [row(s => { s.main.gravityModifier = curve(linearKeys(0, 1)); s.main.startLifetime = constant(1.1); })], [10, 40, 100]);
  add('rotation-curve', G, '旋轉曲線', [row(s => { s.rotationOverLifetime = spinning(curve(linearKeys(0, 1), 300)); })], [10, 40, 100]);
  add('speed-delay', G, 'Simulation Speed 2，Start Delay 0.5', [row(s => { s.main.simulationSpeed = 2; s.main.startDelay = constant(0.5); })], [10, 20, 60]);

  const M = '數量上限';
  add('max-rate', M, 'Rate 超過上限 5', [row(s => { s.main.maxParticles = 5; })], [60, 119, 125, 130, 140, 160, 200, 300]);
  add('max-fast', M, 'Rate 100，上限 5', [row(s => { s.main.maxParticles = 5; s.main.startLifetime = constant(0.5); s.emission.rateOverTime = constant(100); })], [1, 4, 29, 32, 34, 36, 62, 66, 150]);
  add('max-burst', M, 'Burst 10 顆，上限 4', [one(s => { s.main.maxParticles = 4; s.emission.bursts = [{ ...defaultBurst(), count: constant(10) }]; })], [1, 30]);
  add('max-bursts', M, '多次 Burst，上限 5', [row(s => { s.main.maxParticles = 5; s.main.startLifetime = constant(0.7); s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [{ ...defaultBurst(), count: constant(2), cycleCount: 0, repeatInterval: 0.17 }] }; })], [20, 40, 45, 60, 100]);
  add('max-both', M, 'Rate 與 Burst 搶名額，上限 6', [row(s => { s.main.maxParticles = 6; s.main.startLifetime = constant(0.6); s.emission.rateOverTime = constant(9); s.emission.bursts = [{ ...defaultBurst(), time: 0.3, count: constant(4) }]; })], [17, 18, 19, 20, 40, 60, 100]);
  add('max-one', M, '循環，上限 1', [row(s => { s.main.maxParticles = 1; s.main.startLifetime = constant(0.61); })], [30, 45, 60, 100]);
  add('max-prewarm', M, 'Prewarm，上限 5', [row(s => { s.main.maxParticles = 5; s.main.prewarm = true; s.main.startLifetime = constant(1); })], [1, 30, 70]);

  const O = '繪製順序';
  /** Overlapping, moving in depth and sideways, dying in another order than they were born. */
  const pile = (sortMode: ParticleSystemConfig['renderer']['sortMode'], edit: (s: ParticleSystemConfig) => void = () => {}) => row(s => {
    s.emission.rateOverTime = constant(11); s.main.duration = 2; s.main.startSize = constant(1.3); s.main.startSpeed = constant(1.2);
    s.main.startLifetime = curve([key(0, 0.7, 0), key(0.3, 2, 0), key(0.6, 0.5, 0), key(1, 1.6, 0)]);
    s.transform.position = { x: -1, y: 1.2, z: 0.6 }; s.transform.rotation = { x: -15, y: 115, z: 0 };
    s.renderer.sortMode = sortMode;
    edit(s);
  });
  for (const mode of SORT_MODES) for (const [view, camera] of [['front', front], ['oblique', oblique]] as const)
    add(`sort-${mode.toLowerCase()}-${view}`, O, `Sort Mode ${mode}，${view === 'front' ? '正面' : '斜視角'}`, [pile(mode)], [30, 75, 160], { camera });
  add('sort-none-burst', O, 'Sort Mode None，Burst 壽命不一', [pile('None', s => { s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map(time => ({ ...defaultBurst(), time, count: constant(1) })) }; })], [40, 50, 60, 80, 110]);
  add('sort-distance-near', O, 'Sort Mode Distance，近距離大範圍', [pile('Distance', s => { s.transform.position = { x: -3, y: 1.2, z: -2 }; s.transform.rotation = { x: 0, y: 90, z: 0 }; s.main.startSpeed = constant(3); s.main.startSize = constant(1.6); })], [60, 100]);
  add('sort-distance-world', O, 'Sort Mode Distance，World 空間', [pile('Distance', s => { s.main.simulationSpace = 'World'; })], [75, 160]);
  add('sort-depth-near', O, 'Sort Mode Depth，近距離大範圍', [pile('Depth', s => { s.transform.position = { x: -3, y: 1.2, z: -2 }; s.transform.rotation = { x: 0, y: 80, z: 0 }; s.main.startSpeed = constant(3); s.main.startSize = constant(1.6); })], [60, 100]);
  add('sort-depth-world', O, 'Sort Mode Depth，World 空間', [pile('Depth', s => { s.main.simulationSpace = 'World'; })], [75, 160], { camera: oblique });
  // Where distance and depth disagree: a fan of particles across the view, on a slight curve.
  for (const mode of ['Distance', 'Depth'] as const) add(`sort-${mode.toLowerCase()}-wide`, O, `Sort Mode ${mode}，橫跨畫面`, [pile(mode, s => {
    s.transform.position = { x: -0.5, y: 1.5, z: -3.2 }; s.transform.rotation = { x: 0, y: 97, z: 0 }; s.main.startSpeed = constant(1.5); s.main.startLifetime = constant(2); s.main.startSize = constant(0.7);
  })], [60, 110]);

  const Y = '系統先後';
  const RED = solid(rgba(1, 0.35, 0.3)), BLUE = solid(rgba(0.35, 0.5, 1));
  const pair = (a: (s: ParticleSystemConfig) => void, b: (s: ParticleSystemConfig) => void) => [[RED, a], [BLUE, b]].map(([color, edit]) => one(s => {
    s.main.startColor = color as typeof RED; s.main.startLifetime = constant(5); s.main.startSize = constant(1.5);
    (edit as typeof a)(s);
  }));
  const at = (x: number, z: number, more: (s: ParticleSystemConfig) => void = () => {}) => (s: ParticleSystemConfig) => { s.transform.position = { x, y: 1.5 + x / 4, z }; more(s); };
  const away = (speed: number) => (s: ParticleSystemConfig) => { s.main.startSpeed = constant(speed); };
  add('systems-near-first', Y, 'Order 相同，清單上方的較近', [...pair(at(0, -0.5), at(0.5, 0.5))], [1]);
  add('systems-near-last', Y, 'Order 相同，清單下方的較近', [...pair(at(0, 0.5), at(0.5, -0.5))], [1]);
  add('systems-tie', Y, 'Order、距離與材質都相同', [...pair(at(0, 0), at(0, 0, s => { s.main.startSize = constant(1); }))], [1]);
  add('systems-order', Y, 'Order 高的較遠', [...pair(at(0, 0.5, s => { s.renderer.sortingOrder = 1; }), at(0.5, -0.5))], [1]);
  add('systems-off-axis', Y, '深度較近但距離較遠', [...pair(at(2.5, -0.2), at(1.4, 0, s => { s.main.startSize = constant(2.5); }))], [1]);
  for (const space of ['Local', 'World'] as const) add(`systems-move-${space.toLowerCase()}`, Y, `粒子飛遠，物件不動，${space} 空間`, [...pair(at(0, -1, s => { away(1)(s); s.main.simulationSpace = space; }), at(0.5, 0))], [30, 55, 65, 100]);
  add('systems-gravity-two', Y, '粒子飛遠，重力為雙常數', [...pair(at(0, -1, s => { away(1)(s); s.main.gravityModifier = between(0.02, 0.02); }), at(0.5, 0))], [30, 55, 65, 100]);
  add('systems-box', Y, '粒子一近一遠，取包圍盒中心', [...pair(at(0, -1, s => { away(1)(s); s.main.simulationSpace = 'World'; s.emission.bursts = [0, 0.1, 0.2, 1.5].map(time => ({ ...defaultBurst(), time, count: constant(1) })); }), at(0.5, 0))], [80, 100, 115, 125, 150]);
  add('systems-stretch', Y, '拉伸粒子的尾巴也算在內', [...pair(at(0, 0, s => { away(0.5)(s); s.main.simulationSpace = 'World'; s.transform.rotation = { x: -40, y: 0, z: 0 }; s.main.startSize = constant(0.8); Object.assign(s.renderer, { renderMode: 'Stretch', lengthScale: 3, velocityScale: 1 }); }), at(0.3, -0.4))], [1, 60, 100, 140, 180, 240]);
  add('systems-opaque', Y, 'Opaque 較近、Order 較低', [...pair(at(0, -0.5, s => { s.renderer.material.surfaceType = 'Opaque'; }), at(0.5, 0.5, s => { s.renderer.sortingOrder = 1; }))], [1]);
  add('systems-layer', Y, 'Sorting Layer 先於 Order 與距離', [...pair(at(0, 0.5, s => { s.renderer.sortingLayer = 'Front'; }), at(0.5, -0.5, s => { s.renderer.sortingOrder = 9; }))], [1]);
  add('systems-layer-behind', Y, 'Sorting Layer 排在 Default 後面', [...pair(at(0, -0.5, s => { s.renderer.sortingLayer = 'Behind'; s.renderer.sortingOrder = 9; }), at(0.5, 0.5))], [1]);
  add('systems-queue', Y, 'Sorting Priority 先於距離', [...pair(at(0, 0.5, s => { s.renderer.material.queueOffset = 1; }), at(0.5, -0.5, s => { s.renderer.sortingFudge = -50; }))], [1]);
  add('systems-queue-order', Y, 'Order in Layer 先於 Sorting Priority', [...pair(at(0, 0.5, s => { s.renderer.sortingOrder = 1; s.renderer.material.queueOffset = -50; }), at(0.5, -0.5, s => { s.renderer.material.queueOffset = 50; }))], [1]);
  add('systems-fudge', Y, 'Sorting Fudge 抵過距離', [...pair(at(0, 0.5, s => { s.renderer.sortingFudge = -1.2; }), at(0.5, -0.5))], [1]);
  add('systems-fudge-less', Y, 'Sorting Fudge 不足以抵過距離', [...pair(at(0, 0.5, s => { s.renderer.sortingFudge = -0.8; }), at(0.5, -0.5))], [1]);

  const N = '節點層級', xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
  const group = (edit: (t: ParticleSystemConfig['transform']) => void) => { const g = emptyNode('Group'); edit(g.transform); return g; };
  const under = (depth: number, s: ParticleSystemConfig) => { s.depth = depth; return s; };
  /** A particle off to one side of its system, flying and falling. */
  const child = (edit: (s: ParticleSystemConfig) => void = () => {}) => one(s => {
    s.transform.position = xyz(0.3, 0.4, 0.2); s.main.startSize = constant(1); s.main.startSpeed = constant(0.8); s.main.gravityModifier = constant(0.1); s.main.startRotation = constant(20);
    s.shape.enabled = true; s.shape.shapeType = 'Box'; s.shape.scale = xyz(0, 0, 0); s.shape.position = xyz(0.4, 0.3, 0.2);
    edit(s);
  });
  add('node-parent', N, '父物件移動、旋轉', [group(t => { t.position = xyz(-1, 1, 0); t.rotation = xyz(0, 40, 30); }), under(1, child())], [1, 40], { camera: oblique });
  add('node-deep', N, '三層父子，中間是粒子系統', [group(t => { t.position = xyz(-1, 0.6, 0); t.rotation = xyz(0, 0, 30); }), under(1, child(s => { s.transform.rotation = xyz(0, 60, 0); })), under(2, child(s => { s.transform.rotation = xyz(-50, 0, 0); s.main.startColor = solid(rgba(1, 0.4, 0.4)); })), child(s => { s.transform.position = xyz(1.5, 0.5, 0); })], [1, 40], { camera: oblique });
  add('node-inactive', N, '父物件關閉', [((g) => { g.active = false; return g; })(group(() => {})), under(1, child()), child(s => { s.transform.position.x = 1; })], [1]);
  for (const mode of SCALING_MODES) for (const space of ['Local', 'World'] as const) add(`scale-${mode.toLowerCase()}-${space.toLowerCase()}`, N, `Scaling Mode ${mode}，${space} 空間，不等比縮放`, [
    group(t => { t.position = xyz(-0.8, 0.8, 0); t.rotation = xyz(0, 20, 15); t.scale = xyz(1.8, 1, 0.6); }),
    under(1, child(s => { s.transform.rotation = xyz(-30, 40, 0); s.transform.scale = xyz(1, 1.5, 0.8); s.main.scalingMode = mode; s.main.simulationSpace = space; })),
  ], [1, 40, 90], { camera: oblique });
  for (const mode of ['Stretch', 'HorizontalBillboard', 'VerticalBillboard'] as const) add(`scale-${mode.toLowerCase()}`, N, `不等比縮放的 ${mode}`, [child(s => {
    s.transform.position = xyz(-0.5, 1, 0); s.transform.rotation = xyz(-30, 40, 0); s.transform.scale = xyz(1.6, 0.7, 1.2); Object.assign(s.renderer, { renderMode: mode, lengthScale: 1.5, velocityScale: 0.4 });
  })], [1, 40], { camera: oblique });
  add('scale-negative', N, '負的縮放', [child(s => { s.transform.position = xyz(0, 1.2, 0); s.transform.scale = xyz(-1.5, 1, 1); })], [1, 40], { camera: oblique });
  add('scale-limit', N, '縮放與 Max Particle Size', [child(s => { s.transform.position = xyz(0, 1, 0); s.transform.scale = xyz(0.5, 1.5, 1); s.main.startSize = constant(4); s.renderer.maxParticleSize = 0.3; })], [1], { camera: oblique });
  add('scale-limit-min', N, '縮放與 Min Particle Size', [child(s => { s.transform.position = xyz(0, 1, 0); s.transform.scale = xyz(0.5, 1.5, 1); s.main.startSize = constant(0.2); s.renderer.minParticleSize = 0.3; })], [1], { camera: oblique });
  add('scale-prewarm', N, '縮放與 Prewarm', [row(s => { s.main.prewarm = true; s.main.startLifetime = constant(1.1); s.main.gravityModifier = constant(0.2); s.transform.scale = xyz(0.8, 1.4, 1.2); })], [1, 40]);
  for (const mode of ['Distance', 'Depth'] as const) add(`scale-sort-${mode.toLowerCase()}`, N, `不等比縮放的 Sort Mode ${mode}`, [pile(mode, s => { s.transform.position = xyz(-1.6, 1.2, -1.5); s.transform.rotation = xyz(-10, 95, 25); s.transform.scale = xyz(0.5, 1.2, 1.8); s.main.startSize = constant(0.8); })], [75, 160], { camera: oblique });
  for (const mode of SCALING_MODES) add(`scale-systems-${mode.toLowerCase()}`, N, `Scaling Mode ${mode} 的包圍盒與系統先後`, [group(t => { t.position = xyz(0, 1.2, -1); t.scale = xyz(1, 1, 1.7); }),
    under(1, child(s => { s.main.scalingMode = mode; s.main.startLifetime = constant(1.5); s.main.gravityModifier = constant(0); s.transform.scale = xyz(1, 1, 1.2); s.main.startColor = RED; })), one(s => { s.transform.position = xyz(0.6, 1.6, 0.9); s.main.startColor = BLUE; s.main.startSize = constant(1.2); })], [1, 40]);
  add('node-tie', N, '完全相同時，清單下方的在上面，與層級深淺無關', [group(() => {}), under(1, one(s => { s.main.startColor = RED; s.main.startSize = constant(1.5); })), one(s => { s.main.startColor = BLUE; s.main.startSize = constant(1.5); })], [1], { play: true });
  add('node-tie-child', N, '完全相同時，子物件在父物件上面', [one(s => { s.transform.position.y = 0; s.main.startColor = RED; s.main.startSize = constant(1.5); }), under(1, one(s => { s.transform.position.y = 0; s.main.startColor = BLUE; s.main.startSize = constant(1); }))], [1], { play: true, camera: { position: xyz(0, 0, -5), target: xyz(0, 0, 0) } });
  // Where only the materials and the list are left to decide, and what is drawn in one go.
  {
    const G = '排序值相同', tie = (id: string, title: string, systems: ParticleSystemConfig[], steps = [40]) => add(`tie-${id}`, G, title, systems, steps, { play: true });
    const flying = (color: ReturnType<typeof solid>, trail: ReturnType<typeof solid>, e: (s: ParticleSystemConfig) => void = () => {}) => one(s => {
      s.main.startSpeed = constant(2); s.main.startSize = constant(1.2); s.main.startColor = color; s.transform.rotation = xyz(-60, 90, 0); s.transform.position.x = -0.6;
      s.trails.enabled = true; s.trails.inheritParticleColor = false; s.trails.colorOverLifetime = trail; s.renderer.material.baseMap = ''; e(s);
    });
    const GREEN = solid(rgba(0.3, 0.9, 0.4)), GOLD = solid(rgba(1, 0.8, 0.2)), like = (s: ParticleSystemConfig) => { s.renderer.trailMaterial = { ...s.renderer.material }; };
    const other = (blendingMode: 'Alpha' | 'Additive' | 'Multiply' | 'Premultiply', opacity = 0.7) => (s: ParticleSystemConfig) => { Object.assign(s.renderer.material, { blendingMode, baseColor: rgba(1, 1, 1, opacity) }); };
    tie('trail-own', '拖尾和粒子用同一個材質', [flying(BLUE, GOLD, like)]);
    tie('trail-other', '拖尾和粒子的材質不同', [flying(BLUE, GOLD, s => { s.renderer.trailMaterial.baseColor = rgba(1, 1, 1, 0.9); })]);
    tie('trail-two', '兩個系統，拖尾都在粒子後面畫', [flying(BLUE, GOLD, s => { s.renderer.trailMaterial.baseColor = rgba(1, 1, 1, 0.9); }), flying(RED, GREEN, s => { s.renderer.trailMaterial.baseColor = rgba(1, 1, 1, 0.9); s.main.startSize = constant(0.8); })]);
    tie('trail-two-same', '兩個系統，全部同一個材質', [flying(BLUE, GOLD, like), flying(RED, GREEN, s => { like(s); s.main.startSize = constant(0.8); })]);
    for (const on of [true, false]) tie(`trail-mesh${on ? '' : '-off'}`, `Mesh，拖尾同一個材質，GPU Instancing ${on ? '開' : '關'}`, [flying(BLUE, GOLD, s => { like(s); s.renderer.renderMode = 'Mesh'; s.renderer.mesh = 'builtin:Cube'; s.renderer.enableGPUInstancing = on; })]);
    tie('trail-queue', '拖尾的 Render Queue 較小', [flying(BLUE, GOLD, s => { s.renderer.trailMaterial.queueOffset = -5; })]);
    tie('trail-apart', '兩個系統遠近不同，各有拖尾', [flying(BLUE, GOLD, s => { s.transform.position.z = -0.2; like(s); }), flying(RED, GREEN, s => { like(s); s.main.startSize = constant(0.8); })]);
    const stack = (list: ((s: ParticleSystemConfig) => void)[]) => list.map((e, i) => one(s => { s.main.startSize = constant(2.6 - i * 0.5); s.main.startColor = [BLUE, GOLD, RED, GREEN][i]; s.renderer.material.baseMap = ''; e(s); }));
    tie('materials', '不同混合模式，材質決定先後', stack([other('Alpha'), other('Additive'), other('Alpha', 0.5), other('Premultiply')]), [1]);
    tie('materials-back', '同上，清單順序相反', stack([other('Premultiply'), other('Alpha', 0.5), other('Additive'), other('Alpha')]), [1]);
    tie('materials-shared', '兩個材質交錯使用', stack([other('Alpha'), other('Additive'), other('Alpha'), other('Additive')]), [1]);
    tie('materials-mesh', '混合模式不同，Billboard 與 Mesh', stack([other('Alpha'), s => { other('Additive')(s); s.renderer.renderMode = 'Mesh'; s.renderer.mesh = 'builtin:Quad'; }, other('Multiply'), s => { other('Alpha', 0.5)(s); s.renderer.renderMode = 'Mesh'; s.renderer.mesh = 'builtin:Quad'; }]), [1]);
  }
  for (const face of ['Front', 'Back', 'Both'] as const) add(`horizontal-below-${face.toLowerCase()}`, N, `從下方看 Horizontal Billboard，Render Face ${face}`, [one(s => { s.renderer.renderMode = 'HorizontalBillboard'; s.renderer.material.renderFace = face; })], [1], { camera: { position: xyz(1, -1.5, -4), target: xyz(0, 1.5, 0) } });

  const A = '粒子的軸', axes3 = (s: ParticleSystemConfig, x: number, y: number, z: number) => { s.main.startRotation3D = true; s.main.startRotationX = constant(x); s.main.startRotationY = constant(y); s.main.startRotation = constant(z); };
  const size3 = (s: ParticleSystemConfig, x: number, y: number) => { s.main.startSize3D = true; s.main.startSize = constant(x); s.main.startSizeY = constant(y); s.main.startSizeZ = constant(3); };
  /** Flies aslant, both faces showing. */
  const quad = (edit: (s: ParticleSystemConfig) => void) => one(s => { s.transform.rotation = xyz(-30, 60, 0); s.transform.position = xyz(-0.4, 1.2, 0); s.main.startSpeed = constant(1.3); s.main.startSize = constant(1.6); s.renderer.material.renderFace = 'Both'; edit(s); });
  const slanted: Partial<BenchCase> = { camera: views.roll };
  add('size-3d', A, '3D Start Size', [quad(s => { size3(s, 2, 0.8); })], [1], slanted);
  add('size-axes', A, 'Size over Lifetime 分軸', [quad(s => { size3(s, 1, 1.5); s.sizeOverLifetime = { ...growing(curve(linearKeys(0, 1))), separateAxes: true, y: curve(linearKeys(1, 0.3)), z: constant(1) }; })], [20, 80], slanted);
  add('rotation-axes', A, 'Rotation over Lifetime 分軸，Flip Rotation', [quad(s => { axes3(s, 20, 35, 50); s.main.flipRotation = 1; s.rotationOverLifetime = { ...spinning(constant(40)), separateAxes: true, x: constant(60), y: constant(-30) }; })], [1, 40], slanted);
  add('face-front', A, '3D 旋轉後看到背面，Render Face Front', [quad(s => { axes3(s, 0, 130, 0); s.renderer.material.renderFace = 'Front'; })], [1]);
  for (const a of ALIGNMENTS) {
    add(`align-${a.toLowerCase()}`, A, `Render Alignment ${a}，3D 旋轉`, [quad(s => { s.renderer.alignment = a; axes3(s, 20, 35, 50); })], [1, 40], slanted);
    add(`align-${a.toLowerCase()}-pivot`, A, `Render Alignment ${a}，Pivot、3D 大小`, [quad(s => { s.renderer.alignment = a; axes3(s, 20, 35, 50); size3(s, 1.6, 1); s.renderer.pivot = xyz(0.3, -0.4, 0.5); })], [1], slanted);
    add(`align-${a.toLowerCase()}-scale`, A, `Render Alignment ${a}，不等比縮放`, [quad(s => { s.renderer.alignment = a; axes3(s, 20, 35, 50); s.transform.scale = xyz(1.5, 0.7, 1.2); s.renderer.pivot = xyz(0.3, -0.2, 0.2); })], [1], slanted);
  }
  add('align-velocity-curved', A, 'Render Alignment Velocity，受重力轉彎', [quad(s => { s.renderer.alignment = 'Velocity'; s.main.gravityModifier = constant(0.3); })], [1, 30, 60], slanted);
  add('align-velocity-world', A, 'Render Alignment Velocity，World 空間', [quad(s => { s.renderer.alignment = 'Velocity'; s.main.simulationSpace = 'World'; })], [1], slanted);
  add('roll-off', A, 'Allow Roll 關閉，相機側傾', [quad(s => { s.renderer.allowRoll = false; axes3(s, 20, 35, 50); })], [1], slanted);
  add('roll-off-facing', A, 'Allow Roll 關閉，Facing', [quad(s => { s.renderer.allowRoll = false; s.renderer.alignment = 'Facing'; })], [1], slanted);
  add('limit-3d', A, 'Max Particle Size 與 3D 大小、Pivot', [quad(s => { size3(s, 3, 6); s.renderer.maxParticleSize = 0.4; s.renderer.pivot = xyz(0.1, 0.05, 0.1); })], [1], slanted);
  for (const mode of ['Stretch', 'HorizontalBillboard', 'VerticalBillboard'] as const) {
    const own = (s: ParticleSystemConfig) => { Object.assign(s.renderer, { renderMode: mode, lengthScale: 1.5, velocityScale: 0.3 }); size3(s, 1.4, 0.8); };
    add(`pivot-${mode.toLowerCase()}`, A, `${mode}，Pivot、3D 大小`, [quad(s => { own(s); s.renderer.pivot = xyz(0.3, 0.5, 0.4); s.main.startRotation = constant(25); })], [1], slanted);
    add(`pivot-${mode.toLowerCase()}-scale`, A, `${mode}，Pivot 與不等比縮放`, [quad(s => { own(s); s.renderer.pivot = xyz(0.3, 0.5, 0.4); s.transform.scale = xyz(1.5, 0.7, 1.2); })], [1], slanted);
    add(`flip-${mode.toLowerCase()}`, A, `${mode}，Flip X`, [quad(s => { own(s); s.renderer.flip.x = 1; })], [1], slanted);
  }
  add('stretch-still', A, 'Stretched Billboard，速度 0', [quad(s => { Object.assign(s.renderer, { renderMode: 'Stretch', lengthScale: 1.5 }); s.main.startSpeed = constant(0); })], [1]);
  add('flip-x', A, 'Flip X，翻頁貼圖', [quad(s => { s.renderer.flip.x = 1; s.renderer.material.baseMap = TILES; s.textureSheetAnimation = { ...s.textureSheetAnimation, enabled: true, numTilesX: 4, numTilesY: 4 }; })], [1, 40]);
  add('flip-y', A, 'Flip Y', [quad(s => { s.renderer.flip.y = 1; })], [1]);
  for (const space of ['Local', 'World'] as const) for (const a of ['View', 'World'] as const)
    add(`align-direction-${space.toLowerCase()}-${a.toLowerCase()}`, A, `Align To Direction，${space} 空間，Render Alignment ${a}`, [quad(s => { s.main.simulationSpace = space; s.renderer.alignment = a; Object.assign(s.shape, { enabled: true, shapeType: 'Box', alignToDirection: true, rotation: xyz(40, 20, 0), scale: xyz(0.001, 0.001, 0.001) }); })], [1], slanted);
  add('align-direction-rotation', A, 'Align To Direction 加上 3D Start Rotation', [quad(s => { axes3(s, 10, 20, 30); Object.assign(s.shape, { enabled: true, shapeType: 'Box', alignToDirection: true, rotation: xyz(40, 20, 0), scale: xyz(0.001, 0.001, 0.001) }); })], [1], slanted);

  const K = '網格', mesh = (edit: (s: ParticleSystemConfig) => void) => quad(s => { s.renderer.renderMode = 'Mesh'; s.renderer.material.renderFace = 'Front'; s.renderer.material.surfaceType = 'Opaque'; s.main.startSize = constant(1.2); edit(s); });
  // Several meshes, of which every particle gets one.
  const several = (more: string[], weights?: number[], edit: (s: ParticleSystemConfig) => void = () => {}) => (s: ParticleSystemConfig) => { Object.assign(s.renderer, { mesh: 'builtin:Cube', moreMeshes: more, meshDistribution: weights ? 'NonUniformRandom' : 'UniformRandom', meshWeightings: weights ?? [1, 1, 1, 1] }); edit(s); };
  const [ball, card, can] = ['builtin:Sphere', 'builtin:Quad', 'builtin:Cylinder'];
  add('mesh-several-2', K, '2 個 Mesh', [mesh(several([ball]))], [30, 60, 90]);
  add('mesh-several-4', K, '4 個 Mesh', [mesh(several([ball, card, can]))], [30, 60, 90]);
  add('mesh-several-weights', K, '3 個 Mesh，比重不同', [mesh(several([ball, can], [0.3, 1, 2, 1]))], [30, 60, 90]);
  add('mesh-several-weight-none', K, '3 個 Mesh，其中一個比重 0', [mesh(several([ball, can], [1, 0, 2, 0]))], [30, 60, 90]);
  add('mesh-several-pivot', K, '2 個 Mesh 與 Pivot', [mesh(several([can], undefined, s => { s.renderer.pivot = xyz(0.4, 0.5, -0.2); }))], [30, 60, 90]);
  // One that lies beside its own middle: around all of them is more than the largest is.
  const beside = `data:model/obj;name=Beside;base64,${btoa('v 0.5 -0.3 -0.2\nv 1.5 -0.3 -0.2\nv 1.5 -0.3 1\nv 0.5 -0.3 1\nv 1 0.1 0.4\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nvt 0.5 1\nf 1/1 2/2 3/3 4/4\nf 2/1 1/2 5/5\nf 3/1 2/2 5/5\nf 4/1 3/2 5/5\nf 1/1 4/2 5/5\n')}`;
  const pin = xyz(0.3, -0.3, 0.3);
  add('mesh-pivot-beside', K, '一個不置中的 Mesh 與 Pivot', [mesh(s => { s.renderer.mesh = beside; s.renderer.pivot = pin; })], [30, 60, 90]);
  add('mesh-several-pivot-beside', K, '2 個 Mesh 與 Pivot，其中一個不置中', [mesh(several([beside], undefined, s => { s.renderer.pivot = pin; }))], [30, 60, 90]);
  add('mesh-several-pivot-own', K, '3 個 Mesh 與 Pivot，其中一個不置中', [mesh(several([OBJ, can], undefined, s => { s.renderer.pivot = pin; }))], [30, 60, 90]);
  add('mesh-several-flip', K, '3 個 Mesh 與 Flip', [mesh(several([ball, can], undefined, s => { s.renderer.flip = xyz(0.5, 0.5, 0.5); s.renderer.material.baseMap = LETTER; }))], [30, 60, 90]);
  add('mesh-several-sheet', K, '3 個 Mesh，翻頁貼圖', [mesh(several([ball, card], undefined, s => { s.renderer.material.baseMap = TILES; Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 4, numTilesY: 4 }); }))], [30, 60, 90]);
  for (const on of [true, false]) add(`mesh-several-clear${on ? '' : '-off'}`, K, `3 個半透明 Mesh，GPU Instancing ${on ? '開' : '關'}`, [mesh(several([ball, can], undefined, s => { s.renderer.enableGPUInstancing = on; Object.assign(s.renderer.material, { surfaceType: 'Transparent', blendingMode: 'Alpha' }); s.renderer.material.baseColor.a = 0.5; }))], [30, 60, 90]);
  for (const name of BUILTIN_MESHES) add(`mesh-${name.toLowerCase()}`, K, `內建網格 ${name}`, [mesh(s => { s.renderer.mesh = `builtin:${name}`; axes3(s, 20, 35, 50); if (name === 'Plane') s.main.startSize = constant(0.3); if (name === 'Capsule' || name === 'Cylinder') s.main.startSize = constant(1); })], [1], name === 'Sphere' ? { ...slanted, slack: 0.06 } : slanted);
  for (const a of ALIGNMENTS) {
    const id = a.toLowerCase();
    add(`mesh-align-${id}`, K, `Render Alignment ${a}，單軸旋轉`, [mesh(s => { s.renderer.alignment = a; s.main.startRotation = constant(40); s.rotationOverLifetime = spinning(constant(90)); })], [1, 40], slanted);
    add(`mesh-align-${id}-axes`, K, `Render Alignment ${a}，3D 旋轉、Pivot、3D 大小、不等比縮放`, [mesh(s => { s.renderer.alignment = a; axes3(s, 20, 35, 50); s.main.startSize3D = true; s.main.startSizeY = constant(0.6); s.main.startSizeZ = constant(1.7); s.renderer.pivot = xyz(0.3, -0.2, 0.25); s.transform.scale = xyz(1.4, 0.7, 1.1); })], [1, 40], slanted);
    add(`mesh-align-${id}-cone`, K, `Render Alignment ${a}，從 Edge 射出，World 空間`, [mesh(s => { s.renderer.alignment = a; s.main.startRotation = constant(40); s.main.simulationSpace = 'World'; Object.assign(s.shape, { enabled: true, shapeType: 'SingleSidedEdge', radius: 0, rotation: xyz(20, 0, 30) }); })], [1, 40], slanted);
  }
  for (const [id, flip] of [['x', xyz(1, 0, 0)], ['y', xyz(0, 1, 0)], ['z', xyz(0, 0, 1)], ['xyz', xyz(1, 1, 1)]] as const) add(`mesh-flip-${id}`, K, `Flip ${id.toUpperCase()}，加上 Pivot`, [mesh(s => { s.renderer.flip = flip; s.renderer.pivot = xyz(0.3, -0.2, 0.25); axes3(s, 20, 35, 50); })], [1], slanted);
  add('mesh-negative', K, '負的縮放', [mesh(s => { s.transform.scale = xyz(-1.3, 1, 0.8); axes3(s, 20, 35, 50); })], [1], slanted);
  add('mesh-roll-off', K, 'Allow Roll 關閉', [mesh(s => { s.renderer.allowRoll = false; })], [1], slanted);
  for (const a of ['View', 'World'] as const) add(`mesh-direction-${a.toLowerCase()}`, K, `Align To Direction，Render Alignment ${a}`, [mesh(s => { s.renderer.alignment = a; s.main.startRotation = constant(30); Object.assign(s.shape, { enabled: true, shapeType: 'Box', alignToDirection: true, rotation: xyz(40, 20, 0), scale: xyz(0.001, 0.001, 0.001) }); })], [1, 30], slanted);
  add('mesh-transparent', K, '半透明、看到兩面，網格彼此重疊', [mesh(s => { s.renderer.material.surfaceType = 'Transparent'; s.renderer.material.renderFace = 'Both'; s.main.startColor = solid(rgba(1, 1, 1, 0.5)); s.emission.bursts = [0, 0.3, 0.6].map(time => ({ ...defaultBurst(), time, count: constant(1) })); })], [60], slanted);
  add('mesh-sheet', K, '翻頁貼圖', [mesh(s => { s.renderer.mesh = 'builtin:Sphere'; s.renderer.material.baseMap = TILES; s.textureSheetAnimation = { ...s.textureSheetAnimation, enabled: true, numTilesX: 4, numTilesY: 4 }; })], [40], slanted);
  add('mesh-limit', K, 'Max Particle Size 不影響網格', [mesh(s => { s.renderer.maxParticleSize = 0.05; })], [1], slanted);
  add('mesh-depth', K, 'Opaque 網格彼此遮擋', [mesh(s => { s.main.startSpeed = constant(0.4); s.emission.bursts = [0, 0.3, 0.6].map(time => ({ ...defaultBurst(), time, count: constant(1) })); s.main.startRotation = curve(linearKeys(0, 200)); })], [60], slanted);

  const Q = '沿弧線發射', ring = (edit: (s: ParticleSystemConfig) => void) => row(s => {
    Object.assign(s.shape, { enabled: true, shapeType: 'Circle', radius: 1, radiusThickness: 0 }); s.transform.position = xyz(0, 1.4, 0); s.transform.rotation = xyz(0, 0, 0);
    s.main.startSpeed = constant(0.2); s.main.startSize = constant(0.4); s.main.duration = 1.5; s.main.startLifetime = constant(1); s.emission.rateOverTime = constant(13); edit(s);
  });
  for (const mode of SPREAD_MODES) if (mode !== 'Random') {
    const id = mode.toLowerCase();
    add(`arc-${id}`, Q, `Arc ${mode}`, [ring(s => { s.shape.arcMode = mode; })], [20, 70, 130]);
    add(`arc-${id}-spread`, Q, `Arc ${mode}，200°、Spread 0.13、Speed 0.7`, [ring(s => { Object.assign(s.shape, { arcMode: mode, arc: 200, arcSpread: 0.13, arcSpeed: constant(0.7) }); })], [20, 70, 130]);
    add(`arc-${id}-burst`, Q, `Arc ${mode}，Burst 加 Rate`, [ring(s => { s.shape.arcMode = mode; s.shape.arc = 270; s.emission.bursts = [{ ...defaultBurst(), time: 0.1, count: constant(6), cycleCount: 3, repeatInterval: 0.2 }]; })], [10, 45]);
    add(`edge-${id}`, Q, `Edge，Radius ${mode}`, [ring(s => { Object.assign(s.shape, { shapeType: 'SingleSidedEdge', radiusMode: mode, rotation: xyz(0, 0, 20) }); s.emission.bursts = [{ ...defaultBurst(), time: 0.5, count: constant(5) }]; })], [20, 70]);
  }
  add('arc-curve', Q, 'Arc Speed 曲線、反向、Start Delay', [ring(s => { Object.assign(s.shape, { arcMode: 'Loop', arcSpeed: curve([key(0, 0, 1), key(1, 1, 1)], -1.5) }); s.main.startDelay = constant(0.25); s.main.duration = 5; })], [30, 80]);
  add('arc-fast', Q, 'Arc Loop，每步多顆', [ring(s => { s.shape.arcMode = 'Loop'; s.emission.rateOverTime = constant(170); s.main.startSize = constant(0.1); s.main.startLifetime = constant(0.4); })], [15, 60]);
  add('arc-cone', Q, 'Cone，Arc PingPong', [ring(s => { Object.assign(s.shape, { shapeType: 'Cone', arcMode: 'PingPong', angle: 30 }); s.transform.rotation = xyz(-90, 0, 0); s.main.startSpeed = constant(0.8); })], [40, 90], { camera: oblique });

  const shapes: [string, string, (s: ParticleSystemConfig['shape']) => void][] = [
    ['cone', 'Cone Base', () => {}], ['donut', 'Donut', s => { s.shapeType = 'Donut'; s.donutRadius = 0.4; }], ['donut-shell', 'Donut，Thickness 0.3、Arc 220', s => { s.shapeType = 'Donut'; s.donutRadius = 0.4; s.radiusThickness = 0.3; s.arc = 220; }],
    ['edge', 'Edge', s => { s.shapeType = 'SingleSidedEdge'; s.rotation = { x: 20, y: 30, z: 0 }; }], ['rectangle', 'Rectangle', s => { s.shapeType = 'Rectangle'; s.scale = { x: 2, y: 1, z: 1 }; }],
    ['circle-spread', 'Circle，Arc Random、Spread 0.1', s => { s.shapeType = 'Circle'; s.arcSpread = 0.1; }], ['cone-thin', 'Cone，Thickness 0', s => { s.radiusThickness = 0; }], ['cone-volume', 'Cone Volume', s => { s.coneEmitFrom = 'Volume'; s.length = 3; }],
    ['sphere', 'Sphere', s => { s.shapeType = 'Sphere'; }], ['sphere-half', 'Sphere，Thickness 0.5', s => { s.shapeType = 'Sphere'; s.radiusThickness = 0.5; }],
    ['hemisphere', 'Hemisphere', s => { s.shapeType = 'Hemisphere'; }], ['circle', 'Circle，Arc 180', s => { s.shapeType = 'Circle'; s.arc = 180; }],
    ['box', 'Box', s => { s.shapeType = 'Box'; s.scale = { x: 2, y: 1, z: 0.5 }; }], ['box-shell', 'Box Shell', s => { s.shapeType = 'Box'; s.boxEmitFrom = 'Shell'; }], ['box-edge', 'Box Edge', s => { s.shapeType = 'Box'; s.boxEmitFrom = 'Edge'; }],
    ...(['Cone', 'Box', 'Sphere'] as const).flatMap(type => [0.25, 0.5, 1].map((v): [string, string, (s: ParticleSystemConfig['shape']) => void] => [`random-dir-${type.toLowerCase()}-${v * 100}`, `${type}，Randomize Direction ${v}`, s => { s.shapeType = type; s.randomDirectionAmount = v; }])), ['spherize', 'Spherize Direction 0.5', s => { s.shapeType = 'Box'; s.sphericalDirectionAmount = 0.5; }], ['spherize-cone', 'Cone，Spherize Direction 1', s => { s.sphericalDirectionAmount = 1; }], ['random-pos', 'Randomize Position 1', s => { s.radius = 0.01; s.randomPositionAmount = 1; }],
  ];
  for (const t of MESH_SHAPE_TYPES) for (const [id, ref] of [['cylinder', 'builtin:Cylinder'], ['obj', OBJ]]) shapes.push([`mesh-${id}-${t.toLowerCase()}`, `Mesh ${t}，${id === 'obj' ? '自訂 OBJ' : 'Cylinder'}，不等比縮放`, s => { Object.assign(s, { shapeType: 'Mesh', mesh: ref, meshShapeType: t, normalOffset: 0.1, scale: xyz(1, 0.6, 1.4), rotation: xyz(20, 30, 0) }); }]);
  for (const [id, edit] of [['cone', {}], ['cone-volume', { coneEmitFrom: 'Volume', length: 2 }], ['sphere', { shapeType: 'Sphere' }], ['hemisphere', { shapeType: 'Hemisphere' }], ['circle', { shapeType: 'Circle', radiusThickness: 0.7 }], ['donut', { shapeType: 'Donut', donutRadius: 0.4 }],
    ['edge', { shapeType: 'SingleSidedEdge' }], ['box', { shapeType: 'Box' }], ['box-shell', { shapeType: 'Box', boxEmitFrom: 'Shell' }], ['box-edge', { shapeType: 'Box', boxEmitFrom: 'Edge' }], ['rectangle', { shapeType: 'Rectangle' }], ['mesh', { shapeType: 'Mesh', mesh: 'builtin:Cylinder', meshShapeType: 'Triangle' }]] as [string, Partial<ParticleSystemConfig['shape']>][])
    shapes.push([`texture-${id}`, `Shape 貼圖決定顏色，${id}`, s => { Object.assign(s, { texture: RAMP }, edit); }]);
  shapes.push(['texture-clip', 'Shape 貼圖裁切，Alpha 0.4', s => { Object.assign(s, { shapeType: 'Rectangle', scale: xyz(2, 2, 1), texture: RAMP, textureClipThreshold: 0.4 }); }],
    ['texture-clip-red', 'Shape 貼圖裁切，Red 0.6、不影響顏色', s => { Object.assign(s, { shapeType: 'Rectangle', scale: xyz(2, 2, 1), texture: RAMP, textureClipChannel: 'Red', textureClipThreshold: 0.6, textureColorAffectsParticles: false, textureAlphaAffectsParticles: false }); }],
    ['texture-bilinear', 'Shape 貼圖，Bilinear', s => { Object.assign(s, { shapeType: 'Rectangle', scale: xyz(2, 2, 1), texture: LETTER, textureBilinearFiltering: true }); }],
    ['scaled-cone', 'Cone，不等比縮放連方向一起變', s => { s.scale = xyz(2, 0.5, 1); }], ['scaled-sphere', 'Sphere，不等比縮放連方向一起變', s => { s.shapeType = 'Sphere'; s.scale = xyz(2, 0.5, 1); }]);
  for (const mode of ['Loop', 'PingPong'] as const) add(`shape-mesh-${mode.toLowerCase()}`, '發射形狀', `Mesh 頂點 ${mode}`, [ring(s => { Object.assign(s.shape, { shapeType: 'Mesh', mesh: OBJ, meshSpawnMode: mode }); s.emission.rateOverTime = constant(30); s.emission.bursts = [{ ...defaultBurst(), time: 0.4, count: constant(mode === 'Loop' ? 7 : 3) }]; s.main.startSize = constant(0.2); })], [20, 70], { camera: oblique });
  add('mesh-obj', K, '自訂 OBJ', [mesh(s => { s.renderer.mesh = OBJ; axes3(s, 20, 35, 50); s.renderer.material.baseMap = LETTER; })], [1], slanted);
  for (const [id, title, edit] of shapes) add(`shape-${id}`, '發射形狀', title, [many(s => { edit(s.shape); s.main.startSpeed = constant(1); s.transform.position.y = 0.5; })], [1, 30], { random: true, camera: oblique });
  add('random-ranges', '發射形狀', '隨機範圍（壽命、速度、大小、旋轉、顏色）', [many(s => {
    Object.assign(s.main, { startLifetime: between(1, 3), startSpeed: between(0.5, 2), startSize: between(0.02, 0.1), startRotation: between(-90, 90) });
    s.main.startColor = { ...solid(rgba(1, 0.2, 0.2)), mode: 'TwoColors', colorMin: rgba(0.2, 0.2, 1) };
    s.sizeOverLifetime = growing({ ...curve(smoothKeys([[0, 0.5], [1, 1]])), mode: 'TwoCurves', curveMin: linearKeys(1, 0) });
  })], [1, 60, 120], { random: true, camera: oblique });

  motionCases(add, one, many, TILES, oblique);
  const RING = png(64, 64, (x, y) => { const r = Math.hypot(x - 28, y - 30); return [255, 200, 90, r < 25 && r > 12 ? 255 : r < 26 && r > 11 ? 120 : 0]; });
  sourceCases(add, one, many, LETTER, OBJ, oblique, RING);

  {
    const M = '材質進階', UNLIT = 'Universal Render Pipeline/Particles/' as const, wall = (edit: (s: ParticleSystemConfig) => void = () => {}) => one(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Cube' }); axes3(s, 20, 35, 10); s.main.startSize = constant(1.6); Object.assign(s.renderer.material, { surfaceType: 'Opaque', baseMap: LETTER }); edit(s); });
    type Mat = ParticleSystemConfig['renderer']['material'];
    /** A sheet that leans through the wall. */
    const sheet = (m: Partial<Mat>, edit: (s: ParticleSystemConfig) => void = () => {}) => one(s => { s.renderer.alignment = 'World'; axes3(s, 65, 0, 0); s.main.startSize = constant(3.4); Object.assign(s.renderer.material, { baseMap: LETTER, renderFace: 'Both' }, m); edit(s); });
    add('soft', M, 'Soft Particles', [wall(), sheet({ softParticles: true })], [1]);
    add('soft-late', M, 'Soft Particles，讀不到深度', [wall(), sheet({ softParticles: true })], [1], { late: true });
    for (const mode of BLEND_MODES) add(`soft-${mode.toLowerCase()}`, M, `Soft Particles 0.2 到 0.7，${mode}`, [wall(), sheet({ softParticles: true, softNear: 0.2, softFar: 0.7, blendingMode: mode, baseMap: RAMP })], [1]);
    add('camera-fade', M, 'Camera Fading 5.2 到 6.6', [sheet({ cameraFading: true, cameraNear: 5.2, cameraFar: 6.6 })], [1]);
    add('camera-fade-multiply', M, 'Camera Fading，Multiply', [sheet({ cameraFading: true, cameraNear: 5.2, cameraFar: 6.6, blendingMode: 'Multiply', baseMap: RAMP })], [1]);
    add('camera-fade-soft', M, 'Camera Fading 與 Soft Particles、Additive', [wall(), sheet({ cameraFading: true, cameraNear: 4.8, cameraFar: 6, softParticles: true, blendingMode: 'Additive' })], [1]);
    add('fade-mesh', M, 'Camera Fading，Mesh', [one(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Cube' }); axes3(s, 20, 35, 10); Object.assign(s.renderer.material, { cameraFading: true, cameraNear: 4, cameraFar: 7, baseMap: LETTER }); s.main.startSize = constant(1.5); })], [1]);
    for (const [id, m] of [['', {}], ['-strong', { distortionStrength: 3, distortionBlend: 0 }], ['-blend', { distortionBlend: 0.9 }], ['-additive', { blendingMode: 'Additive', distortionStrength: 2 }], ['-premultiply', { blendingMode: 'Premultiply', distortionStrength: 2 }], ['-multiply', { blendingMode: 'Multiply', distortionStrength: 2 }]] as [string, Partial<Mat>][])
      add(`distortion${id}`, M, `Distortion ${JSON.stringify(m)}`, [wall(), one(s => { s.transform.position = xyz(0, 1.5, -1.6); s.main.startSize = constant(2); s.main.startRotation = constant(20); Object.assign(s.renderer.material, { distortion: true, normalMap: BUMPS, baseMap: RAMP }, m); })], [1]);
    for (const shader of ['Simple Lit', 'Lit'] as const) {
      const L = shader === 'Lit' ? 'lit' : 'simple', lit = (edit: (s: ParticleSystemConfig) => void, m: Partial<Mat> = {}) => one(s => { s.main.startRotation = constant(20); Object.assign(s.renderer.material, { shader: UNLIT + shader, baseMap: LETTER, specularHighlights: true }, m); edit(s); });
      const body = (m: Partial<Mat> = {}) => lit(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Cylinder' }); axes3(s, 20, 35, 50); s.main.startSize = constant(1.5); }, { baseMap: '', baseColor: rgba(0.8, 0.5, 0.3), ...m });
      const cube = (m: Partial<Mat>, mesh = 'builtin:Cube') => { const s = body(m); s.renderer.mesh = mesh; return s; };
      add(`${L}-normal-obj`, M, `${shader}，自訂 OBJ，Normal Map`, [cube({ normalMap: BUMPS, surfaceType: 'Opaque' }, OBJ)], [1]);
      add(`${L}-scaled`, M, `${shader}，OBJ，不等比縮放`, [lit(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: OBJ }); axes3(s, 20, 35, 50); s.transform.scale = xyz(1.5, 0.7, 1.2); s.main.startSize = constant(1.5); }, { surfaceType: 'Opaque', renderFace: 'Both' })], [1], slanted);
      add(`${L}-flip`, M, `${shader}，OBJ，Flip X`, [lit(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: OBJ, flip: xyz(1, 0, 0) }); axes3(s, 20, 35, 50); s.main.startSize = constant(1.5); }, { surfaceType: 'Opaque', renderFace: 'Both' })], [1], slanted);
      add(`${L}-normal-flip`, M, `${shader}，自訂 OBJ，Normal Map、Flip、縮放`, [lit(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: OBJ, flip: xyz(1, 0, 0) }); axes3(s, 20, 35, 50); s.transform.scale = xyz(1.5, 0.7, 1.2); s.main.startSize = constant(1.5); }, { surfaceType: 'Opaque', renderFace: 'Both', normalMap: BUMPS })], [1], slanted);
      for (const mode of ['Alpha', 'Multiply'] as const) add(`${L}-soft-${mode.toLowerCase()}`, M, `${shader}，Soft Particles 與 Camera Fading，${mode}`, [wall(), sheet({ shader: `${UNLIT}${shader}` as const, softParticles: true, cameraFading: true, cameraNear: 4.5, cameraFar: 7, blendingMode: mode, baseMap: RAMP, smoothness: 0.3 })], [1]);
      add(`${L}-size`, M, `${shader}，3D 大小，Normal Direction 0.5`, [lit(s => { size3(s, 3, 1.2); s.renderer.normalDirection = 0.5; })], [1], slanted);
      for (const mode of ['Stretch', 'HorizontalBillboard', 'VerticalBillboard'] as const) add(`${L}-${mode.toLowerCase()}-scaled`, M, `${shader}，${mode}，不等比縮放`, [lit(s => { Object.assign(s.renderer, { renderMode: mode, normalDirection: 0.5, lengthScale: 1.5 }); s.main.startSpeed = constant(1); s.transform.rotation = xyz(-30, 60, 0); s.transform.scale = xyz(1.5, 0.7, 1.2); s.main.startSize = constant(1.6); })], [1], slanted);
      for (const d of [1, 0.6, 0]) add(`${L}-billboard-${d * 10}`, M, `${shader}，Normal Direction ${d}`, [lit(s => { s.renderer.normalDirection = d; })], [1], slanted);
      for (const mode of ['Stretch', 'HorizontalBillboard', 'VerticalBillboard'] as const) add(`${L}-${mode.toLowerCase()}`, M, `${shader}，${mode}，Normal Direction 0.5`, [lit(s => { Object.assign(s.renderer, { renderMode: mode, normalDirection: 0.5, lengthScale: 1.5 }); s.main.startSpeed = constant(1); s.transform.rotation = xyz(-30, 60, 0); s.main.startSize = constant(1.6); })], [1], slanted);
      for (const a of ALIGNMENTS) add(`${L}-align-${a.toLowerCase()}`, M, `${shader}，Alignment ${a}，不等比縮放`, [lit(s => { Object.assign(s.renderer, { alignment: a, normalDirection: 0.5 }); axes3(s, 20, 35, 50); s.transform.scale = xyz(1.5, 0.7, 1.2); s.transform.rotation = xyz(-30, 60, 0); s.main.startSpeed = constant(1); s.main.startSize = constant(1.6); }, { renderFace: 'Both' })], [1], slanted);
      for (const v of [0, 0.5, 0.95]) add(`${L}-smooth-${v * 100}`, M, `${shader}，圓柱，Smoothness ${v}`, [body({ surfaceType: 'Opaque', smoothness: v })], [1]);
      add(`${L}-mesh-scaled`, M, `${shader}，OBJ，不等比縮放、Flip`, [lit(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: OBJ, flip: xyz(1, 0, 0) }); axes3(s, 20, 35, 50); s.transform.scale = xyz(1.5, 0.7, 1.2); s.main.startSize = constant(1.5); }, { surfaceType: 'Opaque', renderFace: 'Both' })], [1], slanted);
      add(`${L}-mesh-size`, M, `${shader}，圓柱，3D 大小`, [lit(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Cylinder' }); axes3(s, 20, 35, 50); Object.assign(s.main, { startSize3D: true, startSize: constant(2.5), startSizeY: constant(1), startSizeZ: constant(0.8) }); }, { surfaceType: 'Opaque' })], [1]);
      add(`${L}-normal`, M, `${shader}，Normal Map`, [lit(() => {}, { baseMap: '', normalMap: BUMPS })], [1]);
      for (const [id, x, y] of [['y', 0, 1], ['xy', 1, 1]] as const) add(`${L}-normal-flip-${id}`, M, `${shader}，Normal Map，Flip ${id}`, [lit(s => { s.renderer.flip.x = x; s.renderer.flip.y = y; }, { baseMap: '', normalMap: BUMPS })], [1]);
      add(`${L}-normal-scale`, M, `${shader}，Normal Map 0.4，左右翻轉`, [lit(s => { s.renderer.flip.x = 1; }, { baseMap: '', normalMap: BUMPS, normalScale: 0.4 })], [1]);
      add(`${L}-normal-mesh`, M, `${shader}，方塊，Normal Map`, [cube({ normalMap: BUMPS, surfaceType: 'Opaque', baseColor: rgba(1, 1, 1) })], [1]);
      add(`${L}-map`, M, `${shader}，${shader === 'Lit' ? 'Metallic' : 'Specular'} Map`, [body({ specularMap: GLOSS, surfaceType: 'Opaque', smoothness: 0.8 })], [1]);
      add(`${L}-emission`, M, `${shader}，Emission`, [body({ surfaceType: 'Opaque', emission: true, emissionMap: LETTER, emissionColor: rgba(0.4, 0.8, 1), emissionIntensity: 0.5 })], [1]);
      for (const mode of BLEND_MODES) add(`${L}-${mode.toLowerCase()}`, M, `${shader}，${mode}`, [body({ blendingMode: mode, baseColor: rgba(0.8, 0.5, 0.3, 0.5), smoothness: 0.7 })], [1]);
      add(`${L}-back`, M, `${shader}，看到背面`, [lit(s => { axes3(s, 0, 150, 20); s.renderer.alignment = 'World'; }, { renderFace: 'Both' })], [1], slanted);
      add(`${L}-color`, M, `${shader}，粒子顏色 Overlay、Alpha Clipping`, [lit(s => { s.main.startColor = solid(rgba(0.9, 0.3, 0.5)); }, { colorMode: 'Overlay', baseMap: RAMP, alphaClipping: true, threshold: 0.4 })], [1]);
      if (shader === 'Lit') { add('lit-metal', M, 'Lit，Metallic 0.8', [body({ surfaceType: 'Opaque', metallic: 0.8, smoothness: 0.6 })], [1]); for (const mode of ['Alpha', 'Additive'] as const) add(`lit-preserve-${mode.toLowerCase()}`, M, `Lit，${mode}，關閉 Preserve Specular`, [body({ blendingMode: mode, baseColor: rgba(0.8, 0.5, 0.3, 0.5), preserveSpecular: false, smoothness: 0.7 })], [1]); }
      else { add('simple-spec', M, 'Simple Lit，Specular Color', [body({ surfaceType: 'Opaque', specularColor: rgba(0.2, 0.9, 0.4), smoothness: 0.3 })], [1]); add('simple-nospec', M, 'Simple Lit，關閉 Specular Highlights', [body({ surfaceType: 'Opaque', specularHighlights: false })], [1]); }
      add(`${L}-trail`, M, `${shader}，拖尾`, [one(s => { s.main.startSpeed = constant(2); s.main.startSize = constant(0.6); s.transform.rotation = xyz(-30, 60, 0); s.main.gravityModifier = constant(0.2); s.trails.enabled = true; Object.assign(s.renderer.trailMaterial, { shader: UNLIT + shader, baseMap: '' }); })], [40]);
    }
  }

  {
    const lattice = Array.from({ length: 81 }, (_, i) => ((i * 7919 + 13) * 104729 % 1009) / 1009), smooth = (t: number) => t * t * (3 - 2 * t), at = (x: number, y: number) => lattice[(y & 7) * 8 + (x & 7)];
    const NOISE = png(64, 64, (x, y) => { const X = x >> 3, Y = y >> 3, u = smooth((x & 7) / 8), v = smooth((y & 7) / 8), n = Math.round(255 * ((at(X, Y) * (1 - u) + at(X + 1, Y) * u) * (1 - v) + (at(X, Y + 1) * (1 - u) + at(X + 1, Y + 1) * u) * v)); return [n, n, n, 255]; });
    const own = shaderCases(add, one, () => one(s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Cube' }); axes3(s, 20, 35, 10); s.main.startSize = constant(1.6); Object.assign(s.renderer.material, { surfaceType: 'Opaque', baseMap: LETTER }); }), { LETTER, BUSY, FINE, RAMP, BUMPS, NOISE, SIX }, oblique, views.roll);
    spriteCases(add, one, png, { LETTER, RAMP, RING, TILES, BUMPS, OBJ }, oblique, own);
    viewCases(add, one, { LETTER, RAMP, BUMPS, OBJ }, own);
  }

  for (const [name, make] of Object.entries(PRESETS)) {
    const e = make();
    // A handful of rockets decides where all the sparks are, so distributions say nothing; the sub-* cases cover it.
    if (e.name === 'Fireworks') continue;
    add(`preset-${e.name.toLowerCase().replace(/\W+/g, '-')}`, '範例', name, e.systems, e.name === 'Explosion' ? [6, 24, 72] : [90, 240], { random: true, camera: { position: { x: 0, y: 1.4, z: -6 }, target: { x: 0, y: 1.4, z: 0 } } });
  }
  return out;
}
/** Filled in by the page and the exporter, which can read external/. */
export const PIXELFX_CASES = ['fire/campfire', 'ice/frost-nova', 'explosions/big-explosion', 'melee/hammer-smash', 'weather/storm'];
export const pixelfxCases = (id: string, make: () => ParticleSystemConfig): BenchCase[] => ['prefab', 'particle'].map(kind => {
  const s = make();
  Object.assign(s.main, { useAutoRandomSeed: false, randomSeed: SEED });
  return {
    id: `pixelfx-${kind}-${id.replace('/', '-')}`, group: 'PixelFX', title: `${id}（Unity 端用${kind === 'prefab' ? '原 prefab' : '粒子系統'}）`, systems: [s], steps: [7, 21, 45],
    camera: { position: { x: 0, y: 3, z: -13 }, target: { x: 0, y: 3, z: 0 } }, background: '#3a4048', random: false, play: false, prefab: kind === 'prefab' ? id : '', move: STILL,
  };
});
