import * as THREE from 'three';

/** What Unity gave its shaders of the light that comes from everywhere (Surroundings.cs); everything is linear. */
export interface Surroundings { sh: number[]; sky: Tint; equator: Tint; ground: Tint; gloss: Tint; /** See Surroundings.cs; '' for nothing. */ cube: string; cubeSize: number; /** The main light with its temperature, and the way to it; missing in older recordings. */ sun?: Tint; sunAt?: Tint; mode: string; fog: boolean; probes: boolean }
interface Tint { x: number; y: number; z: number; w: number }

/** Bytes that a cube of this size has, down to its smallest level. */
export const cubeBytes = (size: number) => { let n = 0; for (let s = size; s >= 1; s >>= 1) n += s * s * 36; return n; };
function cubeOf(data?: string, size = 1): THREE.CubeTexture {
  const raw = data ? Uint8Array.from(atob(data), c => c.charCodeAt(0)) : new Uint8Array(cubeBytes(size)), half = new Uint16Array(raw.buffer);
  const levels: THREE.DataTexture[][] = [];
  let from = 0;
  for (let n = size; n >= 1; n >>= 1) {
    levels.push(Array.from({ length: 6 }, (_, side) => {
      const out = new Uint16Array(n * n * 4);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const at = from + (y * n * 6 + side * n + x) * 3, to = (y * n + x) * 4; for (let k = 0; k < 3; k++) out[to + k] = half[at + k]; out[to + 3] = 0x3c00; }
      return new THREE.DataTexture(out, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    }));
    from += n * n * 18;
  }
  const t = new THREE.CubeTexture(levels[0] as unknown as HTMLImageElement[]);
  Object.assign(t, { format: THREE.RGBAFormat, type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, flipY: false });
  t.mipmaps = levels.slice(1).map(image => ({ image })) as unknown as typeof t.mipmaps;
  t.needsUpdate = true;
  return t;
}

/**
 * What materials need to know of the scene around them. The uniforms are shared, so setting them here is enough.
 * Light and surroundings belong to the scene in Unity too: they are not part of an effect.
 */
export const sceneUniforms = {
  uSceneDepth: { value: null as THREE.Texture | null }, uSceneColor: { value: null as THREE.Texture | null }, uScreen: { value: new THREE.Vector2(1, 1) },
  uNearFar: { value: new THREE.Vector2(0.1, 500) }, uParallel: { value: false },
  /** Towards the light, in Unity's axes; colours are linear. */
  uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uLightColor: { value: new THREE.Color(1, 1, 1) }, uAmbient: { value: new THREE.Color(0, 0, 0) },
  /** The ambient light by direction: unity_SHAr, SHAg, SHAb, SHBr, SHBg, SHBb and SHC. */
  uSH: { value: Array.from({ length: 7 }, () => new THREE.Vector4()) },
  /** What there is to be mirrored. */
  uMirror: { value: cubeOf() },
};

export type Plain = '' | 'grey' | 'black';
/** What transparent things cannot read, because URP was not asked for it or makes it too late, and which plain picture they get instead. Measured: a grey one, or a black one if it has been there before. */
export const sceneMissing: { depth: Plain; opaque: Plain } = { depth: '', opaque: '' };
const GREY = ((128 / 255 + 0.055) / 1.055) ** 2.4;
const plainScene = (v: number[], format: THREE.PixelFormat) => { const t = new THREE.DataTexture(new Float32Array(Array(256).fill(v).flat()), 16, 16, format, THREE.FloatType); t.needsUpdate = true; return t; };
// The depth here counts the other way round.
const NO_DEPTH = { grey: plainScene([1 - GREY], THREE.RedFormat), black: plainScene([1], THREE.RedFormat) }, NO_COLOR = { grey: plainScene([GREY, GREY, GREY, 128 / 255], THREE.RGBAFormat), black: plainScene([0, 0, 0, 0], THREE.RGBAFormat) };

export type AnyCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

