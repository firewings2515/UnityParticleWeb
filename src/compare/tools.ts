import type { MeshData } from '../core/meshes';
import { getMesh, meshesOf, meshSize, registerMesh } from '../core/meshes';
import type { ParticleSim } from '../core/simulation';
import type { ParticleSystemConfig } from '../core/types';
import { createParticleMaterial } from '../render/particleMaterial';
import { ParticleView } from '../render/particleView';

/** A pixel counts as different from here on, as in docs/BENCH.md. */
export const LIMIT = 8;

/** Which layer of a recording each system is, or -1: the one at the same place in Unity, or else the next one of the same name. */
export function matchLayers(systems: readonly { name: string; path?: string; particles: boolean }[], layers: readonly { name: string; path?: string }[]): number[] {
  const free = new Set(layers.keys()), out = systems.map(() => -1);
  const look = (same: (s: (typeof systems)[number], l: (typeof layers)[number]) => boolean) => systems.forEach((s, i) => {
    if (!s.particles || out[i] >= 0) return;
    out[i] = [...free].find(k => same(s, layers[k])) ?? -1;
    free.delete(out[i]);
  });
  look((s, l) => !!s.path && s.path === l.path);
  // Those that both sides know the place of are different ones, whatever they are called.
  const known = new Set(layers.map(l => l.path)), told = new Set(systems.map(s => s.path)), apart = (s: { path?: string }, l: { path?: string }) => !!s.path && !!l.path && (known.has(s.path) || told.has(l.path));
  look((s, l) => s.name === l.name && !apart(s, l));
  // The exporter numbers those that are called the same; an older recording only knows the name.
  look((s, l) => !!s.path && !l.path && leaf(s.path) === l.name);
  return out;
}

/** The name at the end of a path from Unity. */
const leaf = (path: string) => path.replace(/^.*(?<!\\)\//, '').replace(/#\d+$/, '').replace(/\\(.)/g, '$1');

export interface Heat { /** Share of all pixels that differ by more than LIMIT. */ over: number; mean: number;
  /** The same as a share of those that show anything on either side, without which a small effect always looks right. Null without a plain background. */ drawn: number | null;
  /** How many show anything, as shares of all: in `a` and in `b`. */ areaA: number; areaB: number;
  /** By how much `b` is redder, greener and bluer than `a` on average where both show something, and how much of all that shows does so on one side only. */ shift: [number, number, number] | null; alone: number }
/** Turns `a` into a map of how far it is from `b`: black where equal, blue up to LIMIT, then green, yellow and red. */
export function heatMap(a: Uint8ClampedArray, b: Uint8ClampedArray, background = ''): Heat {
  const bg = background && [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  let over = 0, sum = 0, areaA = 0, areaB = 0, either = 0, both = 0;
  const shift: [number, number, number] = [0, 0, 0];
  const shows = (p: Uint8ClampedArray, i: number) => +(bg !== '' && Math.max(Math.abs(p[i] - bg[0]), Math.abs(p[i + 1] - bg[1]), Math.abs(p[i + 2] - bg[2])) > LIMIT);
  for (let i = 0; i < a.length; i += 4) {
    const r = Math.abs(a[i] - b[i]), g = Math.abs(a[i + 1] - b[i + 1]), l = Math.abs(a[i + 2] - b[i + 2]), d = Math.max(r, g, l);
    const inA = shows(a, i), inB = shows(b, i);
    if (inA && inB) { both++; for (let k = 0; k < 3; k++) shift[k] += b[i + k] - a[i + k]; }
    areaA += inA; areaB += inB; either += inA | inB || +(d > LIMIT);
    sum += r + g + l;
    if (d <= LIMIT) { a[i] = a[i + 1] = 0; a[i + 2] = d * 12; }
    else {
      over++;
      const t = Math.min(1, (d - LIMIT) / 96);
      a[i] = Math.min(1, t * 2) * 255; a[i + 1] = Math.min(1, 2 - t * 2) * 255; a[i + 2] = 0;
    }
    a[i + 3] = 255;
  }
  const pixels = Math.max(1, a.length / 4);
  return { over: over / pixels, mean: sum / pixels / 3, drawn: bg === '' ? null : either ? over / either : 0, areaA: areaA / pixels, areaB: areaB / pixels, shift: both ? shift.map(v => v / both) as [number, number, number] : null, alone: either ? (areaA + areaB - 2 * both) / either : 0 };
}

/** The edges of a mesh's bounds, as thin bars that stay inside: it has the same bounds, so a pivot moves it as it does the mesh. */
export function boundsMesh(of: MeshData): MeshData {
  const { center, half } = meshSize(of), c = [center.x, center.y, center.z], r = [half.x, half.y, half.z], thin = Math.max(...r) * 0.03;
  const m: MeshData = { name: 'Bounds', positions: [], normals: [], uvs: [], triangles: [] };
  for (let axis = 0; axis < 3; axis++) for (const u of [-1, 1]) for (const v of [-1, 1]) {
    const first = m.positions.length / 3, side = [0, 0, 0];
    side[(axis + 1) % 3] = u; side[(axis + 2) % 3] = v;
    for (let k = 0; k < 8; k++) {
      for (let a = 0; a < 3; a++) {
        const inner = !(k >> a & 1);
        m.positions.push(c[a] + (a === axis ? (inner ? -r[a] : r[a]) : side[a] * (inner ? Math.max(0, r[a] - thin) : r[a])));
      }
      m.normals.push(0, 1, 0); m.uvs.push(k & 1, k >> 1 & 1);
    }
    for (const q of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) m.triangles.push(...[q[0], q[1], q[2], q[0], q[2], q[3]].map(i => first + i));
  }
  return m;
}

/** Draws the bounds of the mesh on every particle of a system, on top of everything. Null when it does not draw meshes. */
export function boundsView(cfg: ParticleSystemConfig, sim: ParticleSim) {
  if (!cfg.particles || cfg.renderer.renderMode !== 'Mesh') return null;
  const made = meshesOf(cfg.renderer).map(m => registerMesh(boundsMesh(getMesh(m)))), material = createParticleMaterial();
  material.fragmentShader = 'out vec4 fragColor; void main() { fragColor = vec4(1.0, 0.62, 0.05, 1.0); }';
  Object.assign(material, { transparent: true, depthTest: false, depthWrite: false });
  const like = { ...cfg, trails: { ...cfg.trails, enabled: false }, renderer: { ...cfg.renderer, mesh: made[0].ref, moreMeshes: made.slice(1).map(m => m.ref), customStreams: false, maskInteraction: 'None' as const } };
  const view = new ParticleView(like, sim, material);
  return { view, dispose() { view.dispose(); for (const m of made) m.dispose(); } };
}
