import * as THREE from 'three';
import { VERTEX_STREAMS, type MaterialConfig, type ParticleSystemConfig, type VertexStream } from '../core/types';
import { propertyOf, loaded, renderQueue, shaderResult, type Result } from '../shader/registry';
import { renderState } from '../shader/shaderlab';
import type { Translated } from '../shader/translate';
import { createParticleMaterial, trailShader, vertexShader } from './particleMaterial';
import { sceneUniforms } from './scenePass';
import { getTexture } from './textures';

/** What each stream puts into the vertices, number by number (measured, docs/BENCH.md). */
const PARTS: Record<VertexStream, string[]> = {
  Position: [], Normal: [], Tangent: [], Color: [], UV: ['vUv.x', 'vUv.y'], UV2: ['vUvNext.x', 'vUvNext.y'], UV3: ['0.0', '0.0'], UV4: ['0.0', '0.0'],
  AnimBlend: ['vBlend'], AnimFrame: ['iLife.z'], Center: ['iPosBlend.x', 'iPosBlend.y', 'iPosBlend.z'], VertexID: ['hz_vertex()'],
  SizeX: ['iMisc.x'], SizeXY: ['iMisc.x', 'iExtra.x'], SizeXYZ: ['iMisc.x', 'iExtra.x', 'iMesh.w'], Rotation: ['iMisc.y'], Rotation3D: ['iExtra.y', 'iExtra.z', 'iMisc.y'],
  Velocity: ['iVelocity.x', 'iVelocity.y', 'iVelocity.z'], Speed: ['length(iVelocity)'], AgePercent: ['iLife.x'], InvStartLifetime: ['iLife.y'],
  StableRandomX: four('iRandom', 1), StableRandomXY: four('iRandom', 2), StableRandomXYZ: four('iRandom', 3), StableRandomXYZW: four('iRandom', 4),
  Custom1X: four('iCustom1', 1), Custom1XY: four('iCustom1', 2), Custom1XYZ: four('iCustom1', 3), Custom1XYZW: four('iCustom1', 4),
  Custom2X: four('iCustom2', 1), Custom2XY: four('iCustom2', 2), Custom2XYZ: four('iCustom2', 3), Custom2XYZW: four('iCustom2', 4),
};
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

function vertexOf(t: Translated, streams: readonly VertexStream[], trail: boolean): string {
  const has = (s: VertexStream) => streams.includes(s), numbers = streams.flatMap(s => PARTS[s]), sets: string[] = [];
  // What is missing in a set of numbers is 0, 0, 0, 1; a set that is missing altogether is the one before it.
  for (let i = 0; i < 4; i++) sets.push(`hz_uv[${i}] = ${i * 4 < numbers.length ? `vec4(${[0, 1, 2, 3].map(k => numbers[i * 4 + k] ?? (k === 3 ? '1.0' : '0.0')).join(', ')})` : i ? `hz_uv[${i - 1}]` : 'vec4(0.0, 0.0, 0.0, 1.0)'};`);
  const own = (trail ? trailShader : vertexShader).replace(/^out /gm, '').replace('void main()', 'void hz_particle()');
  return `${own}
${trail ? '' : 'in vec4 iCustom1, iCustom2, iRandom;\nin vec3 iLife;'}
float hz_vertex() { return ${trail ? 'float(gl_VertexID)' : 'uMode == 4 ? float(gl_VertexID) : float(gl_InstanceID * 4 + 3 - gl_VertexID)'}; }
${t.vertex}
void main() {
  hz_particle();
  hz_position = vec4(vWorld, 1.0);
  hz_normal = ${has('Normal') ? 'vNormal' : 'vec3(0.0, 0.0, 1.0)'};
  // A mesh brings its own along in any case.
  hz_tangent = ${trail ? 'vec4(1.0, 0.0, 0.0, 1.0)' : `uMode == 4 ? vec4(vAlong, tangent.w) : ${has('Tangent') ? 'vec4(vAlong, -1.0)' : 'vec4(1.0, 0.0, 0.0, 1.0)'}`};
  hz_color = ${has('Color') ? 'vColor' : 'vec4(1.0)'};
  ${sets.join('\n  ')}
  hz_run();
  // From Unity's depth, which counts from 1 down to 0.
  gl_Position = vec4(hz_clip4.xy, hz_clip4.w - 2.0 * hz_clip4.z, hz_clip4.w);
}`;
}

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