export interface Lighting { rotation: { x: number; y: number }; color: string; intensity: number; ambient: string }
/** The directional light of a new scene in Unity, and its flat ambient colour. */
export const DEFAULT_LIGHT: Lighting = { rotation: { x: 50, y: -30 }, color: '#ffffff', intensity: 1, ambient: '#363a42' };
/** The colours by their names in shaders; what is mirrored on average last. */
export const ambientColors = { sky: [0, 0, 0, 1], equator: [0, 0, 0, 1], ground: [0, 0, 0, 1], gloss: [0, 0, 0, 1] };
export function setLighting(l: Lighting, around?: Surroundings) {
  const x = l.rotation.x * Math.PI / 180, y = l.rotation.y * Math.PI / 180;
  sceneUniforms.uLightDir.value.set(-Math.sin(y) * Math.cos(x), Math.sin(x), -Math.cos(y) * Math.cos(x));
  sceneUniforms.uLightColor.value.set(l.color).multiplyScalar(l.intensity);
  if (around?.sun && around.sunAt) { sceneUniforms.uLightColor.value.setRGB(around.sun.x, around.sun.y, around.sun.z, THREE.LinearSRGBColorSpace); sceneUniforms.uLightDir.value.set(around.sunAt.x, around.sunAt.y, around.sunAt.z); }
  const a = sceneUniforms.uAmbient.value.set(l.ambient), flat = [a.r, a.g, a.b, 1];
  const sh = around?.sh ?? [0, 0, 0, a.r, 0, 0, 0, a.g, 0, 0, 0, a.b, ...Array(15).fill(0), 1];
  sceneUniforms.uSH.value.forEach((v, i) => v.fromArray(sh, i * 4));
  // For what has no direction: the mean.
  if (around) a.setRGB(Math.max(0, sh[3]), Math.max(0, sh[7]), Math.max(0, sh[11]), THREE.LinearSRGBColorSpace);
  for (const k of ['sky', 'equator', 'ground', 'gloss'] as const) { const c = around?.[k]; ambientColors[k] = c ? [c.x, c.y, c.z, c.w] : flat; }
  sceneUniforms.uMirror.value.dispose();
  sceneUniforms.uMirror.value = cubeOf(around?.cube, around?.cube ? around.cubeSize : 1);
}
setLighting(DEFAULT_LIGHT);

/** Renders a scene as URP does: opaque things first, then a copy of them for the transparent ones that ask for it. */
export class ScenePass {
  private full = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
  /** At half the size, like the Opaque Downsampling that URP starts with. */
  private half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private quad = new THREE.Scene();
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tScene: { value: this.full.texture } },
      vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tScene; in vec2 vUv; out vec4 fragColor; void main() { fragColor = texture(tScene, vUv); }',
    })));
  }

  /** `ghosts` are not to be seen, but what is opaque in them still counts for the depth that others read. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: AnyCamera, target: THREE.WebGLRenderTarget, ghosts: readonly THREE.Object3D[] = []) {
    for (const g of ghosts) g.visible = false;
    sceneUniforms.uScreen.value.set(target.width, target.height);
    sceneUniforms.uNearFar.value.set(camera.near, camera.far);
    sceneUniforms.uParallel.value = camera instanceof THREE.OrthographicCamera;
    const see: THREE.Object3D[] = [];
    let asked = false;
    scene.traverseVisible((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m?.transparent) return;
      see.push(o);
      asked ||= !!m.userData.needsScene;
    });
    if (asked) {
      if (this.full.width !== target.width || this.full.height !== target.height) {
        this.full.setSize(target.width, target.height);
        this.half.setSize(Math.max(1, target.width >> 1), Math.max(1, target.height >> 1));
      }
      sceneUniforms.uSceneDepth.value = sceneUniforms.uSceneColor.value = null;
      for (const o of see) o.visible = false;
      renderer.setRenderTarget(this.full);
      renderer.render(scene, camera);
      for (const o of see) o.visible = true;
      renderer.setRenderTarget(this.half);
      renderer.render(this.quad, this.flat);
      if (ghosts.length) {
        const clear: THREE.Object3D[] = [];
        for (const g of ghosts) { g.visible = true; g.traverseVisible(o => { if (((o as THREE.Mesh).material as THREE.Material | undefined)?.transparent) clear.push(o); }); }
        for (const o of [...see, ...clear]) o.visible = false;
        renderer.setRenderTarget(this.full);
        renderer.render(scene, camera);
        for (const o of [...see, ...clear]) o.visible = true;
        for (const g of ghosts) g.visible = false;
      }
      sceneUniforms.uSceneDepth.value = sceneMissing.depth ? NO_DEPTH[sceneMissing.depth] : this.full.depthTexture;
      sceneUniforms.uSceneColor.value = sceneMissing.opaque ? NO_COLOR[sceneMissing.opaque] : this.half.texture;
    }
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
  }
}
