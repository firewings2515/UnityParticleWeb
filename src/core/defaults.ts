import { IMAGE_REF } from './textureRef';
import {
  ALIGNMENTS, CUSTOM_MODES, DEFAULT_STREAMS, VERTEX_STREAMS, BLEND_MODES, CLIP_CHANNELS, COLOR_MODES, CURVE_MODES, FIELD_SHAPES, FILE_VERSION, GRADIENT_MODES, MESH_SHAPE_TYPES, NOISE_QUALITIES, MESH_DISTRIBUTIONS, RENDER_MODES, RING_BUFFER_MODES, SCALING_MODES, SHADERS, SHAPE_TYPES, SORT_MODES, SOURCE_KINDS, SPREAD_MODES, SPRITE_MESH_TYPES, MASK_INTERACTIONS, PLAYBACKS, MOTIONS, STOP_ACTIONS, SUB_EMITTER_TYPES, TRIGGER_SHAPES, TRAIL_TEXTURE_MODES,
} from './types';
import { BUILTIN_MESHES, OBJ_REF } from './meshes';
import { getModel, MODEL_REF } from './model';
import { isCustom, propertiesOf, setShaders } from '../shader/registry';
import type { AnimatorState, CustomDataStream, MaterialProperty, ShaderFile, SheetSprite, VertexStream, Burst, Color, EffectFile, ForceField, TriggerCollider, Gradient, Keyframe, MaterialConfig, MinMaxCurve, MinMaxGradient, ParticleSystemConfig, Plane, Range, SourceConfig, SubEmitter } from './types';

export const key = (time: number, value: number, inTangent: number | null = 0, outTangent: number | null = inTangent): Keyframe =>
  ({ time, value, inTangent, outTangent, weightedMode: 0, inWeight: 1 / 3, outWeight: 1 / 3 });

export const linearKeys = (a: number, b: number) => [key(0, a, b - a), key(1, b, b - a)];

/** Smooth tangents through (time, value) points. */
export function smoothKeys(points: [number, number][]): Keyframe[] {
  const keys = points.map(([t, v]) => key(t, v));
  for (let i = 0; i < keys.length; i++) autoTangent(keys, i);
  return keys;
}

export function autoTangent(keys: Keyframe[], i: number) {
  const a = keys[Math.max(0, i - 1)], b = keys[Math.min(keys.length - 1, i + 1)];
  const m = b.time > a.time ? (b.value - a.value) / (b.time - a.time) : 0;
  keys[i].inTangent = keys[i].outTangent = m;
}

export const constant = (v: number): MinMaxCurve => ({
  mode: 'Constant', constantMin: 0, constantMax: v, curveMultiplier: v || 1, curveMin: linearKeys(0, 0), curveMax: linearKeys(1, 1),
});
export const between = (a: number, b: number): MinMaxCurve => ({ ...constant(b), mode: 'TwoConstants', constantMin: a });
export const curve = (keys: Keyframe[], multiplier = 1): MinMaxCurve => ({
  ...constant(multiplier), mode: 'Curve', curveMultiplier: multiplier, curveMax: keys,
});

export const rgba = (r: number, g: number, b: number, a = 1): Color => ({ r, g, b, a });
export const gradient = (colors: [number, number, number, number][], alphas: [number, number][]): Gradient => ({
  mode: 'Blend',
  colorKeys: colors.map(([time, r, g, b]) => ({ time, r, g, b })),
  alphaKeys: alphas.map(([time, alpha]) => ({ time, alpha })),
});
const white = () => gradient([[0, 1, 1, 1], [1, 1, 1, 1]], [[0, 1], [1, 1]]);
export const solid = (c: Color): MinMaxGradient => ({
  mode: 'Color', colorMin: rgba(1, 1, 1), colorMax: c, gradientMin: white(), gradientMax: white(),
});
export const over = (g: Gradient): MinMaxGradient => ({ ...solid(rgba(1, 1, 1)), mode: 'Gradient', gradientMax: g });

export const defaultBurst = (): Burst => ({ time: 0, count: constant(30), cycleCount: 1, repeatInterval: 0.01, probability: 1 });

const unit = (): Range => ({ min: 0, max: 1 });