/** A colour of the material as the shader gets it. Above 1 Unity goes by a plain power (measured, docs/BENCH.md). */
export const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : v < 1 ? ((v + 0.055) / 1.055) ** 2.4 : v ** 2.2);

const FACTORS: THREE.BlendingDstFactor[] = [THREE.ZeroFactor, THREE.OneFactor, THREE.DstColorFactor, THREE.SrcColorFactor, THREE.OneMinusDstColorFactor, THREE.SrcAlphaFactor, THREE.OneMinusSrcColorFactor, THREE.DstAlphaFactor, THREE.OneMinusDstAlphaFactor, THREE.SrcAlphaSaturateFactor as unknown as THREE.BlendingDstFactor, THREE.OneMinusSrcAlphaFactor];
const EQUATIONS = [THREE.AddEquation, THREE.SubtractEquation, THREE.ReverseSubtractEquation, THREE.MinEquation, THREE.MaxEquation];
const DEPTHS = [THREE.AlwaysDepth, THREE.NeverDepth, THREE.LessDepth, THREE.EqualDepth, THREE.LessEqualDepth, THREE.GreaterDepth, THREE.NotEqualDepth, THREE.GreaterEqualDepth, THREE.AlwaysDepth];
const SIDES = [THREE.DoubleSide, THREE.BackSide, THREE.FrontSide];

interface Made { result: Result; streams: string; trail: boolean }
const TRAIL: VertexStream[] = ['Position', 'Normal', 'Color', 'UV'];

/** The material for a shader of the effect's own: the one there is if nothing about it has changed. */
export function customMaterial(now: THREE.ShaderMaterial, m: MaterialConfig, cfg: ParticleSystemConfig, trail: boolean): THREE.ShaderMaterial {
  const result = shaderResult(m), list = trail || !cfg.renderer.customStreams ? TRAIL : cfg.renderer.vertexStreams, streams = list.join(' '), made = now.userData.made as Made | undefined;
  if (made && made.result === result && made.streams === streams) return now;
  now.dispose();
  const mat = result.ok ? createParticleMaterial(trail) : magenta(trail);
  if (result.ok) {
    mat.vertexShader = vertexOf(result.ok, list, trail);
    mat.fragmentShader = result.ok.fragment;
    for (const u of result.ok.uniforms) mat.uniforms[u.glsl] = { value: u.kind === 'texture' ? EMPTY : u.kind === 'matrix' ? new Array(16).fill(0) : u.kind === 'vector' ? new Array(u.n).fill(0) : 0 };
  }
  mat.name = m.shader;
  mat.userData.made = { result, streams, trail } satisfies Made;
  return mat;
}
/** Whether it was made for a shader of the effect's own. */
export const wasCustom = (mat: THREE.ShaderMaterial) => !!mat.userData.made;

