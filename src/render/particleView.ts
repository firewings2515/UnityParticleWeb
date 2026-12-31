import * as THREE from 'three';
import { sheetOf } from '../core/defaults';
import { cross } from '../core/math';
import { getMesh, tangents } from '../core/meshes';
import type { MaterialConfig, ParticleSystemConfig, Vec3 } from '../core/types';
import { ribbon, type Lines, type RibbonMesh } from '../core/trails';
import { RECORD, type InstanceBuffers, type ParticleSim } from '../core/simulation';
import { isCustom, renderQueue } from '../shader/registry';
import { customMaterial, needsRecords, passCount, RECORDS_ACROSS, syncCamera, syncCustom, wasCustom } from './customMaterial';
import { SourceView } from './sourceView';
import type { AnyCamera } from './scenePass';
import { comparePlaces, Kind, maskFinder, MaskView, syncStencil, type Place } from './spriteMasks';
import { createParticleMaterial, syncLayout, syncMaterial, syncParticleMaterial } from './particleMaterial';

const QUAD = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
const UV = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);

const NONE = new Float32Array(0);

/** Both corners of a trail at each point: where its middle is there, at the next and at the previous point; share of the way, width, row of the particle; the way of the strip on screen. */
function spot(lines: Lines, strip: RibbonMesh, forward: Vec3, to: { center: Float32Array; next: Float32Array; previous: Float32Array; line: Float32Array; along: Float32Array }) {
  let start = 0;
  for (const end of lines.ends) {
    for (let i = start; i < end; i++) for (const v of [i * 2, i * 2 + 1]) {
      const p = strip.position, o = i * 6, way = cross({ x: p[o + 3] - p[o], y: p[o + 4] - p[o + 1], z: p[o + 5] - p[o + 2] }, forward), l = Math.hypot(way.x, way.y, way.z) || 1;
      to.along[v * 3] = -way.x / l; to.along[v * 3 + 1] = -way.y / l; to.along[v * 3 + 2] = -way.z / l;
      const after = Math.min(end - 1, i + 1), before = Math.max(start, i - 1);
      for (let k = 0; k < 3; k++) { to.center[v * 3 + k] = lines.data[i * 9 + k]; to.next[v * 3 + k] = lines.data[after * 9 + k]; to.previous[v * 3 + k] = lines.data[before * 9 + k]; }
      to.line[v * 3] = lines.along[i * 2]; to.line[v * 3 + 1] = lines.data[i * 9 + 3]; to.line[v * 3 + 2] = lines.along[i * 2 + 1];
    }
    start = end;
  }
}

/** Draws one simulated system with a single instanced call, and its trails with another. */
export class ParticleView {
  readonly object = new THREE.Group();
  private trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private lines: Lines = { data: [], ends: [], along: [] };
  private strip: RibbonMesh | null = null;
  private mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** For the passes after the first, of the particles and of the trails. */
  private more: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[][] = [[], []];
  private buffers!: InstanceBuffers;
  /** Of the particles and of the trails: what only some vertex streams ask for. */
  private records: (THREE.DataTexture | null)[] = [null, null];
  /** Attributes of the trails for vertex streams. */
  private spots: { center: Float32Array; next: Float32Array; previous: Float32Array; line: Float32Array; along: Float32Array } | null = null;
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
    this.mesh.onBeforeRender = (_r, _s, camera) => syncCamera(this.mesh.material, camera as AnyCamera);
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