export const defaultPlane = (): Plane => ({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } });
export const defaultCollider = (): TriggerCollider => ({ shape: 'Sphere', position: { x: 0, y: 1, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } });
export const defaultField = (): ForceField => ({
  position: { x: 0, y: 1, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, shape: 'Sphere', startRange: 0, endRange: 2, length: 1, directionX: constant(0), directionY: constant(0), directionZ: constant(0),
  gravity: constant(0.1), gravityFocus: 0, rotationSpeed: constant(0), rotationAttraction: constant(0), drag: constant(0), multiplyDragByParticleSize: true, multiplyDragByParticleVelocity: true,
});
export const defaultSubEmitter = (target = ''): SubEmitter => ({ target, type: 'Birth', probability: 1, inheritColor: false, inheritSize: false, inheritRotation: false, inheritLifetime: false, inheritDuration: false });
const defaultMaterial = (baseMap: string): MaterialConfig => ({
  shader: 'Universal Render Pipeline/Particles/Unlit', properties: [], keywords: [], surfaceType: 'Transparent', blendingMode: 'Alpha', renderFace: 'Front', alphaClipping: false, threshold: 0.5, colorMode: 'Multiply',
  baseMap, baseColor: rgba(1, 1, 1), emission: false, emissionMap: '', emissionColor: rgba(1, 1, 1), emissionIntensity: 0, flipbookBlending: false,
  normalMap: '', normalScale: 1, specularMap: '', metallic: 0, smoothness: 0.5, specularColor: rgba(1, 1, 1), specularHighlights: false, preserveSpecular: true,
  softParticles: false, softNear: 0, softFar: 1, cameraFading: false, cameraNear: 1, cameraFar: 2, distortion: false, distortionStrength: 1, distortionBlend: 0.5, hueShift: 0, intensity: 1, queueOffset: 0,
});

const defaultSource = (): SourceConfig => ({
  kind: 'None', visible: true, mesh: 'builtin:Sphere', color: rgba(0.6, 0.65, 0.75), baseMap: '', sprite: 'builtin:Default-Particle', meshType: 'FullRect', pixelsPerUnit: 100, pivot: { x: 0.5, y: 0.5 }, flipX: false, flipY: false, sortingLayer: 'Default', sortingOrder: 0, maskInteraction: 'None',
  alphaCutoff: 0.2, customRange: false, frontLayer: 'Default', frontOrder: 0, backLayer: 'Default', backOrder: 0,
  model: '', clip: '', clipSpeed: 1, clipOffset: 0, clipLoop: true, playback: 'Clip', states: [], shapeWeights: [],
});
export const defaultSprite = (name = 'Sprite 1'): SheetSprite => ({ name, x: 0, y: 0, width: 64, height: 64, pivot: { x: 0.5, y: 0.5 } });
export const defaultState = (name = 'State', clip = ''): AnimatorState => ({ name, motion: 'Clip', clip, loop: true, speed: 1, blend: 0, motions: [], next: '', exitTime: 0.75, duration: 0.25, fixedDuration: true, offset: 0 });

const defaultStream = (): CustomDataStream => ({ customMode: 'Disabled', components: 4, x: constant(0), y: constant(0), z: constant(0), w: constant(0), color: solid(rgba(1, 1, 1)) });

/** Matches what GameObject > Effects > Particle System creates. */
export function defaultSystem(name = 'Particle System'): ParticleSystemConfig {
  return {
    name,
    path: '',
    depth: 0,
    particles: true,
    active: true,
    transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: -90, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
    source: defaultSource(),
    main: {
      duration: 5, loop: true, prewarm: false,
      startDelay: constant(0), startLifetime: constant(5), startSpeed: constant(5), startSize: constant(1), startSize3D: false, startSizeY: constant(1), startSizeZ: constant(1),
      startRotation: constant(0), startRotation3D: false, startRotationX: constant(0), startRotationY: constant(0), flipRotation: 0, startColor: solid(rgba(1, 1, 1)), gravityModifier: constant(0),
      simulationSpace: 'Local', simulationSpeed: 1, scalingMode: 'Local', maxParticles: 1000,
      ringBufferMode: 'Disabled', ringBufferLoop: { min: 0, max: 1 }, stopAction: 'None', useUnscaledTime: false, useAutoRandomSeed: true, randomSeed: 0,
    },
    emission: { enabled: true, rateOverTime: constant(10), rateOverDistance: constant(0), bursts: [] },
    shape: {
      enabled: true, shapeType: 'Cone', angle: 25, radius: 1, radiusThickness: 1, arc: 360, arcMode: 'Random', arcSpread: 0, arcSpeed: constant(1), length: 5,
      donutRadius: 0.2, radiusMode: 'Random', radiusSpread: 0, radiusSpeed: constant(1), alignToDirection: false,
      coneEmitFrom: 'Base', boxEmitFrom: 'Volume', mesh: 'builtin:Cube', source: '', sourceMesh: '', sprite: '', spritePixelsPerUnit: 100, spritePivot: { x: 0.5, y: 0.5 }, spriteMeshType: 'FullRect', useMeshMaterialIndex: false, meshMaterialIndex: 0, useMeshColors: true, meshShapeType: 'Vertex', meshSpawnMode: 'Random', normalOffset: 0,
      texture: '', textureClipChannel: 'Alpha', textureClipThreshold: 0, textureColorAffectsParticles: true, textureAlphaAffectsParticles: true, textureBilinearFiltering: false,
      position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 },
      randomDirectionAmount: 0, sphericalDirectionAmount: 0, randomPositionAmount: 0,
    },
    velocityOverLifetime: {
      enabled: false, x: constant(0), y: constant(0), z: constant(0), space: 'Local', orbitalX: constant(0), orbitalY: constant(0), orbitalZ: constant(0),
      orbitalOffsetX: constant(0), orbitalOffsetY: constant(0), orbitalOffsetZ: constant(0), radial: constant(0), speedModifier: constant(1),
    },
    limitVelocityOverLifetime: {
      enabled: false, separateAxes: false, limit: constant(1), limitY: constant(1), limitZ: constant(1), space: 'Local', dampen: 0,
      drag: constant(0), multiplyDragByParticleSize: true, multiplyDragByParticleVelocity: true,
    },
    inheritVelocity: { enabled: false, mode: 'Initial', curve: constant(0) },
    lifetimeByEmitterSpeed: { enabled: false, curve: curve(linearKeys(1, 0.2)), range: unit() },
    forceOverLifetime: { enabled: false, x: constant(0), y: constant(0), z: constant(0), space: 'Local', randomized: false },
    colorOverLifetime: { enabled: false, color: over(white()) },
    colorBySpeed: { enabled: false, color: over(white()), range: unit() },
    sizeOverLifetime: { enabled: false, size: curve(linearKeys(0, 1)), separateAxes: false, y: curve(linearKeys(0, 1)), z: curve(linearKeys(0, 1)) },
    sizeBySpeed: { enabled: false, size: curve(linearKeys(0, 1)), separateAxes: false, y: curve(linearKeys(0, 1)), z: curve(linearKeys(0, 1)), range: unit() },
    rotationOverLifetime: { enabled: false, z: constant(45), separateAxes: false, x: constant(0), y: constant(0) },
    rotationBySpeed: { enabled: false, z: constant(45), separateAxes: false, x: constant(0), y: constant(0), range: unit() },
    noise: {
      enabled: false, separateAxes: false, strength: constant(1), strengthY: constant(1), strengthZ: constant(1), frequency: 0.5, scrollSpeed: constant(0), damping: true,
      octaveCount: 1, octaveMultiplier: 0.5, octaveScale: 2, quality: 'Medium',
      remapEnabled: false, remap: curve(linearKeys(-1, 1)), remapY: curve(linearKeys(-1, 1)), remapZ: curve(linearKeys(-1, 1)),
      positionAmount: constant(1), rotationAmount: constant(0), sizeAmount: constant(0),
    },
    externalForces: { enabled: false, multiplier: 1, fields: [defaultField()] },
    trigger: { enabled: false, colliders: [defaultCollider()], inside: 'Kill', outside: 'Ignore', enter: 'Ignore', exit: 'Ignore', radiusScale: 1 },
    collision: { enabled: false, planes: [defaultPlane()], dampen: constant(0), bounce: constant(1), lifetimeLoss: constant(0), minKillSpeed: 0, maxKillSpeed: 10000, radiusScale: 1 },
    trails: {
      enabled: false, mode: 'Particles', ratio: 1, lifetime: constant(1), minVertexDistance: 0.2, worldSpace: false, dieWithParticles: true, ribbonCount: 1, attachRibbonsToTransform: false,
      textureMode: 'Stretch', textureScale: { x: 1, y: 1 }, sizeAffectsWidth: true, sizeAffectsLifetime: false, inheritParticleColor: true,
      colorOverLifetime: solid(rgba(1, 1, 1)), widthOverTrail: constant(1), colorOverTrail: solid(rgba(1, 1, 1)),
    },
    subEmitters: { enabled: false, items: [] },
    customData: { enabled: false, custom1: defaultStream(), custom2: defaultStream() },
    textureSheetAnimation: {
      enabled: false, sheetMode: 'Grid', spriteSheet: '', pixelsPerUnit: 100, sprites: [], numTilesX: 1, numTilesY: 1, animation: 'WholeSheet', rowMode: 'Random', rowIndex: 0,
      timeMode: 'Lifetime', fps: 30, speedRange: unit(), frameOverTime: curve(linearKeys(0, 1)), startFrame: constant(0), cycleCount: 1,
    },
    renderer: {
      enabled: true, renderMode: 'Billboard', mesh: 'builtin:Cube', moreMeshes: [], meshDistribution: 'UniformRandom', meshWeightings: [1, 1, 1, 1], cameraVelocityScale: 0, velocityScale: 0, lengthScale: 2, sortMode: 'None', sortingLayer: 'Default', sortingOrder: 0, sortingFudge: 0, maskInteraction: 'None',
      alignment: 'View', allowRoll: true, normalDirection: 1, pivot: { x: 0, y: 0, z: 0 }, flip: { x: 0, y: 0, z: 0 }, minParticleSize: 0, maxParticleSize: 0.5,
      enableGPUInstancing: true, applyActiveColorSpace: true, customStreams: false, vertexStreams: [...DEFAULT_STREAMS], customTrailStreams: false, trailVertexStreams: [...DEFAULT_STREAMS], trailMaterial: defaultMaterial(''),
      material: defaultMaterial('builtin:Default-Particle'),
    },
  };
}

