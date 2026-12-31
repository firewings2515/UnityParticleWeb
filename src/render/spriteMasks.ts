import * as THREE from 'three';
import type { MeshData } from '../core/meshes';
import type { ParticleSim } from '../core/simulation';
import { spriteMesh } from '../core/surface';
import type { ParticleSystemConfig } from '../core/types';
import { getTexture } from './textures';

type Node = { cfg: ParticleSystemConfig; sim: ParticleSim };
export type MaskInteraction = ParticleSystemConfig['renderer']['maskInteraction'];

/** Where something stands in the drawing order: what is smaller comes first. */
export interface Place { layer: number; order: number; queue: number; far: number; kind: number; index: number; /** Whether it is the trails of a system. */ trail?: boolean; /** Of its material, see TieOrder.cs of unity-package. */ tie?: number }
/** Among what is equal otherwise: Sprite Renderers, particles, Sprite Masks (measured, docs/BENCH.md). */
export const Kind = { Sprite: 0, Particles: 1, Mask: 2 };
export const comparePlaces = (a: Place, b: Place) => a.layer - b.layer || a.order - b.order || a.queue - b.queue || b.far - a.far || a.kind - b.kind || +!!a.trail - +!!b.trail || (a.tie ?? 0) - (b.tie ?? 0) || a.index - b.index;
/** Whether only the materials and the list decide between two. */
export const tied = (a: Place, b: Place) => comparePlaces({ ...a, trail: false, tie: 0, index: 0 }, { ...b, trail: false, tie: 0, index: 0 }) === 0;

/** The Sprite Masks that count for something at a place. With a Custom Range a mask starts and ends like something drawn at its back and at its front. */
export function maskFinder<T extends Node>(nodes: readonly T[], layerOf: (name: string) => number, far: (sim: ParticleSim) => number): (at: Place) => T[] {
  const all = nodes.flatMap((node, index) => {
    const { cfg: { particles, source: s }, sim } = node;
    if (particles || s.kind !== 'SpriteMask' || !s.visible || !s.sprite || !sim.place.active) return [];
    const base = { queue: 0, far: s.customRange ? far(sim) : 0, kind: Kind.Mask, index };
    return [{ node, range: s.customRange ? { back: { ...base, layer: layerOf(s.backLayer), order: s.backOrder }, front: { ...base, layer: layerOf(s.frontLayer), order: s.frontOrder } } : null }];
  });
  return at => all.filter(({ range: r }) => !r || (comparePlaces(r.back, at) < 0 && comparePlaces(at, r.front) < 0)).map(m => m.node);
}

/** Lets a material through only inside of the masks, or only outside. `null` for one that does not mind. */
export function syncStencil(m: THREE.Material, inside: boolean | null) {
  m.stencilWrite = inside !== null;
  m.stencilWriteMask = 0;
  m.stencilRef = 1;
  m.stencilFunc = inside ? THREE.EqualStencilFunc : THREE.NotEqualStencilFunc;
}

const vertexShader = 'uniform mat3 uMatrix; uniform vec3 uAt; out vec2 vUv; void main() { vUv = uv; vec3 p = uMatrix * position + uAt; gl_Position = projectionMatrix * viewMatrix * vec4(p.xy, -p.z, 1.0); }';
const fragmentShader = 'uniform sampler2D uMap; uniform float uCutoff; in vec2 vUv; out vec4 fragColor; void main() { if (texture(uMap, vUv).a < uCutoff) discard; fragColor = vec4(0.0); }';

/** Marks where the masks are in the stencil, right before the one thing that asks for them. */
export class MaskView {
  readonly object = new THREE.Group();
  private parts: { mesh: MeshData; view: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> }[] = [];

  private part(i: number, mesh: MeshData) {
    let p = this.parts[i];
    if (!p) {
      const view = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader, fragmentShader, toneMapped: false, transparent: true, depthWrite: false, colorWrite: false, side: THREE.DoubleSide,
        stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
        uniforms: { uMatrix: { value: new THREE.Matrix3() }, uAt: { value: new THREE.Vector3() }, uMap: { value: null }, uCutoff: { value: 0 } },
      }));
      view.frustumCulled = false;
      // What was marked for something else no longer counts.
      if (i === 0) view.onBeforeRender = renderer => renderer.clear(false, false, true);
      this.object.add(view);
      this.parts.push(p = { mesh: { name: '', positions: [], normals: [], uvs: [], triangles: [] }, view });
    }
    if (p.mesh !== mesh) {
      p.mesh = mesh;
      p.view.geometry.dispose();
      const g = p.view.geometry = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mesh.positions), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(mesh.uvs), 2));
      g.setIndex(mesh.triangles);
    }
    return p.view;
  }

  /** False if there is nothing to see: inside of masks, but there is no mask. `null` if every place is fine. */
  update(how: MaskInteraction, masks: readonly Node[], order: number): boolean | null {
    const on = how !== 'None' && masks.length > 0;
    this.object.visible = on;
    if (!on) return how === 'VisibleInsideMask' ? false : null;
    this.parts.forEach((p, i) => { p.view.visible = i < masks.length; });
    masks.forEach(({ cfg: { source: s }, sim: { place } }, i) => {
      const view = this.part(i, spriteMesh(s.sprite, s.pixelsPerUnit, s.pivot, s.meshType)), u = view.material.uniforms;
      u.uMatrix.value.set(...place.matrix); u.uAt.value.set(place.position.x, place.position.y, place.position.z);
      u.uMap.value = getTexture(s.sprite); u.uCutoff.value = s.alphaCutoff;
      view.renderOrder = order;
    });
    return true;
  }
  dispose() { for (const { view } of this.parts) { view.geometry.dispose(); view.material.dispose(); } this.object.removeFromParent(); }
}
