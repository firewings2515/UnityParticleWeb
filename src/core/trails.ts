import { evalMinMax, evalMinMaxGradient } from './curve';
import { reciprocal } from './reciprocal';
import { particleRandom, Salt } from './rng';
import type { Color, ParticleSystemConfig, Vec3 } from './types';

// The Trails module, worked out from the meshes Unity bakes (docs/BENCH.md).

/** Per recorded point: place, when it was there, and how far the particle had come. */
const STEP = 5;
export interface Trail { pts: number[]; /** The particle has died and only waits for the trail to go. */ over: boolean }
/** What a trail needs to know of its particle now. */
export interface Head { x: number; y: number; z: number; t: number; life: number; size: number; color: Color; seed: number; /** Where the records have its particle. */ row?: number }
/** Points of all trails, from the head to the tail: place, width, colour, u. */
export interface Lines { data: number[]; ends: number[]; /** Of each point: share of the way to the tail, row of its particle. */ along: number[] }
const POINT = 9;
export const linePoint = POINT;

export function startTrail(p: Vec3, time: number): Trail { return { pts: [p.x, p.y, p.z, time, 0], over: false }; }

/** Records where the particle is, if it has come far enough. */
export function extend(trail: Trail, p: Vec3, time: number, apart: number) {
  const a = trail.pts, o = a.length - STEP, f = Math.fround, x = f(p.x - a[o]), y = f(p.y - a[o + 1]), z = f(p.z - a[o + 2]), square = f(f(f(x * x) + f(y * y)) + f(z * z)), d = Math.hypot(x, y, z);
  // Not in the step of its birth, which is when its first point counts from.
  if (time > a[o + 3] && d > 0 && square >= f(f(apart) * f(apart))) a.push(p.x, p.y, p.z, time, a[o + 4] + d);
}

/** Forgets points that are too old, except the one that the tail lies on the way to. False when nothing is left. */
export function shorten(trail: Trail, time: number, lifetime: number): boolean {
  const a = trail.pts;
  // As Unity does it, as near as could be measured: with 32-bit numbers and one over the lifetime.
  const f = Math.fround, part = reciprocal(f(lifetime)), old = (at: number) => f(f(f(time) - f(a[at + 3])) * part) >= 1;
  let gone = 0;
  while (a.length - gone > STEP && old(gone + STEP)) gone += STEP;
  if (gone) a.splice(0, gone);
  return !trail.over || !old(a.length - STEP);
}

export function trailLifetime(c: ParticleSystemConfig, h: Head): number {
  const m = c.trails;
  return evalMinMax(m.lifetime, h.t, particleRandom(h.seed, Salt.TrailLife)) * h.life * (m.sizeAffectsLifetime ? h.size : 1);
}

const tint: Color = { r: 0, g: 0, b: 0, a: 0 }, along: Color = { r: 0, g: 0, b: 0, a: 0 };
/** Adds one line. `points` holds x, y, z of each point; size and colour belong to the particle at each point. */
export function addLine(out: Lines, c: ParticleSystemConfig, points: number[], who: (i: number) => Head, scale: number, travelled = 0) {
  const n = points.length / 3, m = c.trails;
  if (n < 2) return;
  const dist = [0];
  for (let i = 1; i < n; i++) dist.push(dist[i - 1] + Math.hypot(points[i * 3] - points[i * 3 - 3], points[i * 3 + 1] - points[i * 3 - 2], points[i * 3 + 2] - points[i * 3 - 1]));
  const all = dist[n - 1];
  if (!(all > 0)) return;
  for (let i = 0; i < n; i++) {
    const h = who(i), u = dist[i] / all, r = particleRandom(h.seed, Salt.TrailWidth);
    evalMinMaxGradient(m.colorOverLifetime, h.t, particleRandom(h.seed, Salt.Color), tint);
    evalMinMaxGradient(m.colorOverTrail, u, r, along);
    const base = m.inheritParticleColor ? h.color : null;
    const width = evalMinMax(m.widthOverTrail, u, r) * (m.sizeAffectsWidth ? h.size : 1) * scale;
    const at = m.textureMode === 'Stretch' ? u : m.textureMode === 'Tile' ? dist[i] : m.textureMode === 'Static' ? dist[i] - travelled : m.textureMode === 'DistributePerSegment' ? i / (n - 1) : i;
    out.data.push(points[i * 3], points[i * 3 + 1], points[i * 3 + 2], width,
      tint.r * along.r * (base ? base.r : 1), tint.g * along.g * (base ? base.g : 1), tint.b * along.b * (base ? base.b : 1), tint.a * along.a * (base ? base.a : 1), at * m.textureScale.x);
    out.along.push(u, h.row ?? 0);
  }
  out.ends.push(out.data.length / POINT);
}

/** The line of one particle: from where it is now back along the recorded points, cut off where they get too old. */
export function trailPoints(trail: Trail, head: Head, time: number, lifetime: number): number[] {
  const a = trail.pts, out = [head.x, head.y, head.z];
  for (let o = a.length - STEP; o >= 0; o -= STEP) {
    const age = time - a[o + 3];
    if (age <= lifetime) { out.push(a[o], a[o + 1], a[o + 2]); continue; }
    // The tail is on its way from this point to the next.
    const last = o + STEP < a.length, x = last ? a[o + 5] : head.x, y = last ? a[o + 6] : head.y, z = last ? a[o + 7] : head.z, young = last ? time - a[o + 8] : 0;
    const k = age > young ? (lifetime - young) / (age - young) : 0;
    if (k > 1e-6) out.push(x + (a[o] - x) * k, y + (a[o + 1] - y) * k, z + (a[o + 2] - z) * k);
    break;
  }
  return out;
}
export const travelledBy = (trail: Trail, h: Head) => {
  const a = trail.pts, o = a.length - STEP;
  return a[o + 4] + Math.hypot(h.x - a[o], h.y - a[o + 1], h.z - a[o + 2]);
};