/** The modules over lifetime, switched on, the same for every axis. */
export const growing = (size: MinMaxCurve): ParticleSystemConfig['sizeOverLifetime'] => ({ ...defaultSystem().sizeOverLifetime, enabled: true, size });
export const spinning = (z: MinMaxCurve): ParticleSystemConfig['rotationOverLifetime'] => ({ ...defaultSystem().rotationOverLifetime, enabled: true, z });

/** A GameObject with nothing on it, to group others. */
export function emptyNode(name = 'GameObject'): ParticleSystemConfig {
  const s = defaultSystem(name);
  s.particles = false;
  s.transform.rotation.x = 0;
  return s;
}

// ---- Loading untrusted JSON -------------------------------------------------

const KILL = ['Ignore', 'Kill'];
/** What may stand in a field of this name. */
export const ENUMS: Record<string, readonly string[]> = {
  shapeType: SHAPE_TYPES, renderMode: RENDER_MODES, meshDistribution: MESH_DISTRIBUTIONS, sortMode: SORT_MODES, blendingMode: BLEND_MODES, colorMode: COLOR_MODES,
  simulationSpace: ['Local', 'World'], coneEmitFrom: ['Base', 'Volume'], boxEmitFrom: ['Volume', 'Shell', 'Edge'],
  sheetMode: ['Grid', 'Sprites'], maskInteraction: MASK_INTERACTIONS, animation: ['WholeSheet', 'SingleRow'], rowMode: ['Custom', 'Random'], timeMode: ['Lifetime', 'Speed', 'FPS'], space: ['Local', 'World'], quality: NOISE_QUALITIES, ringBufferMode: RING_BUFFER_MODES, stopAction: STOP_ACTIONS, textureMode: TRAIL_TEXTURE_MODES,
  surfaceType: ['Opaque', 'Transparent'], renderFace: ['Front', 'Back', 'Both'],
  meshShapeType: MESH_SHAPE_TYPES, meshSpawnMode: ['Random', 'Loop', 'PingPong'], textureClipChannel: CLIP_CHANNELS, shape: FIELD_SHAPES, inside: KILL, outside: KILL, enter: KILL, exit: KILL,
  arcMode: SPREAD_MODES, radiusMode: SPREAD_MODES, alignment: ALIGNMENTS, customMode: CUSTOM_MODES, scalingMode: SCALING_MODES, kind: SOURCE_KINDS, spriteMeshType: SPRITE_MESH_TYPES, meshType: SPRITE_MESH_TYPES, playback: PLAYBACKS, motion: MOTIONS,
};
/** Hard limits that keep a bad value from hanging or crashing the page. */
export const LIMITS: Record<string, [number, number]> = {
  duration: [0.05, 1000], maxParticles: [0, 50000], simulationSpeed: [0, 100], numTilesX: [1, 64], numTilesY: [1, 64],
  pixelsPerUnit: [0.01, 1e5], spritePixelsPerUnit: [0.01, 1e5], meshMaterialIndex: [0, 63], clipSpeed: [-100, 100], clipOffset: [-1e4, 1e4], rowIndex: [0, 63], cycleCount: [0, 10000], repeatInterval: [0.01, 1000], probability: [0, 1], flipRotation: [0, 1],
  angle: [0, 90], radius: [0, 10000], radiusThickness: [0, 1], arc: [0, 360], arcSpread: [0, 1], radiusSpread: [0, 1], donutRadius: [0, 10000], length: [0, 10000], threshold: [0, 1],
  randomDirectionAmount: [0, 1], sphericalDirectionAmount: [0, 1], randomPositionAmount: [0, 10000],
  textureClipThreshold: [0, 1], normalOffset: [-1e4, 1e4], startRange: [0, 1e6], endRange: [0, 1e6], gravityFocus: [0, 1], multiplier: [-1e4, 1e4],
  ratio: [0, 1], minVertexDistance: [0.001, 10000], ribbonCount: [1, 1000], radiusScale: [0, 10000], minKillSpeed: [0, 1e6], maxKillSpeed: [0, 1e6],
  dampen: [0, 1], frequency: [0.0001, 1000], octaveCount: [1, 4], octaveMultiplier: [0, 1], octaveScale: [1, 4],
  normalScale: [-100, 100], metallic: [0, 1], smoothness: [0, 1], softNear: [0, 1e6], softFar: [0, 1e6], cameraNear: [0, 1e6], cameraFar: [0, 1e6], distortionStrength: [0, 100], distortionBlend: [0, 1], normalDirection: [0, 1],
  emissionIntensity: [-10, 10], hueShift: [-180, 180], intensity: [0, 8], queueOffset: [-5000, 5000], depth: [0, 31], sortingOrder: [-32768, 32767], frontOrder: [-32768, 32767], backOrder: [-32768, 32767], alphaCutoff: [0, 1], fps: [0, 1000], components: [1, 4], minParticleSize: [0, 1e6], maxParticleSize: [0, 1e6], randomSeed: [0, 0xffffffff],
};
const WHOLE = new Set(['components', 'ribbonCount', 'octaveCount', 'queueOffset', 'sortingOrder', 'frontOrder', 'backOrder', 'depth', 'meshMaterialIndex']);
export const clampField = (name: string, v: number) => {
  const l = LIMITS[name];
  if (WHOLE.has(name)) v = Math.round(v);
  return l ? Math.min(l[1], Math.max(l[0], v)) : v;
};

