import { CLIP_CHANNELS, type ParticleSystemConfig, type Vec3 } from './types';
import type { Rng } from './rng';
import { images, pixelAt } from './images';
import { meshSize, submesh } from './meshes';
import { onSurface, ownSurface, type Surface } from './surface';
import { normalize, quatEuler, rotate } from './math';

const RAD = Math.PI / 180;

function onSphere(rng: Rng): Vec3 {
  const z = rng.next() * 2 - 1, a = rng.next() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  return { x: r * Math.cos(a), y: r * Math.sin(a), z };
}

const lerpDir = (a: Vec3, b: Vec3, t: number) =>
  normalize({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/** Direction in a cone: `f` is 0 on the axis, 1 at the rim. */
function inCone(angle: number, a: number, f: number): Vec3 {
  const t = f * Math.tan(Math.min(angle, 89.9) * RAD);
  return normalize({ x: Math.cos(a) * t, y: Math.sin(a) * t, z: 1 });
}

/** Which particle of its step this is, and how far the arc and the edge have come when it is born. */
export interface Turn { index: number; of: number; arc: number; radius: number; /** Particles born before, for a mesh whose vertices take turns. */ vertex?: number }

/** Place along an arc or an edge, 0..1. `phase` counts rounds. Measured, docs/BENCH.md. */
export function along(mode: ParticleSystemConfig['shape']['arcMode'], spread: number, phase: number, t: Turn, closed: boolean, rng: Rng): number {
  const snap = (v: number) => (spread > 0 ? Math.floor(v / spread) * spread : v);
  switch (mode) {
    case 'Random': return snap(rng.next());
    // The rounds so far are snapped as a whole, so where a step does not fit into 1 the places move on every round.
    case 'Loop': { const p = snap(phase); return p - Math.floor(p); }
    case 'PingPong': { const q = snap(phase), p = q - Math.floor(q / 2) * 2; return p > 1 ? 2 - p : p; }
    case 'BurstSpread': return snap(t.index / (closed || spread > 0 ? t.of : Math.max(1, t.of - 1)));
  }
}
const ONE: Turn = { index: 0, of: 1, arc: 0, radius: 0 };

export interface Sample { pos: Vec3; dir: Vec3; /** What the shape's texture and the mesh say, 0..1. */ color?: [number, number, number, number] }

/** Somewhere on a mesh: [position, normal, texture coordinates]. */
function onMesh(s: ParticleSystemConfig['shape'], rng: Rng, turn: Turn, on: Surface | undefined): { pos: Vec3; dir: Vec3; u: number; v: number; color?: Sample['color'] } {
  const m = on?.mesh, n = !m ? 0 : m.positions.length / 3, next = turn.vertex ?? 0;
  let corners = [0, 0, 0], share = [1, 0, 0], triangle = 0;
  if (!m || !on || !m.triangles.length) return { pos: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 }, u: 0, v: 0 };
  const part = submesh(m, s.useMeshMaterialIndex ? s.meshMaterialIndex : 0);
  if (!s.useMeshMaterialIndex) part[1] = m.triangles.length / 3;
  if (s.meshShapeType === 'Vertex') {
    // At random: any corner of any triangle.
    const [from, to] = part, pick = () => { const at = from * 3 + Math.floor(rng.next() * (to - from) * 3); triangle = Math.floor(at / 3); return at; };
    corners[0] = s.meshSpawnMode === 'Random' ? m.triangles[pick()] : s.meshSpawnMode === 'Loop' ? next % n : pingPong(next, turn.index, n);
  } else {
    // By area, for edges too.
    const { areas } = meshSize(m), before = part[0] ? areas[part[0] - 1] : 0, want = before + rng.next() * (areas[part[1] - 1] - before);
    let lo = part[0], hi = part[1] - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (areas[mid] > want) hi = mid; else lo = mid + 1; }
    corners = m.triangles.slice(lo * 3, lo * 3 + 3); triangle = lo;
    if (s.meshShapeType === 'Edge') { const e = Math.floor(rng.next() * 3), t = rng.next(); share = [0, 0, 0]; share[e] = 1 - t; share[(e + 1) % 3] = t; }
    else { let a = rng.next(), b = rng.next(); if (a + b > 1) { a = 1 - a; b = 1 - b; } share = [1 - a - b, a, b]; }
  }
  const mix = (list: number[], size: number, k: number) => corners.reduce((sum, c, i) => sum + (share[i] ? list[c * size + k] * share[i] : 0), 0);
  let color: Sample['color'];
  // Measured: vertices that take turns leave the material's colour out.
  // Measured: each corner's share counts in whole 255ths, rounded down.
  if (s.useMeshColors) { if (m.colors) color = [0, 1, 2, 3].map(k => corners.reduce((sum, c, i) => sum + Math.floor(share[i] * 255 + 1e-6) * m.colors![c * 4 + k], 0) / 255) as Sample['color']; else if (on.color && (s.meshShapeType !== 'Vertex' || s.meshSpawnMode === 'Random')) color = [...on.color[Math.min(on.color.length, m.groups?.filter(g => g <= triangle).length ?? 1) - 1]] as Sample['color']; }
  const moved = on.vertex && corners.map((c, i) => share[i] ? on.vertex!(c) : []), place = (k: number) => moved ? moved.reduce((sum, v, i) => sum + (share[i] ? v[k] * share[i] : 0), 0) : mix(k < 3 ? m.positions : m.normals, 3, k % 3);
  // Measured: the offset goes by the mixed normal as it is, which is shorter than 1 between corners.
  const n3 = { x: place(3), y: place(4), z: place(5) }, dir = normalize(n3), o = s.normalOffset;
  return { pos: { x: place(0) + n3.x * o, y: place(1) + n3.y * o, z: place(2) + n3.z * o }, dir, u: mix(m.uvs, 2, 0), v: mix(m.uvs, 2, 1), color };
}

