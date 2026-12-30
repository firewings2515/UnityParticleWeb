import * as THREE from 'three';
import { sheetOf } from '../core/defaults';
import { cross } from '../core/math';
import { getMesh, tangents } from '../core/meshes';
import type { MaterialConfig, ParticleSystemConfig, Vec3 } from '../core/types';
import { ribbon, type Lines, type RibbonMesh } from '../core/trails';
import type { InstanceBuffers, ParticleSim } from '../core/simulation';
import { isCustom, renderQueue } from '../shader/registry';
import { customMaterial, passCount, syncCamera, syncCustom, wasCustom } from './customMaterial';
import { SourceView } from './sourceView';
import { comparePlaces, Kind, maskFinder, MaskView, syncStencil, type Place } from './spriteMasks';
import { createParticleMaterial, syncLayout, syncMaterial, syncParticleMaterial } from './particleMaterial';

const QUAD = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
const UV = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);

const NONE = new Float32Array(0);

/** Draws one simulated system with a single instanced call, and its trails with another. */
export class ParticleView {
  readonly object = new THREE.Group();
  private trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private lines: Lines = { data: [], ends: [] };
  private strip: RibbonMesh | null = null;
  private mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** For the passes after the first, of the particles and of the trails. */
  private more: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[][] = [[], []];
  private buffers!: InstanceBuffers;
  private capacity = 0;
  private source: SourceView;
  private masks = new MaskView();
  /** What the geometry was made for: a mesh, or '' for a billboard. */
  private shape = '';
  /** Whether the geometry carries what shaders of the effect's own may ask for. */
  private streams = false;