/** What the last file asked for and did not get, for the user to read. */
let problems: string[] = [];
let place = '';
const problem = (text: string) => { const line = place ? `${place}：${text}` : text; if (problems.length < 100 && !problems.includes(line)) problems.push(line); };
export const loadProblems = (): readonly string[] => problems;
/** Fields of the last file that mean nothing here, or hold another kind of value: most are slips of whoever wrote it by hand. */
let ignored: string[] = [];
const ignore = (text: string) => { const line = place ? `${place}：${text}` : text; if (ignored.length < 100 && !ignored.includes(line)) ignored.push(line); };
export const loadIgnored = (): readonly string[] => ignored;
const kindOf = (v: unknown) => (Array.isArray(v) ? '陣列' : v === null ? 'null' : ({ object: '物件', number: '數字', string: '文字', boolean: 'true／false' } as Record<string, string>)[typeof v] ?? typeof v);
/** Names that Unity has for what is called otherwise here. */
const ALIASES: Record<string, string> = { PerParticle: 'Particles' };
function choice<T extends string>(all: readonly T[], src: unknown, def: T, name: string): T {
  const v = typeof src === 'string' && src in ALIASES ? ALIASES[src] : src;
  if (all.includes(v as T)) return v as T;
  // A field that is not there has its default.
  if (src !== undefined && src !== null && src !== '') problem(`${name}「${String(src).slice(0, 60)}」不支援，改用 ${def}；可用：${all.join('、')}`);
  return def;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const KEY_FIELDS = ['time', 'value', 'inTangent', 'outTangent', 'weightedMode', 'inWeight', 'outWeight'];
/** Says which entries of a list have names that nothing reads, or lack one that they need. */
function told(list: unknown[], names: readonly string[], needed: readonly string[], what: string) {
  for (const e of list) {
    if (!isObj(e)) { ignore(`${what}應該是物件，不是${kindOf(e)}，沒有讀入`); continue; }
    for (const k of Object.keys(e)) if (!names.includes(k)) ignore(`${what}沒有 ${k.slice(0, 60)} 這個欄位；可用：${names.join('、')}`);
    for (const k of needed) if (typeof e[k] !== 'number') ignore(`${what}缺少 ${k}`);
  }
}
function keyList(v: unknown, fallback: Keyframe[]): Keyframe[] {
  if (!Array.isArray(v)) return fallback;
  told(v, KEY_FIELDS, ['time', 'value'], '曲線的點');
  const keys = v.filter(isObj).slice(0, 256).map((k) => ({
    time: num(k.time, 0), value: num(k.value, 0),
    inTangent: k.inTangent === null ? null : num(k.inTangent, 0), outTangent: k.outTangent === null ? null : num(k.outTangent, 0),
    weightedMode: num(k.weightedMode, 0), inWeight: num(k.inWeight, 1 / 3), outWeight: num(k.outWeight, 1 / 3),
  }));
  return keys.length ? keys.sort((a, b) => a.time - b.time) : fallback;
}

function gradientFrom(v: unknown, fallback: Gradient): Gradient {
  if (!isObj(v) || !Array.isArray(v.colorKeys) || !Array.isArray(v.alphaKeys)) { if (v !== undefined) ignore('漸層要同時有 colorKeys 與 alphaKeys，整個漸層沒有讀入'); return fallback; }
  told(v.colorKeys, ['r', 'g', 'b', 'a', 'time'], ['time'], '漸層的 colorKeys '); told(v.alphaKeys, ['alpha', 'time'], ['time', 'alpha'], '漸層的 alphaKeys ');
  const c = v.colorKeys.filter(isObj).slice(0, 8).map((k) => ({ r: num(k.r, 1), g: num(k.g, 1), b: num(k.b, 1), time: num(k.time, 0) }));
  const a = v.alphaKeys.filter(isObj).slice(0, 8).map((k) => ({ alpha: num(k.alpha, 1), time: num(k.time, 0) }));
  if (!c.length || !a.length) return fallback;
  const byTime = (x: { time: number }, y: { time: number }) => x.time - y.time;
  return { mode: v.mode === 'Fixed' ? 'Fixed' : 'Blend', colorKeys: c.sort(byTime), alphaKeys: a.sort(byTime) };
}

/** Copies known fields of the right type over the defaults; ignores the rest. */
function merge(def: unknown, src: unknown, name = ''): unknown {
  if (Array.isArray(def) && src !== undefined && !Array.isArray(src)) ignore(`${name} 應該是陣列，不是${kindOf(src)}，沒有讀入`);
  if (name === 'curveMin' || name === 'curveMax') return keyList(src, def as Keyframe[]);
  if (name === 'gradientMin' || name === 'gradientMax') return gradientFrom(src, def as Gradient);
  if (name === 'shader') return typeof src === 'string' ? src.slice(0, 200) : def;
  if ((name === 'vertexStreams' || name === 'trailVertexStreams') && Array.isArray(src)) for (const s of src) if (typeof s !== 'string' || !Object.hasOwn(VERTEX_STREAMS, s)) ignore(`${name} 沒有「${String(s).slice(0, 60)}」；可用：${Object.keys(VERTEX_STREAMS).join('、')}`);
  if (name === 'properties' && Array.isArray(src)) for (const p of src) if (isObj(p) && p.value !== undefined && !Array.isArray(p.value)) ignore(`材質屬性 ${String(p.name).slice(0, 60)} 的 value 應該是陣列，例如 [0.5]，沒有讀入`);
  if (name === 'vertexStreams' || name === 'trailVertexStreams') return Array.isArray(src) ? [...new Set(src.filter((s): s is VertexStream => typeof s === 'string' && Object.hasOwn(VERTEX_STREAMS, s)))] : def;
  if (name === 'keywords') return Array.isArray(src) ? [...new Set(src.filter((k): k is string => typeof k === 'string' && /^\w{1,200}$/.test(k)))].slice(0, 256) : [];
  if (name === 'properties') return Array.isArray(src) ? src.filter(isObj).filter(p => typeof p.name === 'string' && /^\w{1,200}$/.test(p.name)).slice(0, 1000).map((p): MaterialProperty => ({
    name: p.name as string, value: Array.isArray(p.value) && p.value.length ? p.value.slice(0, 4).map(v => num(v, 0)) : [0], texture: merge('', p.texture, 'baseMap') as string, linear: p.linear === true })) : def;
  if (name === 'bursts') return Array.isArray(src) ? src.slice(0, 64).map((b) => merge(defaultBurst(), b)) : def;
  if (name === 'sprites') return Array.isArray(src) ? src.slice(0, 256).map((p, i) => { const s = merge(defaultSprite(`Sprite ${i + 1}`), p) as SheetSprite, within = (v: number, least: number) => Math.min(16384, Math.max(least, v)); return { ...s, name: s.name.slice(0, 80), x: within(s.x, 0), y: within(s.y, 0), width: within(s.width, 1), height: within(s.height, 1) }; }) : def;
  if (name === 'planes') return Array.isArray(src) ? src.slice(0, 6).map((p) => merge(defaultPlane(), p)) : def;
  // Its shapes are not those of a force field.
  if (name === 'colliders') return Array.isArray(src) ? src.slice(0, 6).map((p) => { const own = isObj(p) ? p : {}, c = merge(defaultCollider(), { ...own, shape: 'Sphere' }) as TriggerCollider; c.shape = choice(TRIGGER_SHAPES, own.shape, 'Sphere', 'Trigger 的 Collider'); return c; }) : def;
  if (name === 'fields') return Array.isArray(src) ? src.slice(0, 8).map((p) => merge(defaultField(), p)) : def;
  if (name === 'items') return Array.isArray(src) ? src.slice(0, 16).map((p) => { const e = merge(defaultSubEmitter(), p) as SubEmitter; e.type = choice(SUB_EMITTER_TYPES, e.type, 'Birth', 'Sub Emitter 的種類'); return e; }) : def;
  if (name === 'states') return Array.isArray(src) ? src.slice(0, 32).map((p, i) => { const s = merge(defaultState(`State ${i + 1}`), isObj(p) ? { ...p, duration: undefined } : p) as AnimatorState, own = isObj(p) ? p : {}; s.speed = clampField('clipSpeed', s.speed); s.exitTime = Math.min(1000, Math.max(0, s.exitTime)); s.duration = Math.min(1000, Math.max(0, num(own.duration, s.duration))); s.offset = Math.min(1, Math.max(0, s.offset)); return s; }) : def;
  if (name === 'motions') return Array.isArray(src) ? src.slice(0, 32).map(p => merge({ clip: '', threshold: 0 }, p, 'motionItem')).map((p, i) => ({ ...(p as Obj), threshold: num((src[i] as Obj | null)?.threshold, 0) })) : def;
  if (name === 'shapeWeights') return Array.isArray(src) ? src.filter(isObj).filter(p => typeof p.name === 'string').slice(0, 1000).map(p => ({ name: p.name, weight: Math.min(1000, Math.max(-1000, num(p.weight, 0))) })) : def;
  if (name === 'mesh') return typeof src === 'string' && (OBJ_REF.test(src) || BUILTIN_MESHES.some((n) => src === `builtin:${n}`)) ? src : (src && problem(`Mesh 無法讀取（${String(src).slice(0, 40)}…），改用 ${String(def)}`), def);
  if (name === 'moreMeshes') return Array.isArray(src) ? src.slice(0, 3).map(m => merge('builtin:Cube', m, 'mesh')) : def;
  if (name === 'meshWeightings') return (def as number[]).map((d, i) => Math.min(1e6, Math.max(0, num(Array.isArray(src) ? src[i] : d, d))));
  if (name === 'model') return typeof src === 'string' && MODEL_REF.test(src) ? src : def;
  if (name === 'baseMap' || name === 'sprite' || name === 'spriteSheet' || name === 'emissionMap' || name === 'texture' || name === 'normalMap' || name === 'specularMap') {
    const ok = typeof src === 'string' && (/^(|builtin:[\w -]+|pixelfx:[\w-]+\/[\w-]+)$/.test(src) || IMAGE_REF.test(src));
    if (!ok && src !== undefined && src !== null) problem(`${name} 的貼圖無法讀取（${String(src).slice(0, 40)}…）`);
    return ok ? src : def;
  }
  if (isObj(def)) {
    const out: Obj = {};
    if (src !== undefined && !isObj(src)) ignore(`${name} 應該是物件，不是${kindOf(src)}，沒有讀入${'constantMax' in def ? `；固定值寫成 { "constantMax": ${typeof src === 'number' ? src : 1} }` : ''}`);
    if (name === 'flip') { const f = isObj(src) ? src : {}; return { x: clampField('probability', num(f.x, 0)), y: clampField('probability', num(f.y, 0)), z: clampField('probability', num(f.z, 0)) }; }
    for (const k of Object.keys(def)) out[k] = isObj(src) && k in src ? merge(def[k], src[k], k) : def[k];
    if (name === 'transform' && isObj(src) && isObj(src.exact)) { const { of, turn } = merge({ of: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 0 } }, src.exact) as NonNullable<ParticleSystemConfig['transform']['exact']>; if (Math.hypot(turn.x, turn.y, turn.z, turn.w) > 0.5) out.exact = { of, turn }; }
    const given = isObj(src) ? src.mode : undefined;
    if (given === undefined && isObj(src)) {
      if ('constantMax' in def && ('curveMax' in src || 'curveMin' in src || 'constantMin' in src)) ignore(`${name} 沒有寫 mode，當成常數；可用：${CURVE_MODES.join('、')}`);
      if ('colorMax' in def && ('gradientMax' in src || 'gradientMin' in src || 'colorMin' in src)) ignore(`${name} 沒有寫 mode，當成單一顏色；可用：${GRADIENT_MODES.join('、')}`);
    }
    if ('constantMax' in def) out.mode = choice(CURVE_MODES, given, 'Constant', `${name} 的曲線模式`);
    if (name === 'inheritVelocity') out.mode = choice(['Initial', 'Current'], given, 'Initial', 'Inherit Velocity 的 Mode');
    if (name === 'trails') out.mode = choice(['Particles', 'Ribbon'], given, 'Particles', 'Trails 的 Mode');
    if ('colorMax' in def) out.mode = choice(GRADIENT_MODES, given, 'Color', `${name} 的顏色模式`);
    if (isObj(src)) for (const k of Object.keys(src)) if (!(k in out) && k !== 'exact') ignore(`${name ? `${name}.` : ''}${k.slice(0, 60)} 不是這裡的欄位，沒有讀入`);
    return out;
  }
  if (src !== undefined && typeof src !== typeof def) ignore(`${name} 應該是${kindOf(def)}，不是${kindOf(src)}，沒有讀入`);
  if (typeof def === 'number') {
    const v = num(src, def as number), kept = clampField(name, v);
    // Rounding is not worth a word.
    if (Math.abs(kept - v) > 1e-3 * Math.max(1, Math.abs(v)) && !(WHOLE.has(name) && Math.abs(kept - v) <= 0.5)) problem(`${name} ${v} 超出網頁的範圍，改用 ${kept}`);
    return kept;
  }
  if (typeof src !== typeof def) return def;
  if (ENUMS[name]) return choice(ENUMS[name], src, def as string, name);
  return src;
}