export interface View { at: Vec3; right: Vec3; up: Vec3 }
export interface RibbonMesh { position: Float32Array; color: Float32Array; uv: Float32Array; index: Uint32Array }
const dot = (a: Vec3, x: number, y: number, z: number) => a.x * x + a.y * y + a.z * z;

/** Turns lines into strips that face the camera. Returns the number of indices. */
export function ribbon(lines: Lines, view: View, scaleV: number, out: RibbonMesh): number {
  const { data, ends } = lines;
  let start = 0, k = 0;
  for (const end of ends) {
    const n = end - start, sx: number[] = [], sy: number[] = [], len: number[] = [];
    const at = (i: number, f: number) => data[(start + i) * POINT + f];
    // Direction across each segment, on screen.
    for (let i = 0; i < n - 1; i++) {
      const tx = at(i, 0) - at(i + 1, 0), ty = at(i, 1) - at(i + 1, 1), tz = at(i, 2) - at(i + 1, 2);
      const vx = at(i, 0) - view.at.x, vy = at(i, 1) - view.at.y, vz = at(i, 2) - view.at.z;
      const cx = vy * tz - vz * ty, cy = vz * tx - vx * tz, cz = vx * ty - vy * tx;
      let x = dot(view.right, cx, cy, cz), y = dot(view.up, cx, cy, cz);
      const l = Math.hypot(x, y), long = Math.hypot(tx, ty, tz);
      len.push(long);
      if (long < 1e-7) { x = NaN; y = NaN; } else if (l < 1e-7) { x = Math.SQRT1_2; y = -Math.SQRT1_2; } else { x /= l; y /= l; }
      sx.push(x); sy.push(y);
    }
    for (let i = n - 2; i >= 0; i--) if (Number.isNaN(sx[i])) { const j = i + 1 < n - 1 ? i + 1 : i; sx[i] = Number.isNaN(sx[j]) ? 0 : sx[j]; sy[i] = Number.isNaN(sy[j]) ? 1 : sy[j]; }
    // Segments shorter than the strip is wide are smoothed, by the widest place of the line: each with the one before, already smoothed, by its own length, and with the one after by that one's.
    const qx: number[] = [], qy: number[] = [], nx: number[] = [], ny: number[] = [], wide = Array.from({ length: n }, (_, i) => at(i, 3)).reduce((x, y) => Math.max(x, y), 1e-6), blend = (i: number) => Math.min(0.5, Math.max(0, 1 - len[i] / wide / 2));
    for (let i = 0; i < n - 1; i++) {
      let x = sx[i], y = sy[i];
      if (i) {
        const w = blend(i) / (1 - blend(i));
        x += (qx[i - 1] - x) * w; y += (qy[i - 1] - y) * w;
        const whole = Math.hypot(x, y) || 1;
        x /= whole; y /= whole;
      }
      if (i < n - 2) { const w = blend(i + 1); x += (sx[i + 1] - x) * w; y += (sy[i + 1] - y) * w; }
      qx.push(x); qy.push(y);
      const l = Math.hypot(x, y);
      nx.push(l > 1e-6 ? x / l : sx[i]); ny.push(l > 1e-6 ? y / l : sy[i]);
    }
    for (let i = 0; i < n; i++) {
      const b = Math.min(i, n - 2), a = Math.max(0, i - 1);
      let x = nx[b], y = ny[b], far = 1;
      if (a !== b && i < n - 1) {
        const same = nx[a] * nx[b] + ny[a] * ny[b], k = Math.min(1, (1 - same) * 100) / 2;
        x = nx[a] + (nx[b] - nx[a]) * k; y = ny[a] + (ny[b] - ny[a]) * k;
        const l = Math.hypot(x, y);
        if (l > 1e-4) { x /= l; y /= l; } else { x = nx[a]; y = ny[a]; }
        // Corners reach further out, as far as the segment before the last one is long enough. Measured.
        const room = 1.5 * len[Math.max(0, i - 2)] / Math.max(1e-6, at(i, 3));
        far = Math.min(Math.max(1, room), 1 / Math.max(1e-3, x * nx[b] + y * ny[b]));
      }
      const half = at(i, 3) / 2 * far, r = view.right, u = view.up, v = (start + i) * 2;
      const ox = (r.x * x + u.x * y) * half, oy = (r.y * x + u.y * y) * half, oz = (r.z * x + u.z * y) * half;
      for (const s of [0, 1]) {
        const j = v + s, d = s ? 1 : -1;
        out.position[j * 3] = at(i, 0) + ox * d; out.position[j * 3 + 1] = at(i, 1) + oy * d; out.position[j * 3 + 2] = at(i, 2) + oz * d;
        for (let c = 0; c < 4; c++) out.color[j * 4 + c] = at(i, 4 + c);
        out.uv[j * 2] = at(i, 8); out.uv[j * 2 + 1] = s ? 0 : scaleV;
      }
      if (i < n - 1) for (const j of [0, 1, 2, 1, 3, 2]) out.index[k++] = v + j;
    }
    start = end;
  }
  return k;
}
