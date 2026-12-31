import * as THREE from 'three';
import { sheetOf } from '../core/defaults';
import { cross } from '../core/math';
import { getMesh, meshesOf, tangents } from '../core/meshes';
import type { MaterialConfig, ParticleSystemConfig, Vec3 } from '../core/types';
import { ribbon, type Lines, type RibbonMesh } from '../core/trails';
import { RECORD, type InstanceBuffers, type ParticleSim } from '../core/simulation';
import { isCustom, renderQueue, shaderResult } from '../shader/registry';
import { customMaterial, needsRecords, passCount, RECORDS_ACROSS, syncCamera, syncCustom, wasCustom } from './customMaterial';
import { SourceView } from './sourceView';
import type { AnyCamera } from './scenePass';
import { comparePlaces, Kind, maskFinder, MaskView, syncStencil, tied, type Place } from './spriteMasks';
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
  /** For the particles and for the trails, which need not be drawn one right after the other. */
  private masks = [new MaskView(), new MaskView()];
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
    this.object.add(this.mesh, this.source.object, ...this.masks.map(m => m.object));
  }

  private allocate(n: number) {
    this.capacity = n;
    this.mesh.geometry.dispose();
    const g = new THREE.InstancedBufferGeometry();
    if (this.shape) {
      // Several meshes lie one after the other; the shader hides all but one.
      const list = this.shape.split('\n').map(getMesh), index: number[] = [], total = list.reduce((sum, m) => sum + m.positions.length / 3, 0);
      const add = (name: string, size: number, a = new Float32Array(total * size)) => { g.setAttribute(name, new THREE.BufferAttribute(a, size)); return a; };
      const position = add('position', 3), uv = add('uv', 2), sets = add('iSets', 4), more = add('iMore', 4), normal = add('normal', 3), tangent = add('tangent', 4);
      let from = 0;
      for (const m of list) {
        const own = tangents(m);
        position.set(m.positions, from * 3); uv.set(m.uvs, from * 2);
        const n = m.positions.length / 3, second = m.uvs2 ?? m.uvs, third = m.uvs3 ?? m.uvs, fourth = m.uvs4 ?? m.uvs;
        const byte = (i: number) => (m.colors ? Math.round(Math.min(1, Math.max(0, m.colors[i])) * 255) : 255);
        for (let i = 0; i < n; i++) {
          sets.set([second[i * 2], second[i * 2 + 1], third[i * 2], third[i * 2 + 1]], (from + i) * 4);
          more.set([fourth[i * 2], fourth[i * 2 + 1], byte(i * 4) * 256 + byte(i * 4 + 1), byte(i * 4 + 2) * 256 + byte(i * 4 + 3)], (from + i) * 4);
        }
        if (!m.bare) normal.set(m.normals, from * 3);
        tangent.set(own.length ? own : Array.from({ length: n }, () => [1, 0, 0, 2]).flat(), from * 4);
        // Unity's front faces are clockwise.
        for (let i = 0; i < m.triangles.length; i += 3) index.push(from + m.triangles[i], from + m.triangles[i + 2], from + m.triangles[i + 1]);
        from += n;
      }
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
  update(camera: Vec3, forward: Vec3, up: Vec3, lead: number, place: number, masks: Drawn[] = [], after = place + 0.5) {
    const { cfg } = this, how = cfg.particles ? cfg.renderer.maskInteraction : cfg.source.kind === 'SpriteRenderer' ? cfg.source.maskInteraction : 'None';
    const any = this.masks[0].update(how, masks, place * 2 + 9.95), inside = any === null ? null : how === 'VisibleInsideMask';
    this.source.update(place * 2 + 10, inside);
    if (!cfg.particles && any === false) this.source.object.visible = false;
    this.masks[1].update(cfg.trails.enabled ? how : 'None', masks, after * 2 + 9.95);
    this.draw(camera, forward, up, lead, place, after);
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
  private draw(camera: Vec3, forward: Vec3, up: Vec3, lead: number, place: number, after: number) {
    this.updateTrail(camera, forward, up, lead, after);
    const { cfg, mesh } = this;
    mesh.visible = cfg.particles && this.sim.place.active && cfg.renderer.enabled && cfg.renderer.renderMode !== 'None' && this.sim.count > 0;
    if (!mesh.visible) return this.rest(mesh, false, cfg.renderer.material, false, 0);
    const shape = cfg.renderer.renderMode === 'Mesh' ? meshesOf(cfg.renderer).join('\n') : '';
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
    const { cfg, sim } = this, on = cfg.particles && cfg.trails.enabled && sim.place.active && cfg.renderer.enabled && !losesTrails(cfg);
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
    trail.renderOrder = place * 2 + 10;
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
    for (const m of this.masks) m.dispose();
    for (const x of this.more.flat()) x.material.dispose();
    for (const t of this.records) t?.dispose();
    this.trail?.geometry.dispose();
    this.trail?.material.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** `rank`: of the materials of the particles and of the trails, from a recording; -1 where it is not known. `by`: put in its place by hand. */
type Drawn = { cfg: ParticleSystemConfig; sim: ParticleSim; rank?: readonly [number, number]; by?: number };
const layerIn = (layers: readonly string[]) => (name: string) => { const i = layers.indexOf(name); return i < 0 ? layers.indexOf('Default') : i; };
/** Under an orthographic camera, along its `ahead`. */
const farFrom = (camera: Vec3, ahead?: Vec3) => (sim: ParticleSim, fudge = 0) => {
  const p = sim.center(), x = p.x - camera.x, y = p.y - camera.y, z = p.z - camera.z;
  return Math.fround((ahead ? x * ahead.x + y * ahead.y + z * ahead.z : Math.hypot(x, y, z)) + fudge);
};
const queueOf = (m: MaterialConfig) => m.shader === 'PixelFX/Sprite' ? 0 : renderQueue(m) - 3000;
/** The particles of every system, or its sprite, and the trails that there are. */
function places(systems: readonly Drawn[], camera: Vec3, layers: readonly string[], ahead?: Vec3): Place[] {
  const layerOf = layerIn(layers), far = farFrom(camera, ahead);
  return systems.flatMap(({ cfg: { particles, renderer: r, source, trails }, sim, rank, by }, index) => {
    const how = particles ? r : source, tie = (k: number) => by ?? Math.max(0, rank?.[k] ?? 0);
    const one: Place = { layer: layerOf(how.sortingLayer), order: how.sortingOrder, queue: particles ? queueOf(r.material) : 0, far: far(sim, particles ? r.sortingFudge : 0), kind: particles ? Kind.Particles : Kind.Sprite, index, trail: false, tie: tie(0) };
    return particles && trails.enabled ? [one, { ...one, queue: queueOf(r.trailMaterial), trail: true, tie: tie(1) }] : [one];
  });
}
const equal = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>, keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every(k => equal(x[k], y[k]));
};
const instances = (m: MaterialConfig) => isCustom(m) ? !!shaderResult(m).ok?.passes.some(p => p.instanced) : m.shader.startsWith('Universal');
/** Mesh particles that the graphics card repeats by itself. */
const repeats = ({ renderer: r }: ParticleSystemConfig) => r.renderMode === 'Mesh' && r.enableGPUInstancing && instances(r.material);
/** Unity does not draw the trails of such particles if the shader of the trails could be repeated as well (measured, docs/BENCH.md). */
export const losesTrails = (cfg: ParticleSystemConfig) => repeats(cfg) && instances(cfg.renderer.trailMaterial);
/** Whether Unity draws two that follow one another in one go: one material, and vertices made alike. The trails count as their system does. */
function together(a: Place, b: Place, systems: readonly Drawn[]): boolean {
  if (a.kind !== Kind.Particles || b.kind !== Kind.Particles) return false;
  const [s, t] = [systems[a.index], systems[b.index]], [r, q] = [s.cfg.renderer, t.cfg.renderer], i = s.rank?.[+!!a.trail] ?? -1, j = t.rank?.[+!!b.trail] ?? -1;
  return (r.renderMode === 'Mesh') === (q.renderMode === 'Mesh') && r.maskInteraction === q.maskInteraction && r.customStreams === q.customStreams && (!r.customStreams || equal(r.vertexStreams, q.vertexStreams))
    && (i >= 0 && j >= 0 ? i === j : equal(a.trail ? r.trailMaterial : r.material, b.trail ? q.trailMaterial : q.material)) && (!!a.trail || !repeats(s.cfg)) && (!!b.trail || !repeats(t.cfg));
}
/**
 * What is drawn, from the first to the last, as Unity does (docs/BENCH.md): Sorting Layer, Order in Layer, render queue, the furthest first;
 * in a tie all particles before all trails, then by material, then the one higher in the list. Of what it draws in one go the trails come first.
 */
function sorted(systems: readonly Drawn[], camera: Vec3, layers: readonly string[], ahead?: Vec3): Place[] {
  // What is not there does not come between two others.
  const there = ({ index, kind, trail }: Place) => { const { cfg: { renderer: r }, sim } = systems[index]; return kind !== Kind.Particles || (r.enabled && sim.place.active && (trail ? !losesTrails(systems[index].cfg) : (sim.count > 0 && r.renderMode !== 'None'))); };
  const all = places(systems, camera, layers, ahead).sort(comparePlaces), list = all.filter(there), out: Place[] = [];
  for (let i = 0, j; i < list.length; i = j) {
    for (j = i + 1; j < list.length && together(list[j - 1], list[j], systems);) j++;
    const run = list.slice(i, j);
    out.push(...run.filter(p => p.trail), ...run.filter(p => !p.trail));
  }
  return [...out, ...all.filter(p => !there(p))];
}
export const drawOrder = (systems: readonly Drawn[], camera: Vec3, layers: readonly string[]): number[] => places(systems, camera, layers).sort(comparePlaces).filter(p => !p.trail).map(p => p.index);
/** The same with the trails: '0' for the particles of the first system, '0t' for its trails. */
export const drawList = (systems: readonly Drawn[], camera: Vec3, layers: readonly string[]): string[] => sorted(systems, camera, layers).map(p => p.index + (p.trail ? 't' : ''));

/** Groups of systems that only their materials and the list put in order. */
export function tiedGroups(systems: readonly Drawn[], camera: Vec3, layers: readonly string[], ahead?: Vec3): number[][] {
  const all = places(systems, camera, layers, ahead).filter(p => p.kind === Kind.Particles && systems[p.index].cfg.renderer.enabled).sort(comparePlaces), out: Place[][] = [];
  for (const p of all) { const g = out.at(-1); if (g && tied(g[0], p)) g.push(p); else out.push([p]); }
  return out.map(g => [...new Set(g.map(p => p.index))].sort((a, b) => a - b)).filter(g => g.length > 1);
}

export function updateViews(systems: (Drawn & { view: ParticleView })[], camera: Vec3, forward: Vec3, up: Vec3, lead: number, layers: readonly string[], parallel = false) {
  const ahead = parallel ? forward : undefined, masks = maskFinder(systems, layerIn(layers), farFrom(camera, ahead)), list = sorted(systems, camera, layers, ahead);
  const trails = new Map(list.flatMap((p, place) => p.trail ? [[p.index, place] as const] : []));
  list.forEach((at, place) => { if (!at.trail) systems[at.index].view.update(camera, forward, up, lead, place, masks(at), trails.get(at.index)); });
}
