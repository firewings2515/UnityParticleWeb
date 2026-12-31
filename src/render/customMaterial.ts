import { getMesh, meshesOf } from '../core/meshes';
import * as THREE from 'three';
import { VERTEX_STREAMS, type MaterialConfig, type ParticleSystemConfig, type VertexStream } from '../core/types';
import { propertyOf, loaded, renderQueue, shaderResult, type Result } from '../shader/registry';
import { renderState } from '../shader/shaderlab';
import type { Translated } from '../shader/translate';
import { LIBRARY } from '../shader/library';
import { createParticleMaterial, trailShader, vertexShader } from './particleMaterial';
import { ambientColors, sceneMissing, sceneUniforms, type AnyCamera } from './scenePass';
import { getTexture } from './textures';
import { lookOf } from '../core/textureRef';

/** What each stream puts into the vertices, number by number (measured, docs/BENCH.md). */
const PARTS: Record<VertexStream, string[]> = {
  Position: [], Normal: [], Tangent: [], Color: [], UV: ['vUv.x', 'vUv.y'], UV2: ['vUvNext.x', 'vUvNext.y'], UV3: ['hz_third().x', 'hz_third().y'], UV4: ['hz_fourth().x', 'hz_fourth().y'],
  AnimBlend: ['vBlend'], AnimFrame: ['iLife.z'], Center: ['iPosBlend.x', 'iPosBlend.y', 'iPosBlend.z'], VertexID: ['hz_vertex()'],
  SizeX: ['iMisc.x'], SizeXY: ['iMisc.x', 'iExtra.x'], SizeXYZ: ['iMisc.x', 'iExtra.x', 'iMesh.w'], Rotation: ['iMisc.y'], Rotation3D: ['iExtra.y', 'iExtra.z', 'iMisc.y'],
  Velocity: ['iVelocity.x', 'iVelocity.y', 'iVelocity.z'], Speed: ['length(iVelocity)'], AgePercent: ['iLife.x'], InvStartLifetime: ['iLife.y'],
  StableRandomX: four('iRandom', 1), StableRandomXY: four('iRandom', 2), StableRandomXYZ: four('iRandom', 3), StableRandomXYZW: four('iRandom', 4),
  Custom1X: four('iCustom1', 1), Custom1XY: four('iCustom1', 2), Custom1XYZ: four('iCustom1', 3), Custom1XYZW: four('iCustom1', 4),
  Custom2X: four('iCustom2', 1), Custom2XY: four('iCustom2', 2), Custom2XYZ: four('iCustom2', 3), Custom2XYZW: four('iCustom2', 4),
  RotationSpeed: noted(2, 1), RotationSpeed3D: noted(0, 3), VaryingRandomX: noted(4, 1), VaryingRandomXY: noted(4, 2), VaryingRandomXYZ: noted(4, 3), VaryingRandomXYZW: noted(4, 4),
  NoiseSumX: noted(8, 1), NoiseSumXY: noted(8, 2), NoiseSumXYZ: noted(8, 3), NoiseImpulseX: noted(12, 1), NoiseImpulseXY: noted(12, 2), NoiseImpulseXYZ: noted(12, 3),
  MeshIndex: ['float(which())'], ParticleIndex: noted(3, 1), ColorPackedAsTwoFloats: ['hz_packed().x', 'hz_packed().y'], MeshAxisOfRotation: ['hz_axis().x', 'hz_axis().y', 'hz_axis().z'],
  NextTrailCenter: ['0.0', '0.0', '0.0'], PreviousTrailCenter: ['0.0', '0.0', '0.0'], PercentageAlongTrail: ['0.0'], TrailWidth: ['0.0'],
};
/** What ParticleSim.records has: numbers `from` that place on. */
function noted(from: number, n: number): string[] { return Array.from({ length: n }, (_, k) => `hz_record(${(from + k) >> 2}).${'xyzw'[(from + k) & 3]}`); }
/** Trails carry what their particle has now, and what the line has there. */
const TRAIL_PARTS: Record<VertexStream, string[]> = {
  ...PARTS, UV2: ['0.0', '0.0'], AnimBlend: noted(15, 1), AnimFrame: noted(11, 1), Center: ['tCenter.x', 'tCenter.y', 'tCenter.z'], SizeX: noted(16, 1), SizeXY: noted(16, 2), SizeXYZ: noted(16, 3), Rotation: noted(19, 1), Rotation3D: [...noted(20, 2), ...noted(19, 1)],
  Velocity: noted(24, 3), Speed: ['length(hz_record(6).xyz)'], AgePercent: noted(22, 1), InvStartLifetime: noted(23, 1), StableRandomX: noted(28, 1), StableRandomXY: noted(28, 2), StableRandomXYZ: noted(28, 3), StableRandomXYZW: noted(28, 4),
  Custom1X: noted(32, 1), Custom1XY: noted(32, 2), Custom1XYZ: noted(32, 3), Custom1XYZW: noted(32, 4), Custom2X: noted(36, 1), Custom2XY: noted(36, 2), Custom2XYZ: noted(36, 3), Custom2XYZW: noted(36, 4),
  MeshAxisOfRotation: noted(40, 3), MeshIndex: ['0.0'], NextTrailCenter: ['tNext.x', 'tNext.y', 'tNext.z'], PreviousTrailCenter: ['tPrevious.x', 'tPrevious.y', 'tPrevious.z'], PercentageAlongTrail: ['tLine.x'], TrailWidth: ['tLine.y'],
};
/** Records side by side in one row of their texture. */
export const RECORDS_ACROSS = 100;
const streamsOf = (cfg: ParticleSystemConfig, trail: boolean): VertexStream[] => { const r = cfg.renderer; return trail ? (r.customTrailStreams ? r.trailVertexStreams : TRAIL) : r.customStreams ? r.vertexStreams : TRAIL; };
/** Whether the shader reads ParticleSim.records. */
export const needsRecords = (cfg: ParticleSystemConfig, trail: boolean): boolean => streamsOf(cfg, trail).some(s => (trail ? TRAIL_PARTS : PARTS)[s].some(p => p.includes('hz_record')));
function four(name: string, n: number): string[] { return ['x', 'y', 'z', 'w'].slice(0, n).map(c => `${name}.${c}`); }