  /** Brings the records up to date for `mat`, if its shader reads them. */
  private note(mat: THREE.ShaderMaterial, trail: boolean, lead: number) {
    const { cfg, sim } = this;
    if (!needsRecords(cfg, trail)) return;
    const need = sim.count;
    let tex = this.records[+trail];
    if (!tex || (tex.image.data as Float32Array).length < need * RECORD) {
      tex?.dispose();
      const rows = Math.ceil(Math.max(64, need * 1.5) / RECORDS_ACROSS);
      this.records[+trail] = tex = new THREE.DataTexture(new Float32Array(rows * RECORDS_ACROSS * RECORD), RECORDS_ACROSS * RECORD / 4, rows, THREE.RGBAFormat, THREE.FloatType);
    }
    sim.records(tex.image.data as Float32Array, !trail, lead);
    tex.needsUpdate = true;
    if (mat.uniforms.uRecords) mat.uniforms.uRecords.value = tex;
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
        it.onBeforeRender = (_r, _s, camera) => syncCamera(it.material, camera as AnyCamera);
        this.object.add(it);
      }
      extra.visible = true;
      extra.geometry = first.geometry;
      extra.renderOrder = first.renderOrder + i / 8;
      extra.material = customMaterial(extra.material, m, this.cfg, trail, i);
      if (extra.material.uniforms.uRecords) extra.material.uniforms.uRecords.value = this.records[+trail];
      if (!trail) syncLayout(extra.material, this.cfg, this.sim.toWorld, this.sim.home.rotation);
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
    // Materials handed to a view may do without.
    for (const m of [this.mesh, this.trail, ...this.more.flat()]) if (m?.material.uniforms.uRaw) m.material.uniforms.uRaw.value = !this.cfg.renderer.applyActiveColorSpace;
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
      this.note(this.override, false, lead);
      syncLayout(this.override, cfg, this.sim.toWorld, this.sim.home.rotation);
      return;
    }
    if (custom) {
      mesh.material = customMaterial(mesh.material, m, cfg, false);
      this.note(mesh.material, false, lead);
      syncLayout(mesh.material, cfg, this.sim.toWorld, this.sim.home.rotation);
      syncCustom(mesh.material, m, this.sim.time + lead, sheetOf(cfg.textureSheetAnimation)[0]);
      return this.rest(mesh, false, m, true, this.sim.time + lead);
    }
    this.rest(mesh, false, m, false, 0);
    if (wasCustom(mesh.material)) { mesh.material.dispose(); mesh.material = createParticleMaterial(); }
    syncParticleMaterial(mesh.material, cfg, this.sim.toWorld, this.sim.home.rotation);
  }

  private updateTrail(camera: Vec3, forward: Vec3, up: Vec3, lead: number, place: number) {
    const { cfg, sim } = this, on = cfg.particles && cfg.trails.enabled && sim.place.active && cfg.renderer.enabled;
    if (!on) { if (this.trail) { this.trail.visible = false; this.rest(this.trail, true, cfg.renderer.trailMaterial, false, 0); } return; }
    if (!this.trail) {
      this.trail = new THREE.Mesh(new THREE.BufferGeometry(), createParticleMaterial(true));
      const { trail } = this;
      trail.frustumCulled = false;
      trail.onBeforeRender = (_r, _s, camera) => syncCamera(trail.material, camera as AnyCamera);
      this.object.add(this.trail);
    }
    const { trail, lines } = this;
    sim.lines(lines, lead);
    const points = lines.data.length / 9;
    trail.visible = points > 0;
    if (!points) return this.rest(trail, true, cfg.renderer.trailMaterial, false, 0);
    const m = cfg.renderer.trailMaterial, own = isCustom(m) && cfg.renderer.customTrailStreams;
    if (!this.strip || this.strip.index.length < points * 6 || own !== !!this.spots) {
      const n = Math.max(64, points * 2), g = new THREE.BufferGeometry();
      this.strip = { position: new Float32Array(n * 6), color: new Float32Array(n * 8), uv: new Float32Array(n * 4), index: new Uint32Array(n * 6) };
      trail.geometry.dispose();
      const add = (name: string, a: Float32Array, size: number) => g.setAttribute(name, new THREE.BufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage));
      add('position', this.strip.position, 3); add('color', this.strip.color, 4); add('uv', this.strip.uv, 2);
      const three = () => new Float32Array(n * 6);
      this.spots = own ? { center: three(), next: three(), previous: three(), line: three(), along: three() } : null;
      if (this.spots) { add('tCenter', this.spots.center, 3); add('tNext', this.spots.next, 3); add('tPrevious', this.spots.previous, 3); add('tLine', this.spots.line, 3); add('tAlong', this.spots.along, 3); }
      g.setIndex(new THREE.BufferAttribute(this.strip.index, 1).setUsage(THREE.DynamicDrawUsage));
      trail.geometry = g;
    }
    trail.geometry.setDrawRange(0, ribbon(lines, { at: camera, right: cross(up, forward), up }, cfg.trails.textureScale.y, this.strip));
    if (this.spots) spot(lines, this.strip, forward, this.spots);
    for (const a of [...Object.values(trail.geometry.attributes), trail.geometry.index!] as THREE.BufferAttribute[]) a.needsUpdate = true;
    trail.renderOrder = place * 2 + 11;
    if (isCustom(m)) { trail.material = customMaterial(trail.material, m, cfg, true); this.note(trail.material, true, lead); syncCustom(trail.material, m, sim.time + lead); return this.rest(trail, true, m, true, sim.time + lead); }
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
    for (const t of this.records) t?.dispose();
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
/** Under an orthographic camera, along its `ahead`. */
const farFrom = (camera: Vec3, ahead?: Vec3) => (sim: ParticleSim, fudge = 0) => {
  const p = sim.center(), x = p.x - camera.x, y = p.y - camera.y, z = p.z - camera.z;
  return Math.fround((ahead ? x * ahead.x + y * ahead.y + z * ahead.z : Math.hypot(x, y, z)) + fudge);
};
function places(systems: readonly Drawn[], camera: Vec3, layers: readonly string[], ahead?: Vec3): Place[] {
  const layerOf = layerIn(layers), far = farFrom(camera, ahead);
  return systems.map(({ cfg: { particles, renderer: r, source }, sim }, index) => {
    const by = particles ? r : source, m = r.material;
    return { layer: layerOf(by.sortingLayer), order: by.sortingOrder, queue: !particles || m.shader === 'PixelFX/Sprite' ? 0 : renderQueue(m) - 3000, far: far(sim, particles ? r.sortingFudge : 0), kind: particles ? Kind.Particles : Kind.Sprite, index };
  });
}
export const drawOrder = (systems: readonly Drawn[], camera: Vec3, layers: readonly string[]): number[] => places(systems, camera, layers).sort(comparePlaces).map(p => p.index);

export function updateViews(systems: (Drawn & { view: ParticleView })[], camera: Vec3, forward: Vec3, up: Vec3, lead: number, layers: readonly string[], parallel = false) {
  const ahead = parallel ? forward : undefined, masks = maskFinder(systems, layerIn(layers), farFrom(camera, ahead));
  places(systems, camera, layers, ahead).sort(comparePlaces).forEach((at, place) => systems[at.index].view.update(camera, forward, up, lead, place, masks(at)));
}