/** Measured: Unity takes newborns by fours. From the second four on, each goes on by four from the one before it, always upwards, and turns back once at the end. */
export function pingPong(next: number, index: number, n: number): number {
  const turned = (v: number) => (v < n ? v : Math.max(0, 2 * n - 1 - v));
  let v = turned((next - (index & ~3)) % (2 * n));
  for (let i = index >> 2; i > 0; i--) v = turned(v + 4);
  return v;
}

/** Samples a spawn position and direction in the emitter's local space (+Z forward). Null where the texture clips. */
export function sampleShape(s: ParticleSystemConfig['shape'], rng: Rng, turn = ONE, surface = ownSurface(s)): Sample | null {
  if (!s.enabled) return { pos: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 } };
  // u and v: place on the shape's texture (measured, docs/BENCH.md).
  let pos: Vec3 = { x: 0, y: 0, z: 0 }, dir: Vec3 = { x: 0, y: 0, z: 1 }, u = 0, v = 0, own: Sample['color'];
  const round = (d: Vec3) => { const a = Math.atan2(d.y, d.x) / 2 / Math.PI; return a < 0 ? a + 1 : a; };
  // Speed counts in full circles per second, whatever the arc.
  const onArc = () => along(s.arcMode, s.arcSpread, turn.arc * 360 / Math.max(1e-3, s.arc), turn, s.arc >= 360, rng) * s.arc * RAD;
  const inner = 1 - s.radiusThickness;
  if (onSurface(s)) ({ pos, dir, u, v, color: own } = onMesh(s, rng, turn, surface));
  switch (s.shapeType) {
    case 'Sphere':
    case 'Hemisphere': {
      dir = onSphere(rng);
      if (s.shapeType === 'Hemisphere') dir.z = Math.abs(dir.z);
      const f = Math.cbrt(inner ** 3 + (1 - inner ** 3) * rng.next()) * s.radius;
      pos = { x: dir.x * f, y: dir.y * f, z: dir.z * f };
      u = round(dir); v = 0.5 + dir.z / 2;
      break;
    }
    case 'Cone': {
      const a = onArc();
      const f = Math.sqrt(inner * inner + (1 - inner * inner) * rng.next());
      dir = inCone(s.angle, a, f);
      pos = { x: Math.cos(a) * f * s.radius, y: Math.sin(a) * f * s.radius, z: 0 };
      u = 0.5 + Math.cos(a) * f * f / 2; v = 0.5 + Math.sin(a) * f * f / 2;
      if (s.coneEmitFrom === 'Volume') {
        const h = rng.next() * s.length;
        pos = { x: pos.x + dir.x * h, y: pos.y + dir.y * h, z: dir.z * h };
      }
      break;
    }
    case 'Circle': {
      const a = onArc();
      const f = Math.sqrt(inner * inner + (1 - inner * inner) * rng.next()) * s.radius;
      dir = { x: Math.cos(a), y: Math.sin(a), z: 0 };
      pos = { x: dir.x * f, y: dir.y * f, z: 0 };
      if (s.radius) { u = 0.5 + pos.x / s.radius / 2; v = 0.5 + pos.y / s.radius / 2; }
      break;
    }
    case 'Donut': {
      const a = onArc(), b = rng.next() * Math.PI * 2, f = (inner + (1 - inner) * rng.next()) * s.donutRadius;
      dir = { x: Math.cos(a) * Math.cos(b), y: Math.sin(a) * Math.cos(b), z: Math.sin(b) };
      pos = { x: Math.cos(a) * s.radius + dir.x * f, y: Math.sin(a) * s.radius + dir.y * f, z: dir.z * f };
      if (s.donutRadius) { u = 0.5 + Math.cos(b) * f / s.donutRadius / 2; v = 0.5 + Math.sin(b) * f / s.donutRadius / 2; }
      break;
    }
    case 'SingleSidedEdge':
      u = along(s.radiusMode, s.radiusSpread, turn.radius, turn, false, rng);
      pos = { x: (u * 2 - 1) * s.radius, y: 0, z: 0 };
      dir = { x: 0, y: 1, z: 0 };
      break;
    case 'Rectangle':
      pos = { x: rng.next() - 0.5, y: rng.next() - 0.5, z: 0 };
      dir = { x: 0, y: 0, z: 1 }; u = pos.x + 0.5; v = pos.y + 0.5;
      break;
    case 'Box': {
      const p = [rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5];
      const pinned = s.boxEmitFrom === 'Volume' ? 0 : s.boxEmitFrom === 'Shell' ? 1 : 2;
      const first = Math.floor(rng.next() * 3);
      for (let i = 0; i < pinned; i++) p[(first + i) % 3] = rng.next() < 0.5 ? -0.5 : 0.5;
      pos = { x: p[0], y: p[1], z: p[2] };
      dir = { x: 0, y: 0, z: 1 }; u = pos.x + 0.5; v = pos.y + 0.5;
      break;
    }
  }
  const picture = s.texture ? images.get(s.texture) : undefined;
  let color: Sample['color'];
  if (picture) {
    color = pixelAt(picture, u - Math.floor(u) || (u > 0 ? 1 : 0), v - Math.floor(v) || (v > 0 ? 1 : 0), s.textureBilinearFiltering);
    if (color[CLIP_CHANNELS.indexOf(s.textureClipChannel)] < s.textureClipThreshold) return null;
    if (!s.textureColorAffectsParticles) color[0] = color[1] = color[2] = 1;
    if (!s.textureAlphaAffectsParticles) color[3] = 1;
  }
  if (own) color = color ? [color[0] * own[0], color[1] * own[1], color[2] * own[2], color[3] * own[3]] : own;
  if (s.sphericalDirectionAmount > 0) dir = lerpDir(dir, normalize(pos), s.sphericalDirectionAmount);
  if (s.randomDirectionAmount > 0) {
    // A cone randomises within its own angle, other shapes over the whole sphere.
    dir = lerpDir(dir, s.shapeType === 'Cone' ? inCone(s.angle, rng.next() * Math.PI * 2, Math.sqrt(rng.next())) : onSphere(rng), s.randomDirectionAmount);
  }
  if (s.randomPositionAmount > 0) {
    // Up to the amount along each axis: a cube, not a ball.
    const o = () => (rng.next() * 2 - 1) * s.randomPositionAmount;
    pos = { x: pos.x + o(), y: pos.y + o(), z: pos.z + o() };
  }
  const q = quatEuler(s.rotation);
  const rp = rotate(q, { x: pos.x * s.scale.x, y: pos.y * s.scale.y, z: pos.z * s.scale.z });
  return {
    pos: { x: rp.x + s.position.x, y: rp.y + s.position.y, z: rp.z + s.position.z },
    // Measured: the scale turns the direction, but does not change the speed.
    dir: rotate(q, normalize({ x: dir.x * s.scale.x, y: dir.y * s.scale.y, z: dir.z * s.scale.z })), color,
  };
}
