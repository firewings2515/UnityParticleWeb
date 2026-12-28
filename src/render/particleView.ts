import * as THREE from 'three';
import { cross } from '../core/math';
import { getMesh, tangents } from '../core/meshes';
import type { ParticleSystemConfig, Vec3 } from '../core/types';
import { ribbon, type Lines, type RibbonMesh } from '../core/trails';
import type { InstanceBuffers, ParticleSim } from '../core/simulation';
import { isCustom, renderQueue } from '../shader/registry';
import { customMaterial, syncCamera, syncCustom, wasCustom } from './customMaterial';
import { SourceView } from './sourceView';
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
  private buffers!: InstanceBuffers;
  private capacity = 0;
  private source: SourceView;
  /** What the geometry was made for: a mesh, or '' for a billboard. */
  private shape = '';
  /** Whether the geometry carries what shaders of the effect's own may ask for. */
  private streams = false;

  constructor(private cfg: ParticleSystemConfig, private sim: ParticleSim) {
    this.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), createParticleMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = (_r, _s, camera) => syncCamera(this.mesh.material, camera as THREE.PerspectiveCamera);
    this.source = new SourceView(cfg, sim);
    this.object.add(this.mesh, this.source.object);
  }

  private allocate(n: number) {
    this.capacity = n;
    this.mesh.geometry.dispose();
    const g = new THREE.InstancedBufferGeometry();
    if (this.shape) {
      const m = getMesh(this.shape), index: number[] = [];
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.positions), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uvs), 2));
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

  /** `place` counts the systems drawn before this one. */
  update(camera: Vec3, forward: Vec3, up: Vec3, lead: number, place: number) {
    this.source.update(place * 2 + 10);
    this.updateTrail(camera, forward, up, lead, place);
    const { cfg, mesh } = this;
    mesh.visible = cfg.particles && this.sim.place.active && cfg.renderer.enabled && cfg.renderer.renderMode !== 'None' && this.sim.count > 0;
    if (!mesh.visible) return;
    const shape = cfg.renderer.renderMode === 'Mesh' ? cfg.renderer.mesh : '';
    const m = cfg.renderer.material, custom = isCustom(m);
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
    if (custom) {
      mesh.material = customMaterial(mesh.material, m, cfg, false);
      syncLayout(mesh.material, cfg, this.sim.toWorld.size, this.sim.home.rotation);
      syncCustom(mesh.material, m, this.sim.time + lead);
      return;
    }
    if (wasCustom(mesh.material)) { mesh.material.dispose(); mesh.material = createParticleMaterial(); }
    syncParticleMaterial(mesh.material, cfg, this.sim.toWorld.size, this.sim.home.rotation);
  }

  private updateTrail(camera: Vec3, forward: Vec3, up: Vec3, lead: number, place: number) {
    const { cfg, sim } = this, on = cfg.particles && cfg.trails.enabled && sim.place.active && cfg.renderer.enabled;
    if (!on) { if (this.trail) this.trail.visible = false; return; }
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
    if (!points) return;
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
    if (isCustom(m)) { trail.material = customMaterial(trail.material, m, cfg, true); syncCustom(trail.material, m, sim.time + lead); return; }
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
export function drawOrder(systems: { cfg: ParticleSystemConfig; sim: ParticleSim }[], camera: Vec3, layers: readonly string[]): number[] {
  const by = systems.map(({ cfg }) => (cfg.particles ? cfg.renderer : cfg.source));
  const layer = by.map(b => { const i = layers.indexOf(b.sortingLayer); return i < 0 ? layers.indexOf('Default') : i; });
  const queue = systems.map(({ cfg: { particles, renderer: { material: m } } }) => (!particles || m.shader === 'PixelFX/Sprite' ? 0 : renderQueue(m) - 3000));
  const far = systems.map(({ cfg, sim }) => { const p = sim.center(); return Math.fround(Math.hypot(p.x - camera.x, p.y - camera.y, p.z - camera.z) + (cfg.particles ? cfg.renderer.sortingFudge : 0)); });
  return systems.map((_, i) => i).sort((a, b) => layer[a] - layer[b] || by[a].sortingOrder - by[b].sortingOrder || queue[a] - queue[b]
    || far[b] - far[a] || a - b);
}

export function updateViews(systems: { cfg: ParticleSystemConfig; sim: ParticleSim; view: ParticleView }[], camera: Vec3, forward: Vec3, up: Vec3, lead: number, layers: readonly string[]) {
  drawOrder(systems, camera, layers).forEach((i, place) => systems[i].view.update(camera, forward, up, lead, place));
}