/** Puts the values of the material into its uniforms, and its render state in place. */
export function syncCustom(mat: THREE.ShaderMaterial, m: MaterialConfig, time: number) {
  const { result } = mat.userData.made as Made, shader = loaded(m.shader)?.shader;
  mat.userData.needsScene = !!result.ok?.needsScene;
  mat.transparent = renderQueue(m) > 2500;
  if (!result.ok || !shader) { mat.depthWrite = !mat.transparent; mat.blending = THREE.NoBlending; return; }
  const u = mat.uniforms, props = new Map(shader.props.map(p => [p.name, p]));
  const set = (glsl: string, kind: string, v: number[]) => {
    const to = u[glsl];
    if (kind === 'vector') to.value = [...v, 0, 0, 0, 0].slice(0, (to.value as number[]).length); else if (kind !== 'matrix') to.value = v[0] ?? 0;
  };
  for (const { name, glsl, kind } of result.ok.uniforms) {
    const p = props.get(name);
    if (kind === 'texture') {
      if (name === '_CameraDepthTexture') u[glsl].value = sceneUniforms.uSceneDepth.value;
      else if (name === '_CameraOpaqueTexture') u[glsl].value = sceneUniforms.uSceneColor.value;
      else { const at = p && propertyOf(m, p); u[glsl].value = at?.texture ? getTexture(at.texture, at.linear) : plainTexture(typeof p?.value === 'string' ? p.value : ''); }
      continue;
    }
    if (p) {
      const { value } = propertyOf(m, p), gamma = p.attributes.includes('Gamma');
      set(glsl, kind, p.kind === 'Color' ? [...value, 1, 1, 1].slice(0, 4).map((v, i) => (i < 3 && !p.attributes.includes('HDR') ? linear(v) : v)) : gamma ? value.map(linear) : value);
      continue;
    }
    const part = /^(\w+)_(ST|TexelSize)$/.exec(name), tex = part && props.get(part[1]);
    if (tex && part[2] === 'ST') set(glsl, kind, propertyOf(m, tex).value);
    else if (tex) {
      const at = propertyOf(m, tex), i = at.texture ? getTexture(at.texture, at.linear).image as { width?: number; height?: number } | undefined : undefined, w = i?.width || 1, h = i?.height || 1;
      set(glsl, kind, [1 / w, 1 / h, w, h]);
    }
  }
  const has = (name: string, v: number[]) => { const k = `h${name}`; if (u[k]) u[k].value = v; };
  has('_Time', [time / 20, time, time * 2, time * 3]);
  has('_SinTime', [8, 4, 2, 1].map(k => Math.sin(time / k))); has('_CosTime', [8, 4, 2, 1].map(k => Math.cos(time / k)));
  has('_TimeParameters', [time, Math.sin(time), Math.cos(time), 0]); has('_LastTimeParameters', [time - 1 / 60, Math.sin(time - 1 / 60), Math.cos(time - 1 / 60), 0]);
  has('unity_DeltaTime', [1 / 60, 60, 1 / 60, 60]);

  const s = renderState(result.ok.pass, name => { const p = props.get(name); return p ? propertyOf(m, p).value[0] : 0; });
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
/** Unity's depth on Direct3D: from w at the near plane to 0. */
const DEPTH = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -0.5, 0.5, 0, 0, 0, 1);
/** What depends on the camera; called right before drawing. */
export function syncCamera(mat: THREE.ShaderMaterial, camera: THREE.PerspectiveCamera) {
  if (!mat.userData.made) return;
  const u = mat.uniforms, put = (name: string, m: THREE.Matrix4) => { const k = `h${name}`; if (u[k]) u[k].value = t.copy(m).transpose().toArray(); };
  const has = (name: string, x: number[]) => { const k = `h${name}`; if (u[k]) u[k].value = x; };
  v.copy(camera.matrixWorldInverse).multiply(TURN); p.copy(DEPTH).multiply(camera.projectionMatrix); vp.copy(p).multiply(v);
  put('UNITY_MATRIX_V', v); put('UNITY_MATRIX_P', p); put('UNITY_MATRIX_VP', vp);
  put('UNITY_MATRIX_I_V', v.clone().invert()); put('UNITY_MATRIX_I_P', p.clone().invert()); put('UNITY_MATRIX_I_VP', vp.clone().invert());
  const at = camera.matrixWorld.elements, { near, far } = camera, { x: w, y: h } = sceneUniforms.uScreen.value, x = far / near - 1;
  has('_WorldSpaceCameraPos', [at[12], at[13], -at[14]]);
  has('_ProjectionParams', [1, near, far, 1 / far]); has('_ScreenParams', [w, h, 1 + 1 / w, 1 + 1 / h]); has('_ScaledScreenParams', [w, h, 1 + 1 / w, 1 + 1 / h]);
  has('_ZBufferParams', [x, 1, x / far, 1 / far]); has('unity_OrthoParams', [0, 0, 0, 0]);
  const { uLightDir: d, uLightColor: c, uAmbient: a } = sceneUniforms, ambient = [a.value.r, a.value.g, a.value.b, 1];
  has('_MainLightPosition', [d.value.x, d.value.y, d.value.z, 0]); has('_MainLightColor', [c.value.r, c.value.g, c.value.b, 1]);
  has('unity_AmbientSky', ambient); has('unity_AmbientEquator', ambient); has('unity_AmbientGround', ambient);
  for (const [name, tex] of [['_CameraDepthTexture', sceneUniforms.uSceneDepth.value], ['_CameraOpaqueTexture', sceneUniforms.uSceneColor.value]] as const) if (u[`h${name}`]) u[`h${name}`].value = tex;
  mat.uniformsNeedUpdate = true;
}