/** Which stream lands in which number of which TEXCOORD, as the Inspector lists them: "TEXCOORD0.zw". */
export function layout(streams: readonly VertexStream[]): string[] {
  let at = 0;
  return streams.map(s => {
    const n = VERTEX_STREAMS[s], from = at;
    at += n;
    if (!n) return s.toUpperCase();
    const parts: string[] = [];
    for (let k = from; k < at;) { const set = k >> 2, end = Math.min(at, (set + 1) * 4); parts.push(`TEXCOORD${set}.${'xyzw'.slice(k & 3, ((end - 1) & 3) + 1)}`); k = end; }
    return parts.join('|');
  });
}

function vertexOf(t: Translated, streams: readonly VertexStream[], trail: boolean, instanced: boolean, named: boolean, kept: number): string {
  const has = (s: VertexStream) => streams.includes(s), numbers = streams.flatMap(s => (trail ? TRAIL_PARTS : PARTS)[s]), sets: string[] = [];
  // What is missing in a set of numbers is 0, 0, 0, 1; a set that is missing altogether is the one before it. With none at all everything is 0.
  for (let i = 0; i < 8; i++) sets.push(`hz_uv[${i}] = ${i * 4 < numbers.length ? `vec4(${[0, 1, 2, 3].map(k => numbers[i * 4 + k] ?? (k === 3 ? '1.0' : '0.0')).join(', ')})` : i ? `hz_uv[${i - 1}]` : 'vec4(0.0)'};`);
  // Of a system that does not name what it sends, a mesh brings its further sets along all the same, and behind the second how far the sheet is (measured).
  if (kept) for (let i = 1; i < 4; i++) if (kept & 1 << i) sets[i] = `hz_uv[${i}] = uMode == 4 ? vec4(tileUv(${['', 'iSets.xy', 'iSets.zw', 'iMore.xy'][i]}, iMisc.w), ${i === 1 ? 'vBlend, iLife.z' : '0.0, 1.0'}) : hz_uv[${i - 1}];`;
  const own = (trail ? trailShader : vertexShader).replace(/^out /gm, '').replace('void main()', 'void hz_particle()');
  return `${trail ? '' : `#define OWN_SHADER true\n#define BYTES ${!instanced}\n`}${own}
${trail ? 'in vec3 tCenter, tNext, tPrevious, tLine, tAlong;' : 'in vec4 iCustom1, iCustom2, iRandom;\nin vec3 iLife;\nvec3 hz_axis() { return iMesh.xyz; }'}
${numbers.some(n => n.includes('hz_record')) ? `uniform highp sampler2D uRecords;
vec4 hz_record(int k) { int row = ${trail ? 'int(tLine.z + 0.5)' : 'gl_InstanceID'}; return texelFetch(uRecords, ivec2(row % ${RECORDS_ACROSS} * 11 + k, row / ${RECORDS_ACROSS}), 0); }` : ''}
// Two bytes to a number: one before the point and one after it.
vec2 hz_packed() { vec4 c = floor(vColor * 255.0 + 0.5); return c.rb + c.ga * (0.999 / 255.0); }
float hz_vertex() { return ${trail ? 'float(gl_VertexID)' : 'uMode == 4 ? float(gl_VertexID) : float(gl_InstanceID * 4 + 3 - gl_VertexID)'}; }
// All sets but the first go by the next frame. Only a mesh has more than two; for others Unity leaves in them what there was.
${trail ? 'vec2 hz_third() { return vec2(0.0); }\nvec2 hz_fourth() { return vec2(0.0); }' : 'vec2 hz_third() { return uMode == 4 ? tileUv(iSets.zw, iMisc.w) : vec2(0.0); }\nvec2 hz_fourth() { return uMode == 4 ? tileUv(iMore.xy, iMisc.w) : vec2(0.0); }'}
${t.vertex}
${instanced ? PLACE : ''}
void main() {
  hz_particle();
  hz_position = vec4(vWorld, 1.0);
  hz_normal = ${has('Normal') ? 'vNormal' : 'vec3(0.0, 0.0, 1.0)'};
  // A mesh brings its own along as long as the system does not name what it sends.
  hz_tangent = ${trail ? (has('Tangent') ? 'vec4(tAlong, 1.0)' : 'vec4(1.0, 0.0, 0.0, 1.0)') : `uMode == 4 ? ${named && !has('Tangent') ? 'vec4(1.0, 0.0, 0.0, 1.0)' : `(tangent.w > 1.5 ? ${named ? 'vec4(0.0)' : 'vec4(1.0, 0.0, 0.0, 1.0)'} : vec4(vAlong, tangent.w))`} : ${has('Tangent') ? 'vec4(vTangent, dot(cross(vNormal, vTangent), vBitangent) < 0.0 ? -1.0 : 1.0)' : 'vec4(1.0, 0.0, 0.0, 1.0)'}`};
  hz_color = ${has('Color') ? 'vColor' : 'vec4(1.0)'};
  ${sets.join('\n  ')}
  hz_object = hz_unobject = mat4(1.0);${!trail && !numbers.length ? '\n  if (uMode != 4) hz_position = vec4(0.0); // without any coordinates nothing shows (measured)' : ''}
${instanced ? OWN_SPACE : ''}  hz_run();
  // From Unity's depth, which counts from 1 down to 0.
  gl_Position = vec4(hz_clip4.x, -hz_clip4.y, hz_clip4.w - 2.0 * hz_clip4.z, hz_clip4.w);${trail ? '' : '\n  if (foreign()) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);'}
}`;
}

/** Where a point of the mesh goes, as in particleMaterial.ts, but all in Unity's world. */
const PLACE = `vec3 hz_place(vec3 p) {
  vec3 mirror = vec3(mod(iExtra.w, 2.0) > 0.5 ? -1.0 : 1.0, mod(iExtra.w, 4.0) > 1.5 ? -1.0 : 1.0, mod(iExtra.w, 8.0) > 3.5 ? -1.0 : 1.0);
  vec3 at = (p + FLIP * uPivot) * mirror * vec3(iMisc.x, iExtra.x, iMesh.w);
  if (uEuler) at = turned(at, uAligned ? -1.0 : 1.0);
  else { float a = iMisc.y; at = at * cos(a) + cross(iMesh.xyz, at) * sin(a) + iMesh.xyz * dot(iMesh.xyz, at) * (1.0 - cos(a)); }
  return iPosBlend.xyz + grown(axes(iPosBlend.xyz)) * at;
}`;
const OWN_SPACE = `  if (uMode == 4) {
    vec3 o = hz_place(vec3(0.0));
    mat4 m = mat4(vec4(hz_place(vec3(1.0, 0.0, 0.0)) - o, 0.0), vec4(hz_place(vec3(0.0, 1.0, 0.0)) - o, 0.0), vec4(hz_place(vec3(0.0, 0.0, 1.0)) - o, 0.0), vec4(o, 1.0));
    hz_object = transpose(m); hz_unobject = transpose(inverse(m));
    hz_position = vec4(position, 1.0); hz_normal = normal == vec3(0.0) ? vec3(0.0, 0.0, 1.0) : normal; hz_tangent = vec4(tangent.xyz, min(tangent.w, 1.0));
  }
`;

const magenta = (trail: boolean) => { const m = createParticleMaterial(trail); m.fragmentShader = 'out vec4 fragColor; void main() { fragColor = vec4(1.0, 0.0, 1.0, 1.0); }'; m.side = THREE.DoubleSide; return m; };
const EMPTY = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1);
/** The plain textures that a property may start with. */
const plain = new Map<string, THREE.Texture>();
function plainTexture(name: string): THREE.Texture {
  const known: Record<string, number[]> = { white: [255, 255, 255, 255], black: [0, 0, 0, 0], gray: [128, 128, 128, 128], grey: [128, 128, 128, 128], bump: [128, 128, 255, 255], red: [255, 0, 0, 255], lineargray: [128, 128, 128, 128], lineargrey: [128, 128, 128, 128] };
  const low = name.toLowerCase(), key = low in known ? low : 'gray';
  let t = plain.get(key);
  if (!t) { t = new THREE.DataTexture(new Uint8Array(known[key]), 1, 1); t.colorSpace = key === 'bump' || key.startsWith('linear') ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.needsUpdate = true; plain.set(key, t); }
  return t;
}

EMPTY.needsUpdate = true;
let grey: THREE.CubeTexture | null = null;
/** For a cube that is not given. Measured: always grey, whatever the shader asks for. */
function plainCube(): THREE.CubeTexture {
  if (!grey) { const side = plainTexture('gray'); grey = new THREE.CubeTexture(Array(6).fill(side)); grey.colorSpace = side.colorSpace; grey.generateMipmaps = false; grey.minFilter = THREE.LinearFilter; grey.needsUpdate = true; }
  return grey;
}

/** A colour of the material as the shader gets it. Above 1 Unity goes by a plain power (measured, docs/BENCH.md). */
export const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : v < 1 ? ((v + 0.055) / 1.055) ** 2.4 : v ** 2.2);

const FACTORS: THREE.BlendingDstFactor[] = [THREE.ZeroFactor, THREE.OneFactor, THREE.DstColorFactor, THREE.SrcColorFactor, THREE.OneMinusDstColorFactor, THREE.SrcAlphaFactor, THREE.OneMinusSrcColorFactor, THREE.DstAlphaFactor, THREE.OneMinusDstAlphaFactor, THREE.SrcAlphaSaturateFactor as unknown as THREE.BlendingDstFactor, THREE.OneMinusSrcAlphaFactor];
const EQUATIONS = [THREE.AddEquation, THREE.SubtractEquation, THREE.ReverseSubtractEquation, THREE.MinEquation, THREE.MaxEquation];
const DEPTHS = [THREE.AlwaysDepth, THREE.NeverDepth, THREE.LessDepth, THREE.EqualDepth, THREE.LessEqualDepth, THREE.GreaterDepth, THREE.NotEqualDepth, THREE.GreaterEqualDepth, THREE.AlwaysDepth];
const SIDES = [THREE.DoubleSide, THREE.BackSide, THREE.FrontSide];

/** What is mirrored, by the names it has in shaders. */
const AROUND = ['unity_SpecCube0', 'unity_SpecCube1', '_GlossyEnvironmentCubeMap'];
/** A variable that scripts set for all shaders at once (Globals.cs): one, four or sixteen numbers, none for a texture. */
export interface Global { name: string; value: number[] }
let globals = new Map<string, number[]>();
export const setGlobals = (list: readonly Global[] = []) => { globals = new Map(list.filter(g => g.value.length).map(g => [g.name, g.value])); };
/** What a shader reads that neither its material nor this project sets: only a script can have. */
export const outside = (m: MaterialConfig): string[] => {
  const { ok } = shaderResult(m), props = new Set(loaded(m.shader)?.shader?.props.map(p => p.name));
  return [...new Set((ok?.passes ?? []).flatMap(p => p.uniforms.map(u => u.name)))].filter(n => !props.has(n) && !props.has(n.replace(/_(ST|TexelSize|HDR)$/, '')) && !new RegExp(`\\b${n}\\b`).test(LIBRARY) && !/^_Camera(Depth|Opaque)Texture/.test(n) && !AROUND.includes(n));
};
interface Made { result: Result; pass: number; streams: string }
const TRAIL: VertexStream[] = ['Position', 'Normal', 'Color', 'UV'];

/** How often a material draws its particles. One that cannot be used does so once, in magenta. */
export const passCount = (m: MaterialConfig): number => { const { ok } = shaderResult(m); return ok ? ok.passes.length : 1; };

/** The material for one pass of a shader of the effect's own: the one there is if nothing about it has changed. */
export function customMaterial(now: THREE.ShaderMaterial, m: MaterialConfig, cfg: ParticleSystemConfig, trail: boolean, pass = 0): THREE.ShaderMaterial {
  const own = !trail && !cfg.renderer.customStreams && cfg.renderer.renderMode === 'Mesh' ? meshesOf(cfg.renderer).map(getMesh) : [], kept = own.reduce((all, m) => all | (m.uvs2 ? 2 : 0) | (m.uvs3 ? 4 : 0) | (m.uvs4 ? 8 : 0), 0);
  const result = shaderResult(m), list = streamsOf(cfg, trail), instanced = !trail && cfg.renderer.enableGPUInstancing, streams = `${list.join(' ')} ${instanced} ${cfg.renderer.customStreams} ${kept}`, made = now.userData.made as Made | undefined;
  const t = result.ok?.passes[pass];
  if (made && made.result === result && made.pass === pass && made.streams === streams) return now;
  now.dispose();
  const mat = t ? createParticleMaterial(trail) : magenta(trail);
  if (t) {
    mat.vertexShader = vertexOf(t, list, trail, instanced && t.instanced, cfg.renderer.customStreams, kept);
    mat.fragmentShader = t.fragment;
    mat.uniforms.uRecords = { value: null };
    for (const u of t.uniforms) mat.uniforms[u.glsl] = { value: u.kind === 'texture' ? EMPTY : u.kind === 'cube' ? plainCube() : u.kind === 'matrix' ? new Array(16).fill(0) : u.kind === 'vector' ? new Array(u.n).fill(0) : 0 };
  }
  mat.name = m.shader;
  mat.userData.made = { result, pass, streams } satisfies Made;
  return mat;
}
/** Whether it was made for a shader of the effect's own. */
export const wasCustom = (mat: THREE.ShaderMaterial) => !!mat.userData.made;

/** What shaders read as _Time when an effect starts. */
export const clock = { start: 0 };
/** Puts the values of the material into its uniforms, and its render state in place.
 *  `sheet`, the texture of the sprites, takes the place of the main one: that marked as such, else _MainTex (measured, docs/BENCH.md). */
export function syncCustom(mat: THREE.ShaderMaterial, m: MaterialConfig, time: number, sheet = '') {
  time += clock.start;
  const { result, pass } = mat.userData.made as Made, shader = loaded(m.shader)?.shader, t = result.ok?.passes[pass];
  mat.userData.needsScene = !!t?.needsScene;
  mat.transparent = renderQueue(m) > 2500;
  if (!t || !shader) { mat.depthWrite = !mat.transparent; mat.blending = THREE.NoBlending; return; }
  const u = mat.uniforms, props = new Map(shader.props.map(p => [p.name, p])), main = sheet && (shader.props.find(p => p.attributes.includes('MainTexture'))?.name ?? '_MainTex');
  const textureOf = (p: (typeof shader.props)[number]) => { const at = propertyOf(m, p); return p.name === main ? { ...at, texture: sheet, linear: false } : at; };
  const set = (glsl: string, kind: string, v: number[]) => {
    const to = u[glsl];
    if (kind === 'vector') to.value = [...v, 0, 0, 0, 0].slice(0, (to.value as number[]).length); else if (kind !== 'matrix') to.value = v[0] ?? 0;
  };
  for (const { name, glsl, kind } of t.uniforms) {
    const p = props.get(name);
    if (kind === 'cube' && AROUND.includes(name)) { u[glsl].value = sceneUniforms.uMirror.value; continue; }
    if (kind === 'cube') { const at = p && textureOf(p); u[glsl].value = at?.texture && lookOf(at.texture).cube ? getTexture(at.texture, at.linear) : plainCube(); continue; }
    if (kind === 'texture') {
      if (name === '_CameraDepthTexture') u[glsl].value = sceneUniforms.uSceneDepth.value;
      else if (name === '_CameraOpaqueTexture') u[glsl].value = sceneUniforms.uSceneColor.value;
      else { const at = p && textureOf(p); u[glsl].value = at?.texture && !lookOf(at.texture).cube ? getTexture(at.texture, at.linear) : plainTexture(typeof p?.value === 'string' ? p.value : ''); }
      continue;
    }
    if (p) {
      const { value } = propertyOf(m, p), gamma = p.attributes.includes('Gamma');
      set(glsl, kind, p.kind === 'Color' ? [...value, 1, 1, 1].slice(0, 4).map((v, i) => (i < 3 && !p.attributes.includes('HDR') ? linear(v) : v)) : gamma ? value.map(linear) : value);
      continue;
    }
    const part = /^(\w+)_(ST|TexelSize|HDR)$/.exec(name), tex = part && props.get(part[1]);
    if (tex && part[2] === 'ST') set(glsl, kind, propertyOf(m, tex).value);
    // How bright ones are packed: these never are.
    else if (tex && part[2] === 'HDR') set(glsl, kind, [1, 1, 0, 0]);
    else if (tex) {
      const at = textureOf(tex), all = at.texture ? getTexture(at.texture, at.linear).image as { width?: number; height?: number } | { width?: number; height?: number }[] | undefined : undefined, i = Array.isArray(all) ? all[0] : all, w = i?.width || 1, h = i?.height || 1;
      set(glsl, kind, [1 / w, 1 / h, w, h]);
    }
    else { const v = globals.get(name); if (kind === 'matrix') u[glsl].value = v?.length === 16 ? v : new Array(16).fill(0); else set(glsl, kind, v ?? []); }
  }
  const has = (name: string, v: number[]) => setOwn(u, name, v);
  has('_Time', [time / 20, time, time * 2, time * 3]);
  has('_SinTime', [8, 4, 2, 1].map(k => Math.sin(time / k))); has('_CosTime', [8, 4, 2, 1].map(k => Math.cos(time / k)));
  has('_TimeParameters', [time, Math.sin(time), Math.cos(time), 0]); has('_LastTimeParameters', [time - 1 / 60, Math.sin(time - 1 / 60), Math.cos(time - 1 / 60), 0]);
  has('unity_DeltaTime', [1 / 60, 60, 1 / 60, 60]);

  const s = renderState(t.pass, name => { const p = props.get(name); return p ? propertyOf(m, p).value[0] : 0; });
  mat.blending = s.blend || s.op ? THREE.CustomBlending : THREE.NoBlending;
  const [a, b, c, d] = (s.blend ?? [1, 0, 1, 0]).map(k => FACTORS[k] ?? THREE.OneFactor);
  mat.blendSrc = a as THREE.BlendingSrcFactor; mat.blendDst = b; mat.blendSrcAlpha = c as THREE.BlendingSrcFactor; mat.blendDstAlpha = d;
  mat.blendEquation = EQUATIONS[s.op] ?? THREE.AddEquation;
  mat.depthWrite = s.zWrite; mat.depthFunc = DEPTHS[s.zTest] ?? THREE.LessEqualDepth; mat.colorWrite = s.colorMask;
  mat.polygonOffset = s.offset[0] !== 0 || s.offset[1] !== 0; mat.polygonOffsetFactor = s.offset[0]; mat.polygonOffsetUnits = s.offset[1];
  const side = SIDES[s.cull] ?? THREE.FrontSide;
  if (mat.side !== side) { mat.side = side; mat.needsUpdate = true; }
}

const v = new THREE.Matrix4(), p = new THREE.Matrix4(), vp = new THREE.Matrix4(), t = new THREE.Matrix4();
/** three.js looks along -z of a right-handed world, Unity's world is left-handed. */
const TURN = new THREE.Matrix4().makeScale(1, 1, -1);
/** Clip space as Unity has it on Direct3D: depth goes from w at the near plane to 0, and y points down, because it draws into textures upside down. */
const CLIP = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -0.5, 0.5, 0, 0, 0, 1);
/** Sets what Unity does by itself; a shader that writes to it works on a copy (Writer.uniform). */
function setOwn(u: THREE.ShaderMaterial['uniforms'], name: string, v: number[]) { for (const k of [`h${name}`, `w_h${name}`]) if (u[k]) u[k].value = v; }
/** What depends on the camera; called right before drawing. */
export function syncCamera(mat: THREE.ShaderMaterial, camera: AnyCamera) {
  if (!mat.userData.made) return;
  const u = mat.uniforms, put = (name: string, m: THREE.Matrix4) => setOwn(u, name, t.copy(m).transpose().toArray());
  const has = (name: string, x: number[]) => setOwn(u, name, x);
  v.copy(camera.matrixWorldInverse).multiply(TURN); p.copy(CLIP).multiply(camera.projectionMatrix); vp.copy(p).multiply(v);
  put('UNITY_MATRIX_V', v); put('UNITY_MATRIX_P', p); put('UNITY_MATRIX_VP', vp);
  put('UNITY_MATRIX_I_V', v.clone().invert()); put('UNITY_MATRIX_I_P', p.clone().invert()); put('UNITY_MATRIX_I_VP', vp.clone().invert());
  // These go by OpenGL's depth, and one of them looks along z.
  put('unity_CameraProjection', camera.projectionMatrix); put('unity_CameraInvProjection', camera.projectionMatrixInverse);
  if (u.hunity_CameraToWorld || u.hunity_WorldToCamera) { const look = TURN.clone().multiply(camera.matrixWorld).multiply(TURN); put('unity_CameraToWorld', look); put('unity_WorldToCamera', look.invert()); }
  const at = camera.matrixWorld.elements, { near, far } = camera, { x: w, y: h } = sceneUniforms.uScreen.value, x = far / near - 1;
  has('_WorldSpaceCameraPos', [at[12], at[13], -at[14]]);
  has('_ProjectionParams', [-1, near, far, 1 / far]); has('_ScreenParams', [w, h, 1 + 1 / w, 1 + 1 / h]); has('_ScaledScreenParams', [w, h, 1 + 1 / w, 1 + 1 / h]);
  has('_ZBufferParams', [x, 1, x / far, 1 / far]); has('unity_OrthoParams', camera instanceof THREE.OrthographicCamera ? [camera.right / camera.zoom, camera.top / camera.zoom, 0, 1] : [0, 0, 0, 0]);
  const { uLightDir: d, uLightColor: c, uSH, uMirror } = sceneUniforms;
  // Mirrored as a whole, by the scale of the system (measured).
  const grown = u.uScale?.value as THREE.Vector3 | undefined;
  has('unity_WorldTransformParams', [0, 0, 0, grown && grown.x * grown.y * grown.z < 0 ? -1 : 1]);
  has('_MainLightPosition', [d.value.x, d.value.y, d.value.z, 0]); has('_MainLightColor', [c.value.r, c.value.g, c.value.b, 1]);
  has('unity_AmbientSky', ambientColors.sky); has('unity_AmbientEquator', ambientColors.equator); has('unity_AmbientGround', ambientColors.ground); has('_GlossyEnvironmentColor', ambientColors.gloss);
  ['unity_SHAr', 'unity_SHAg', 'unity_SHAb', 'unity_SHBr', 'unity_SHBg', 'unity_SHBb', 'unity_SHC'].forEach((name, i) => has(name, uSH.value[i].toArray()));
  for (const name of AROUND) if (u[`h${name}`]) u[`h${name}`].value = uMirror.value;
  for (const [name, tex] of [['_CameraDepthTexture', sceneUniforms.uSceneDepth.value], ['_CameraOpaqueTexture', sceneUniforms.uSceneColor.value]] as const) if (u[`h${name}`]) u[`h${name}`].value = tex;
  const size = (x: number, y: number) => [1 / x, 1 / y, x, y];
  has('_CameraDepthTexture_TexelSize', sceneMissing.depth ? size(4, 4) : size(w, h)); has('_CameraOpaqueTexture_TexelSize', sceneMissing.opaque ? size(4, 4) : size(Math.max(1, w >> 1), Math.max(1, h >> 1)));
  mat.uniformsNeedUpdate = true;
}