/** Objects in one effect. The exporter of unity-package goes by the same number. */
export const MAX_NODES = 256;

const TOP = ['format', 'version', 'name', 'sortingLayers', 'systems', 'shaders', 'notes', 'savedModels'];
/** What an export carries for Unity, or beside the effect. */
const CARRIED = ['textures', 'meshes', 'models', 'outlines'];
export function parseEffect(json: string): EffectFile {
  const raw: unknown = JSON.parse(json);
  if (!isObj(raw) || raw.format !== 'unity-particle-web' || !Array.isArray(raw.systems)) throw new Error('這不是 UnityParticleWeb 的特效檔');
  if (num(raw.version, 0) > FILE_VERSION) throw new Error('這個檔案由較新的版本存出，目前版本無法讀取');
  problems = Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === 'string').slice(0, 100).map(n => n.slice(0, 300)) : [];
  place = ''; ignored = [];
  for (const k of Object.keys(raw)) if (!TOP.includes(k) && !CARRIED.includes(k)) ignore(`${k.slice(0, 60)} 不是檔案最外層的欄位，沒有讀入；可用：${TOP.join('、')}`);
  if (raw.systems.length > MAX_NODES) problem(`有 ${raw.systems.length} 個物件，只讀取前 ${MAX_NODES} 個`);
  const systems = raw.systems.slice(0, MAX_NODES).map((s, i) => { place = isObj(s) && typeof s.name === 'string' ? s.name.slice(0, 80) : `物件 ${i + 1}`; 
    // What a node without particles says about them is of no use, and Unity fills it with zeros.
    const { name, path, depth, particles, active, transform, source } = (isObj(s) ? s : {}) as Obj;
    return merge(defaultSystem(), particles === false ? { name, path, depth, particles, active, transform, source } : s) as ParticleSystemConfig; });
  // Up to version 9 the exporter of Unity went by the list alone, which stays when the switch is off. Only its files have notes.
  if (Array.isArray(raw.notes) && num(raw.version, 0) < 10) for (const { name, particles, renderer: r } of systems)
    if (particles && (r.customStreams && !(SHADERS as readonly string[]).includes(r.material.shader) || r.customTrailStreams)) problem(`${name}：這個檔案由舊版 Unity 工具匯出，Custom Vertex Streams 在 Unity 裡可能其實是關閉的，模型的法線與切線會因此不同。請用新版工具重新匯出；確定原本就有開啟時可以忽略`);
  place = '';
  systems.forEach((s, i) => { s.depth = i ? Math.min(s.depth, systems[i - 1].depth + 1) : 0; });
  if (!systems.length) throw new Error('檔案裡沒有任何粒子系統');
  const shaders = shadersFrom(raw.shaders), names = new Set<string>([...SHADERS, ...shaders.map(s => s.name)]);
  // One that is not there cannot be drawn, here or in Unity.
  for (const { name, renderer: r } of systems) for (const m of [r.material, r.trailMaterial]) if (!names.has(m.shader)) { problem(`${name}：檔案裡沒有 shader「${m.shader}」，改用 ${SHADERS[0]}`); m.shader = SHADERS[0]; }
  return { format: 'unity-particle-web', version: FILE_VERSION, name: typeof raw.name === 'string' ? raw.name : 'Effect', sortingLayers: layersFrom(raw.sortingLayers), systems, shaders };
}
/** Shaders and what they include. */
export const MAX_SHADERS = 1024;
function shadersFrom(v: unknown): ShaderFile[] {
  const all = Array.isArray(v) ? v.filter(isObj).filter(s => typeof s.name === 'string' && s.name.trim() !== '' && s.name.length <= 200 && typeof s.source === 'string' && s.source.length <= 4e6) : [];
  if (Array.isArray(v) && v.length > all.length) problem(`有 ${v.length - all.length} 個 shader 檔讀不進來（沒有名稱，或超過 4 MB）`);
  if (all.length > MAX_SHADERS) problem(`有 ${all.length} 個 shader 檔，最多 ${MAX_SHADERS} 個，後面的沒有讀入`);
  const lost = (l: unknown) => Array.isArray(l) ? { lost: l.filter(isObj).filter(x => typeof x.path === 'string').slice(0, 1000).map(x => ({ path: (x.path as string).slice(0, 300), why: x.why === 'unity' || x.why === 'unreadable' ? x.why : 'missing' as const })) } : {};
  return [...new Map(all.slice(0, MAX_SHADERS).map(s => [s.name as string, { name: s.name as string, source: s.source as string, ...(s.kind === 'graph' || s.kind === 'none' ? { kind: s.kind } : {}), ...lost(s.lost) } as ShaderFile])).values()].filter(s => !(SHADERS as readonly string[]).includes(s.name));
}
/** Everything that reads an effect goes by the shaders of the last one given here. */
export const useEffect = (e: EffectFile) => setShaders(e.shaders);
function layersFrom(v: unknown): string[] {
  const names = Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map(x => x.slice(0, 80)))].slice(0, 32) : [];
  return names.includes('Default') ? names : ['Default', ...names];
}

