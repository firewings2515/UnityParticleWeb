import * as THREE from 'three';
import { dataMaps, materialMaps, shapeMap } from '../core/defaults';
import { cross } from '../core/math';
import type { ParticleSystemConfig, Vec3 } from '../core/types';
import { makeBuffers, ParticleSim } from '../core/simulation';
import { keepTextures, readPixels, texturesReady } from '../render/textures';
import { ParticleView, updateViews } from '../render/particleView';
import { outputMaterial } from '../render/viewport';
import { sceneMissing, ScenePass, setLighting, type Surroundings } from '../render/scenePass';
import { plainOf, type SceneMaps } from '../compare/playback';
import { setGlobals, type Global } from '../render/customMaterial';
import { placeAll } from '../core/hierarchy';
import { FOV, LIGHT, SEED, SIZE, SORTING_LAYERS, type BenchCase } from './cases';

export interface Shot { step: number; pixels: Uint8ClampedArray<ArrayBuffer>; /** 12 numbers per particle, as Bench.cs writes them. */ systems: { count: number; data: ArrayLike<number>; center: Vec3; trail: ArrayLike<number> }[] }

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
const hdr = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true }), ldr = new THREE.WebGLRenderTarget(SIZE, SIZE);
const pass = new ScenePass(), screen = new THREE.Scene(), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
screen.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), outputMaterial(hdr.texture)));

/** Runs a case through this project's simulation and particle shader. */
export async function renderCase(c: BenchCase, ranks?: readonly number[], maps?: SceneMaps, around?: Surroundings, globals?: Global[], layers: readonly string[] = SORTING_LAYERS, seedOf: (s: ParticleSystemConfig) => number = () => SEED): Promise<Shot[]> {
  const refs = c.systems.flatMap(s => materialMaps(s));
  keepTextures(new Set(refs));
  await texturesReady(refs, c.systems.flatMap(s => [s.renderer.material, s.renderer.trailMaterial].flatMap(dataMaps)));
  setLighting(LIGHT, around); setGlobals(globals); sceneMissing.depth = c.late ? plainOf(maps, 'depth') : ''; sceneMissing.opaque = c.late ? plainOf(maps, 'opaque') : '';
  await readPixels(c.systems.flatMap(shapeMap));
  const scene = new THREE.Scene(), { position: p, target: t, size } = c.camera, camera = size ? new THREE.OrthographicCamera(-size, size, size, -size, 0.1, 500) : new THREE.PerspectiveCamera(FOV, 1, 0.1, 500);
  scene.background = new THREE.Color(c.background);
  camera.position.set(p.x, p.y, -p.z);
  camera.lookAt(t.x, t.y, -t.z);
  const places = placeAll(c.systems);
  // Unity counts only what has particles.
  const own = c.systems.filter(s => s.particles), rankOf = (s: ParticleSystemConfig) => { const i = own.indexOf(s); return ranks?.length && i >= 0 ? [ranks[i * 2], ranks[i * 2 + 1]] as const : undefined; };
  const running = c.systems.map((cfg, i) => { const sim = new ParticleSim(cfg, seedOf(cfg), places[i]), view = new ParticleView(cfg, sim); scene.add(view.object); return { cfg, sim, view, rank: rankOf(cfg) }; });
  if (ParticleSim.link(c.systems, running.map(r => r.sim))) ParticleSim.seek(running.map(r => r.sim), 0);
  const length = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z), forward = { x: (t.x - p.x) / length, y: (t.y - p.y) / length, z: (t.z - p.z) / length };
  const right = cross({ x: 0, y: 1, z: 0 }, forward), wide = Math.hypot(right.x, right.y, right.z), up = cross(forward, { x: right.x / wide, y: right.y / wide, z: right.z / wide });
  const shots: Shot[] = [];
  let step = 0;
  for (const target of c.steps) {
    for (; step < target; step++) {
      const s = (step + 1) / 60, way = (m: BenchCase['move']): Vec3 => { const f = (k: 'x' | 'y' | 'z') => m.velocity[k] * s + m.acceleration[k] * s * s; return { x: f('x'), y: f('y'), z: f('z') }; }, all = way(c.move), own = c.sourceMove ? way(c.sourceMove) : { x: 0, y: 0, z: 0 };
      const by = running.map(r => (r.cfg.particles ? all : { x: all.x + own.x, y: all.y + own.y, z: all.z + own.z }));
      running.forEach((r, i) => { r.sim.place = { ...places[i], position: { x: places[i].position.x + by[i].x, y: places[i].position.y + by[i].y, z: places[i].position.z + by[i].z } }; });
      for (const r of running) r.sim.step();
    }
    updateViews(running, p, forward, up, 0, layers, !!size);
    pass.render(renderer, scene, camera, hdr);
    renderer.setRenderTarget(ldr);
    renderer.render(screen, flat);
    const raw = new Uint8Array(SIZE * SIZE * 4), pixels = new Uint8ClampedArray(raw.length), row = SIZE * 4;
    renderer.readRenderTargetPixels(ldr, 0, 0, SIZE, SIZE, raw);
    for (let y = 0; y < SIZE; y++) pixels.set(raw.subarray((SIZE - 1 - y) * row, (SIZE - y) * row), y * row);
    shots.push({
      step: target, pixels, systems: running.filter(r => r.cfg.particles).map(({ sim, view }) => {
        const n = sim.place.active ? sim.count : 0, b = makeBuffers(n);
        if (n) sim.write(b, p, 0, forward);
        const data = new Float32Array(n * 12);
        for (let i = 0; i < n; i++) data.set([b.posBlend[i * 4], b.posBlend[i * 4 + 1], b.posBlend[i * 4 + 2], b.velocity[i * 3], b.velocity[i * 3 + 1], b.velocity[i * 3 + 2],
          b.misc[i * 4], b.misc[i * 4 + 1] * 180 / Math.PI, b.color[i * 4], b.color[i * 4 + 1], b.color[i * 4 + 2], b.color[i * 4 + 3]], i * 12);
        return { count: n, data, center: sim.center(), trail: view.trailData() };
      }),
    });
  }
  running.forEach(r => r.view.dispose());
  return shots;
}