  /** An optional single-pass material uses the same layout uniforms and streams as custom materials.
   * Ownership transfers to the view. Trails keep their configured material. */
  constructor(private cfg: ParticleSystemConfig, private sim: ParticleSim, private readonly override?: THREE.ShaderMaterial) {
    this.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), override ?? createParticleMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = (_r, _s, camera) => syncCamera(this.mesh.material, camera as THREE.PerspectiveCamera);
    this.source = new SourceView(cfg, sim);
    this.object.add(this.mesh, this.source.object, this.masks.object);
  }

  private allocate(n: number) {
    this.capacity = n;
    this.mesh.geometry.dispose();
    const g = new THREE.InstancedBufferGeometry();
    if (this.shape) {
      const m = getMesh(this.shape), index: number[] = [];
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.positions), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uvs), 2));
      if (m.uvs2) g.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(m.uvs2), 2));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.normals), 3));
      g.setAttribute('tangent', new THREE.BufferAttribute(new Float32Array(tangents(m)), 4));
      // Unity's front faces are clockwise.
      for (let i = 0; i < m.triangles.length; i += 3) index.push(m.triangles[i], m.triangles[i + 2], m.triangles[i + 1]);
      g.setIndex(index);
    } else {
      g.setAttribute('position', new THREE.BufferAttribute(QUAD, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
      // Cut as Unity does, which shows when a shader moves the corners.
      g.setIndex([0, 1, 3, 1, 2, 3]);
    }
    const add = (name: string, size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a.array as Float32Array;
    };
    this.buffers = { bytes: true, posBlend: add('iPosBlend', 4), velocity: add('iVelocity', 3), misc: add('iMisc', 4), color: add('iColor', 4), extra: add('iExtra', 4), mesh: this.shape || this.streams ? add('iMesh', 4) : new Float32Array(n * 4),
      ...(this.streams ? { custom1: add('iCustom1', 4), custom2: add('iCustom2', 4), life: add('iLife', 3), random: add('iRandom', 4) } : { custom1: NONE, custom2: NONE, life: NONE, random: NONE }) };
    this.mesh.geometry = g;
  }

  /** Draws the rest of the passes of a shader of the effect's own, right after the first. */
  private rest(first: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>, trail: boolean, m: MaterialConfig, on: boolean, time: number) {
    const list = this.more[+trail], n = on && isCustom(m) ? passCount(m) : 1;
    if (n === 0) first.visible = false;
    for (const extra of list.splice(Math.max(0, n - 1))) { extra.removeFromParent(); extra.material.dispose(); }
    for (let i = 1; i < n; i++) {
      let extra = list[i - 1];
      if (!extra) {
        list.push(extra = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(first.geometry, createParticleMaterial(trail)));
        const it = extra;
        it.frustumCulled = false;
        it.onBeforeRender = (_r, _s, camera) => syncCamera(it.material, camera as THREE.PerspectiveCamera);
        this.object.add(it);
      }
      extra.visible = true;
      extra.geometry = first.geometry;
      extra.renderOrder = first.renderOrder + i / 8;
      extra.material = customMaterial(extra.material, m, this.cfg, trail, i);
      if (!trail) syncLayout(extra.material, this.cfg, this.sim.toWorld.size, this.sim.home.rotation);
      syncCustom(extra.material, m, time, trail ? '' : sheetOf(this.cfg.textureSheetAnimation)[0]);
    }
  }

  /** `place` counts the systems drawn before this one. */
  update(camera: Vec3, forward: Vec3, up: Vec3, lead: number, place: number, masks: Drawn[] = []) {
    const { cfg } = this, how = cfg.particles ? cfg.renderer.maskInteraction : cfg.source.kind === 'SpriteRenderer' ? cfg.source.maskInteraction : 'None';
    const any = this.masks.update(how, masks, place * 2 + 9.95), inside = any === null ? null : how === 'VisibleInsideMask';
    this.source.update(place * 2 + 10, inside);
    if (!cfg.particles && any === false) this.source.object.visible = false;
    this.draw(camera, forward, up, lead, place);
    if (!cfg.particles) return;
    for (const m of [this.mesh, this.trail, ...this.more.flat()]) if (m) {
      // Measured: what is opaque is drawn before there are any masks.
      const early = !m.material.transparent;
      syncStencil(m.material, early || any === false ? null : inside);
      if (how === 'VisibleInsideMask' && (early || any === false)) m.visible = false;
    }
  }
  private draw(camera: Vec3, forward: Vec3, up: Vec3, lead: number, place: number) {
    this.updateTrail(camera, forward, up, lead, place);
    const { cfg, mesh } = this;
    mesh.visible = cfg.particles && this.sim.place.active && cfg.renderer.enabled && cfg.renderer.renderMode !== 'None' && this.sim.count > 0;
    if (!mesh.visible) return this.rest(mesh, false, cfg.renderer.material, false, 0);
    const shape = cfg.renderer.renderMode === 'Mesh' ? cfg.renderer.mesh : '';
    const m = cfg.renderer.material, custom = !!this.override || isCustom(m);
    if (this.capacity < this.sim.count || shape !== this.shape || custom !== this.streams) this.shape = shape, this.streams = custom, this.allocate(Math.max(this.sim.count, Math.min(cfg.main.maxParticles, Math.max(64, this.sim.count * 2))));
    const n = this.sim.write(this.buffers, camera, lead, forward);
    mesh.geometry.instanceCount = this.sim.drawn;
    for (const name of ['iPosBlend', 'iVelocity', 'iMisc', 'iColor', 'iExtra', ...(shape || custom ? ['iMesh'] : []), ...(custom ? ['iCustom1', 'iCustom2', 'iLife', 'iRandom'] : [])]) {
      const a = mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
    mesh.renderOrder = place * 2 + 10;
    if (this.override) {
      syncLayout(this.override, cfg, this.sim.toWorld.size, this.sim.home.rotation);
      return;
    }
    if (custom) {
      mesh.material = customMaterial(mesh.material, m, cfg, false);
      syncLayout(mesh.material, cfg, this.sim.toWorld.size, this.sim.home.rotation);
      syncCustom(mesh.material, m, this.sim.time + lead, sheetOf(cfg.textureSheetAnimation)[0]);
      return this.rest(mesh, false, m, true, this.sim.time + lead);
    }
    this.rest(mesh, false, m, false, 0);
    if (wasCustom(mesh.material)) { mesh.material.dispose(); mesh.material = createParticleMaterial(); }
    syncParticleMaterial(mesh.material, cfg, this.sim.toWorld.size, this.sim.home.rotation);
  }

  private updateTrail(camera: Vec3, forward: Vec3, up: Vec3, lead: number, place: number) {
    const { cfg, sim } = this, on = cfg.particles && cfg.trails.enabled && sim.place.active && cfg.renderer.enabled;
    if (!on) { if (this.trail) { this.trail.visible = false; this.rest(this.trail, true, cfg.renderer.trailMaterial, false, 0); } return; }
    if (!this.trail) {
      this.trail = new THREE.Mesh(new THREE.BufferGeometry(), createParticleMaterial(true));
      const { trail } = this;
      trail.frustumCulled = false;
      trail.onBeforeRender = (_r, _s, camera) => syncCamera(trail.material, camera as THREE.PerspectiveCamera);
      this.object.add(this.trail);
    }
    const { trail, lines } = this;
    sim.lines(lines, lead);
    const points = lines.data.length / 9;
    trail.visible = points > 0;
    if (!points) return this.rest(trail, true, cfg.renderer.trailMaterial, false, 0);
    if (!this.strip || this.strip.index.length < points * 6) {
      const n = Math.max(64, points * 2), g = new THREE.BufferGeometry();
      this.strip = { position: new Float32Array(n * 6), color: new Float32Array(n * 8), uv: new Float32Array(n * 4), index: new Uint32Array(n * 6) };
      trail.geometry.dispose();
      const add = (name: string, a: Float32Array, size: number) => g.setAttribute(name, new THREE.BufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage));
      add('position', this.strip.position, 3); add('color', this.strip.color, 4); add('uv', this.strip.uv, 2);
      g.setIndex(new THREE.BufferAttribute(this.strip.index, 1).setUsage(THREE.DynamicDrawUsage));
      trail.geometry = g;
    }
    trail.geometry.setDrawRange(0, ribbon(lines, { at: camera, right: cross(up, forward), up }, cfg.trails.textureScale.y, this.strip));
    for (const a of [...Object.values(trail.geometry.attributes), trail.geometry.index!] as THREE.BufferAttribute[]) a.needsUpdate = true;
    trail.renderOrder = place * 2 + 11;
    const m = cfg.renderer.trailMaterial;
    if (isCustom(m)) { trail.material = customMaterial(trail.material, m, cfg, true); syncCustom(trail.material, m, sim.time + lead); return this.rest(trail, true, m, true, sim.time + lead); }
    this.rest(trail, true, m, false, 0);
    if (wasCustom(trail.material)) { trail.material.dispose(); trail.material = createParticleMaterial(true); }
    syncMaterial(trail.material, m, false);
  }

  /** 8 numbers per vertex of the trails, as Bench.cs writes them. */
  trailData(): Float32Array {
    const s = this.strip, n = s && this.trail?.visible ? this.lines.data.length / 9 * 2 : 0, out = new Float32Array(n * 8);
    for (let i = 0; s && i < n; i++) { out.set(s.position.subarray(i * 3, i * 3 + 3), i * 8); out[i * 8 + 3] = s.uv[i * 2]; out.set(s.color.subarray(i * 4, i * 4 + 4), i * 8 + 4); }
    return out;
  }

  dispose() {
    this.object.removeFromParent();
    this.source.dispose();
    this.masks.dispose();
    for (const x of this.more.flat()) x.material.dispose();
    this.trail?.geometry.dispose();
    this.trail?.material.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/**
 * Indices of the systems from the first drawn to the last, as Unity picks them: Sorting Layer, Order in Layer, render
 * queue, then the furthest first. In a tie the one higher in the list is drawn first.
 */
type Drawn = { cfg: ParticleSystemConfig; sim: ParticleSim };
const layerIn = (layers: readonly string[]) => (name: string) => { const i = layers.indexOf(name); return i < 0 ? layers.indexOf('Default') : i; };
const farFrom = (camera: Vec3) => (sim: ParticleSim, fudge = 0) => { const p = sim.center(); return Math.fround(Math.hypot(p.x - camera.x, p.y - camera.y, p.z - camera.z) + fudge); };
function places(systems: readonly Drawn[], camera: Vec3, layers: readonly string[]): Place[] {
  const layerOf = layerIn(layers), far = farFrom(camera);
  return systems.map(({ cfg: { particles, renderer: r, source }, sim }, index) => {
    const by = particles ? r : source, m = r.material;
    return { layer: layerOf(by.sortingLayer), order: by.sortingOrder, queue: !particles || m.shader === 'PixelFX/Sprite' ? 0 : renderQueue(m) - 3000, far: far(sim, particles ? r.sortingFudge : 0), kind: particles ? Kind.Particles : Kind.Sprite, index };
  });
}
export const drawOrder = (systems: readonly Drawn[], camera: Vec3, layers: readonly string[]): number[] => places(systems, camera, layers).sort(comparePlaces).map(p => p.index);

export function updateViews(systems: (Drawn & { view: ParticleView })[], camera: Vec3, forward: Vec3, up: Vec3, lead: number, layers: readonly string[]) {
  const masks = maskFinder(systems, layerIn(layers), farFrom(camera));
  places(systems, camera, layers).sort(comparePlaces).forEach((at, place) => systems[at.index].view.update(camera, forward, up, lead, place, masks(at)));
}