export const makeEffect = (name: string, systems: ParticleSystemConfig[]): EffectFile =>
  ({ format: 'unity-particle-web', version: FILE_VERSION, name, sortingLayers: ['Default'], systems, shaders: [] });

/** Every texture a system uses, '' for none. */
export const materialMaps = ({ particles, source: o, shape, trails, renderer: r, textureSheetAnimation: t }: ParticleSystemConfig): string[] => !particles ? [...(o.kind === 'MeshRenderer' || o.kind === 'SkinnedMeshRenderer' ? [o.baseMap] : []), ...(o.kind === 'SkinnedMeshRenderer' && !o.baseMap ? getModel(o.model)?.meshes.flatMap(m => m.looks.map(l => l.map)) ?? [] : []), ...spriteOf(o)] :
  [...(shape.enabled ? [shape.texture, shape.shapeType === 'Sprite' ? shape.sprite : ''].filter(Boolean) : []), ...sheetOf(t), ...(trails.enabled ? [r.material, r.trailMaterial] : [r.material]).flatMap((m) => (isCustom(m) ? propertiesOf(m).map(p => p.at.texture) : m.shader === 'PixelFX/Sprite' ? [m.baseMap] : [m.baseMap, m.emissionMap, ...dataMaps(m)]))];
/** Those that hold numbers instead of colours. */
export const dataMaps = (m: MaterialConfig): string[] => isCustom(m) ? propertiesOf(m).filter(p => p.at.linear).map(p => p.at.texture).filter(Boolean) : [...(isLit(m) || m.distortion ? [m.normalMap] : []), ...(isLit(m) ? [m.specularMap] : [])].filter(Boolean);
export const isLit = (m: MaterialConfig) => !isCustom(m) && m.shader.endsWith('Lit');
/** The picture that the sprites of a system are on. */
export const sheetOf = (t: ParticleSystemConfig['textureSheetAnimation']) => (t.enabled && t.sheetMode === 'Sprites' && t.sprites.length && t.spriteSheet ? [t.spriteSheet] : []);
const spriteOf = (o: SourceConfig) => ((o.kind === 'SpriteRenderer' || o.kind === 'SpriteMask') && o.sprite ? [o.sprite] : []);
/** The pictures that the simulation itself has to read: of the place where particles are born. */
export const shapeMap = ({ particles, source, shape: s, textureSheetAnimation: t }: ParticleSystemConfig): string[] => (!particles ? spriteOf(source) : [...sheetOf(t), ...(s.enabled ? [s.texture, s.shapeType === 'Sprite' ? s.sprite : ''].filter(Boolean) : [])]);
/** Every mesh a system draws or emits from. */
export const meshes = ({ particles, source: o, shape: s, renderer: r }: ParticleSystemConfig): string[] => !particles ? (o.kind === 'MeshRenderer' ? [o.mesh] : []) : [...(r.renderMode === 'Mesh' ? [r.mesh, ...r.moreMeshes] : []), ...(s.enabled && s.shapeType === 'Mesh' ? [s.mesh] : [])];
