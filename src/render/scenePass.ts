import * as THREE from 'three';

/**
 * What materials need to know of the scene around them. The uniforms are shared, so setting them here is enough.
 * Light and surroundings belong to the scene in Unity too: they are not part of an effect.
 */
export const sceneUniforms = {
  uSceneDepth: { value: null as THREE.Texture | null }, uSceneColor: { value: null as THREE.Texture | null }, uScreen: { value: new THREE.Vector2(1, 1) },
  uNearFar: { value: new THREE.Vector2(0.1, 500) }, uParallel: { value: false },
  /** Towards the light, in Unity's axes; colours are linear. */
  uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uLightColor: { value: new THREE.Color(1, 1, 1) }, uAmbient: { value: new THREE.Color(0, 0, 0) },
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
export function setLighting(l: Lighting) {
  const x = l.rotation.x * Math.PI / 180, y = l.rotation.y * Math.PI / 180;
  sceneUniforms.uLightDir.value.set(-Math.sin(y) * Math.cos(x), Math.sin(x), -Math.cos(y) * Math.cos(x));
  sceneUniforms.uLightColor.value.set(l.color).multiplyScalar(l.intensity);
  sceneUniforms.uAmbient.value.set(l.ambient);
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
