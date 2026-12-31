import type { Vec3 } from './types';

/** Unity's axes and winding: front faces are clockwise. Vertices are shared, so there are three numbers per position. */
export interface MeshData { name: string; positions: number[]; normals: number[]; uvs: number[]; triangles: number[];
  /** A second set, if there is one that differs. Only Unity's own cube has it here. */
  uvs2?: number[];
  uvs3?: number[]; uvs4?: number[];
  /** Its own, four per vertex, or none at all if empty. Not given: worked out, see tangents(). */
  tangents?: number[];
  /** It came without normals; those here are from its faces. */
  bare?: boolean;
  /** Four per vertex, 0..1. */
  colors?: number[];
  /** First triangle of each submesh, if there is more than one. */
  groups?: number[];
}
/** First triangle of a submesh and the one after its last. An index that is too high stands for the last submesh. */
export function submesh(m: MeshData, index: number): [from: number, to: number] {
  const g = m.groups ?? [0], i = Math.min(g.length - 1, Math.max(0, index));
  return [g[i], g[i + 1] ?? m.triangles.length / 3];
}

export const BUILTIN_MESHES = ['Cube', 'Sphere', 'Capsule', 'Cylinder', 'Quad', 'Plane'] as const;

const empty = (name: string): MeshData => ({ name, positions: [], normals: [], uvs: [], triangles: [] });
const vertex = (m: MeshData, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) =>
  (m.positions.push(x, y, z), m.normals.push(nx, ny, nz), m.uvs.push(u, v), m.positions.length / 3 - 1);

/** Straight lines through [at, value] points, 11.25 degrees apart from pole to pole. */
const alongLatitude = (table: number[]) => (degrees: number) => {
  const at = Math.min(table.length - 1.000001, Math.max(0, (degrees + 90) / 180 * (table.length - 1))), i = Math.floor(at);
  return table[i] + (table[i + 1] - table[i]) * (at - i);
};
// Measured on Unity's own meshes, whose texture is squeezed towards the poles.
const SPHERE_V = alongLatitude([0.02, 0.109, 0.171, 0.2305, 0.28, 0.324, 0.3795, 0.4385, 0.5009, 0.563, 0.6225, 0.678, 0.725, 0.764, 0.815, 0.904, 0.973]);
const CAPSULE_V = alongLatitude([0.0015, 0.012, 0.0272, 0.049, 0.08, 0.1175, 0.1595, 0.205, 0.2537]);
/** Places of the lines on each face of the cube that the sphere is blown up from, by their own number and that of the line across, from the middle. */
const LINES = [[0, 0, 0, 0, 0], [0.207, 0.207, 0.21, 0.223, 0.254], [0.4275, 0.427, 0.433, 0.455, 0.515], [0.681, 0.681, 0.686, 0.704, 0.779], [1, 1, 1, 1, 1]];
const line = (i: number, across: number) => Math.sign(i - 4) * LINES[Math.abs(i - 4)][Math.abs(across - 4)];

/** A cube of 8 x 8 squares a side, blown up. A capsule is one that has been pulled apart in the middle. */
function ball(name: string, pulled: boolean): MeshData {
  const m = empty(name), known = new Map<string, number>();
  const round = (p: Vec3) => (Math.atan2(p.z, p.x) / 2 / Math.PI + (pulled ? 1 : 0.5)) % 1;
  const at = (p: Vec3, half: number, seam: number) => {
    const lon = round(p), lat = Math.asin(Math.max(-1, Math.min(1, p.y))) * 180 / Math.PI;
    // The texture has an edge there: the triangle tells which side of it the point is on. A pole takes its middle.
    let u = Math.hypot(p.x, p.z) < 1e-6 ? seam : lon;
    if (u - seam > 0.5) u -= 1; else if (seam - u > 0.5) u += 1;
    const v = !pulled ? SPHERE_V(lat) : half < 0 ? CAPSULE_V(lat * 2 + 90) : 1 - CAPSULE_V(90 - lat * 2);
    const key = [p.x, p.y, p.z, u, half].map(n => (n + 0).toFixed(4)).join();
    let i = known.get(key);
    if (i === undefined) known.set(key, i = vertex(m, p.x / 2, p.y / 2 + (pulled ? half / 2 : 0), p.z / 2, p.x, p.y, p.z, u * 0.9992 - 0.0009, v));
    return i;
  };
  const triangle = (a: Vec3, b: Vec3, c: Vec3) => {
    const mid = { x: a.x + b.x + c.x, y: a.y + b.y + c.y, z: a.z + b.z + c.z }, half = mid.y < 0 ? -1 : 1, seam = round(mid);
    // Clockwise from outside.
    const turn = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y), turnY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z), turnZ = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const order = turn * mid.x + turnY * mid.y + turnZ * mid.z > 0 ? [a, b, c] : [a, c, b];
    m.triangles.push(...order.map(p => at(p, half, seam)));
  };
  for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
    const point = (i: number, j: number): Vec3 => {
      const a = line(i, j), b = line(j, i), l = Math.hypot(1, a, b), p = [0, 0, 0];
      p[axis] = side / l; p[(axis + 1) % 3] = a / l; p[(axis + 2) % 3] = b / l;
      return { x: p[0], y: p[1], z: p[2] };
    };
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const a = point(i, j), b = point(i + 1, j), c = point(i + 1, j + 1), d = point(i, j + 1);
      if (axis === 0 ? side > 0 : axis === 2 && side < 0) { triangle(a, b, c); triangle(a, c, d); } else { triangle(a, b, d); triangle(b, c, d); }
    }
  }
  if (pulled) for (let k = 0; k < 32; k++) {
    const point = (i: number): Vec3 => {
      const n = ((i % 32) + 32) % 32, side = Math.floor(n / 8), t = line(n % 8, 4), l = Math.hypot(1, t), c = [[1, t], [-t, 1], [-1, -t], [t, -1]][side];
      return { x: c[0] / l, y: 0, z: c[1] / l };
    };
    const a = point(k), b = point(k + 1), seam = round({ x: a.x + b.x, y: 0, z: a.z + b.z }), low = [at(a, -1, seam), at(b, -1, seam)], high = [at(a, 1, seam), at(b, 1, seam)];
    m.triangles.push(low[0], high[0], high[1], low[0], high[1], low[1]);
  }
  return m;
}

function cylinder(): MeshData {
  const m = empty('Cylinder');
  for (let k = 0; k < 20; k++) {
    const ends = [k, k + 1].map(i => { const a = i * Math.PI / 10; return [Math.cos(a), Math.sin(a), 0.0007 + 0.0999 * (i - (k < 10 ? 0 : 10))]; });
    const [a, b, c, d] = ends.flatMap(([x, z, u]) => [vertex(m, x / 2, -1, z / 2, x, 0, z, u, 0.0005), vertex(m, x / 2, 1, z / 2, x, 0, z, u, 0.9994)]);
    m.triangles.push(a, b, d, a, d, c);
  }
  for (const y of [-1, 1]) {
    const mid = vertex(m, 0, y, 0, 0, y, 0, 0.5, 0.5), rim = Array.from({ length: 20 }, (_, i) => { const x = Math.cos(i * Math.PI / 10), z = Math.sin(i * Math.PI / 10); return vertex(m, x / 2, y, z / 2, 0, y, 0, 0.5 - y * 0.4961 * x, 0.5 - 0.4961 * z); });
    rim.forEach((r, i) => m.triangles.push(mid, ...(y > 0 ? [rim[(i + 1) % 20], r] : [r, rim[(i + 1) % 20]])));
  }
  return m;
}

/** Where each face of Unity's cube lies on a lightmap: the corner at 0, the ways of U and of V. */
const LIGHTMAP = [[0.691, 0.3472, 1, 0, 0, 1], [0.3097, 0.6528, -1, 0, 0, -1], [0.3472, 0.3472, 1, 0, 0, 1], [0.3472, 0.0041, 1, 0, 0, 1], [0.6903, 0.3097, 0, -1, 1, 0], [0.3097, 0.0041, 0, 1, -1, 0]];
function box(): MeshData {
  const m = empty('Cube');
  m.uvs2 = LIGHTMAP.flatMap(([x, y, a, b, c, d]) => [[0, 0], [1, 0], [0, 1], [1, 1]].flatMap(([u, v]) => [x + 0.3056 * (a * u + c * v), y + 0.3056 * (b * u + d * v)]));
  // Four corners of each face, bottom left first as the texture goes, seen from outside.
  const faces: [number[], number[], number[]][] = [[[0, 0, 1], [-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [-1, 0, 0], [0, 0, -1]], [[0, 0, -1], [-1, 0, 0], [0, -1, 0]], [[0, -1, 0], [-1, 0, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, -1], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]]];
  for (const [n, r, u] of faces) {
    const [a, b, c, d] = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => vertex(m, (n[0] + r[0] * x + u[0] * y) / 2, (n[1] + r[1] * x + u[1] * y) / 2, (n[2] + r[2] * x + u[2] * y) / 2, n[0], n[1], n[2], (x + 1) / 2, (y + 1) / 2));
    m.triangles.push(a, c, d, a, d, b);
  }
  return m;
}

function plane(): MeshData {
  const m = empty('Plane');
  for (let j = 0; j <= 10; j++) for (let i = 0; i <= 10; i++) vertex(m, 5 - i, 0, 5 - j, 0, 1, 0, i / 10, j / 10);
  for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) { const a = j * 11 + i; m.triangles.push(a, a + 11, a + 12, a, a + 12, a + 1); }
  return m;
}
function quad(): MeshData {
  const m = empty('Quad');
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) vertex(m, x - 0.5, y - 0.5, 0, 0, 0, -1, x, y);
  m.triangles.push(0, 3, 1, 3, 0, 2);
  return m;
}

/** An OBJ file, as "data:model/obj;name=<name, escaped>;base64,<file>". */
export const OBJ_REF = /^data:model\/obj;name=[\w%.~!*'() -]*;base64,[\w+/=]+$/;
export const MAX_VERTICES = 65535;
/** Colour behind a place, with alpha if there is a seventh number. */
const paint = (p: number[]) => (p.length >= 6 ? [...p.slice(3, 6), p[6] ?? 1].map(x => Math.min(1, Math.max(0, x))) : [1, 1, 1, 1]);
/** Text of a Wavefront OBJ. As Unity does, x is mirrored: the format is right-handed. Throws a message for the user. */
export function parseObj(text: string, name: string): MeshData {
  const m = empty(name), known = new Map<string, number>(), v: number[][] = [], vt: number[][] = [], vn: number[][] = [];
  // Written by unity-package/: vertex n is the n-th v, vt and vn, and stays the n-th, for shapes emit by that order.
  const ordered = text.startsWith('# UnityParticleWeb: one vertex per line');
  let bare = false, painted = false, group = '', laid = false;
  // One submesh for each material, in the order of their first use.
  const parts = new Map<string, number[]>(), colors: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [kind, ...rest] = line.replace(/#.*/, '').trim().split(/\s+/);
    if (kind === 'v' || kind === 'vt' || kind === 'vn') {
      const n = rest.map(Number);
      if (n.length < (kind === 'vt' ? 1 : 3) || n.some(x => !Number.isFinite(x))) throw new Error('OBJ 檔案的數值有錯');
      if (kind === 'v' && n.length >= 6) painted = true;
      (kind === 'v' ? v : kind === 'vt' ? vt : vn).push(n);
    } else if (kind === 'usemtl') group = rest.join(' ');
    else if (kind === 'f') {
      if (ordered && !laid) {
        laid = true;
        if (v.length > MAX_VERTICES) throw new Error(`模型超過 ${MAX_VERTICES} 個頂點，請先簡化`);
        v.forEach((p, i) => { const n = vn[i], t = vt[i] ?? [0, 0]; vertex(m, -p[0], p[1], p[2], n ? -n[0] : 0, n ? n[1] : 0, n ? n[2] : 0, t[0], t[1] ?? 0); colors.push(...paint(p)); });
      }
      const corners = rest.map(c => {
        if (ordered) { const i = parseInt(c) - 1; if (!v[i]) throw new Error('OBJ 檔案的面指到不存在的頂點'); if (!vn[i]) bare = true; return i; }
        const [a, b, n] = c.split('/').map(x => (x ? Number(x) : 0)), pick = (list: number[][], i = 0) => list[i < 0 ? list.length + i : i - 1];
        const p = pick(v, a), t = pick(vt, b) ?? [0, 0], normal = pick(vn, n);
        if (!p) throw new Error('OBJ 檔案的面指到不存在的頂點');
        if (!normal) bare = true;
        let i = known.get(c);
        if (i === undefined || a < 0) known.set(c, i = vertex(m, -p[0], p[1], p[2], normal ? -normal[0] : 0, normal ? normal[1] : 0, normal ? normal[2] : 0, t[0], t[1] ?? 0));
        if (colors.length < m.positions.length / 3 * 4) colors.push(...paint(p));
        return i;
      });
      for (let i = 2; i < corners.length; i++) { const list = parts.get(group); if (list) list.push(corners[0], corners[i], corners[i - 1]); else parts.set(group, [corners[0], corners[i], corners[i - 1]]); }
      if (m.positions.length / 3 > MAX_VERTICES) throw new Error(`模型超過 ${MAX_VERTICES} 個頂點，請先簡化`);
    }
  }
  if (ordered) {
    // What the format has no place for stands in comments, in Unity's own axes.
    const more = (tag: string, size: number) => {
      const out: number[] = [];
      for (const [, rest] of text.matchAll(new RegExp(`^#${tag} (.*)$`, 'gm'))) { const n = rest.trim().split(/\s+/).map(Number); if (n.length !== size || n.some(x => !Number.isFinite(x))) throw new Error('OBJ 檔案的數值有錯'); out.push(...n); }
      if (out.length && out.length !== v.length * size) throw new Error('OBJ 檔案的頂點資料不完整');
      return out;
    };
    if (/^#no tangents/m.test(text)) m.tangents = []; else { const t = more('t', 4); if (t.length) m.tangents = t; }
    for (const k of [2, 3, 4] as const) { const uv = more(`uv${k}`, 2); if (uv.length) m[`uvs${k}`] = uv; }
    if (!vn.length) m.bare = true;
  }
  const starts: number[] = [];
  for (const list of parts.values()) { starts.push(m.triangles.length / 3); for (const i of list) m.triangles.push(i); }
  if (starts.length > 1) m.groups = starts;
  if (painted) m.colors = colors;
  if (!m.triangles.length) throw new Error('OBJ 檔案裡沒有任何面');
  if (bare) smooth(m);
  return m;
}
/** Normals from the faces around each place. */
function smooth(m: MeshData) {
  const at = (i: number) => m.positions.slice(i * 3, i * 3 + 3), key = (i: number) => at(i).join(), sum = new Map<string, number[]>();
  for (let i = 0; i < m.triangles.length; i += 3) {
    const [a, b, c] = m.triangles.slice(i, i + 3).map(at), e = b.map((x, k) => x - a[k]), f = c.map((x, k) => x - a[k]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    for (let k = 0; k < 3; k++) { const id = key(m.triangles[i + k]), s = sum.get(id) ?? [0, 0, 0]; sum.set(id, s.map((x, j) => x + n[j])); }
  }
  for (let i = 0; i < m.positions.length / 3; i++) { const n = sum.get(key(i)) ?? [0, 1, 0], l = Math.hypot(...n) || 1; for (let k = 0; k < 3; k++) m.normals[i * 3 + k] = n[k] / l; }
}
function fromFile(ref: string): MeshData {
  if (!OBJ_REF.test(ref)) return empty('');
  try { return parseObj(atob(ref.slice(ref.indexOf(',') + 1)), meshName(ref)); } catch { return empty(''); }
}
export function meshName(ref: string): string {
  if (ref.startsWith('builtin:')) return ref.slice(8);
  try { return decodeURIComponent(/;name=([^;]*);/.exec(ref)?.[1] ?? '') || 'Mesh'; } catch { return 'Mesh'; }
}

const MAKERS: Record<string, () => MeshData> = { Cube: box, Sphere: () => ball('Sphere', false), Capsule: () => ball('Capsule', true), Cylinder: cylinder, Quad: quad, Plane: plane };
const cache = new Map<string, MeshData>();
let nextMesh = 0;
const runtimeMeshes = new Map<string, MeshData>();
/** Registers an in-memory mesh for the lifetime of its views. Release after disposing them. */
export function registerMesh(mesh: MeshData) {
  const ref = 'runtime:' + (++nextMesh);
  runtimeMeshes.set(ref, mesh);
  return { ref, dispose: () => runtimeMeshes.delete(ref) };
}
/** Runtime meshes, built-ins and OBJ files. Unknown references have no triangles. */
/** Every mesh of a renderer, of which each particle gets one. */
export const meshesOf = (r: { mesh: string; moreMeshes: string[] }): string[] => [r.mesh, ...r.moreMeshes];

export function getMesh(ref: string): MeshData {
  if (ref.startsWith('runtime:')) return runtimeMeshes.get(ref) ?? empty('');
  let m = cache.get(ref);
  if (!m) cache.set(ref, m = ref.startsWith('builtin:') ? MAKERS[ref.slice(8)]?.() ?? empty('') : fromFile(ref));
  return m;
}

export interface MeshSize { center: Vec3; half: Vec3; /** Running total of the triangles' areas. */ areas: number[] }
const sizes = new WeakMap<MeshData, MeshSize>();
export function meshSize(m: MeshData): MeshSize {
  let out = sizes.get(m);
  if (!out) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], areas: number[] = [], p = m.positions, t = m.triangles;
    for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); }
    let total = 0;
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [t[i] * 3, t[i + 1] * 3, t[i + 2] * 3], e = [0, 1, 2].map(k => p[b + k] - p[a + k]), f = [0, 1, 2].map(k => p[c + k] - p[a + k]);
      areas.push(total += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2);
    }
    const v = (g: (k: number) => number): Vec3 => (p.length ? { x: g(0), y: g(1), z: g(2) } : { x: 0, y: 0, z: 0 });
    sizes.set(m, out = { center: v(k => (lo[k] + hi[k]) / 2), half: v(k => (hi[k] - lo[k]) / 2), areas });
  }
  return out;
}

const partSizes = new WeakMap<MeshData, MeshSize[]>();
/** Of the vertices that one submesh uses. */
export function submeshSize(m: MeshData, index: number): MeshSize {
  if (!m.groups) return meshSize(m);
  const known = partSizes.get(m) ?? [], i = Math.min(m.groups.length - 1, Math.max(0, index)), [from, to] = submesh(m, i);
  if (!partSizes.has(m)) partSizes.set(m, known);
  return known[i] ??= meshSize({ ...m, positions: m.triangles.slice(from * 3, to * 3).flatMap(v => m.positions.slice(v * 3, v * 3 + 3)), triangles: [] });
}

const cachedTangents = new WeakMap<MeshData, number[]>();
/** Four per vertex: the way in which U grows, and the side on which V does. Unity gets the same ones, so that normal maps agree. */
export function tangents(m: MeshData): number[] {
  if (m.tangents) return m.tangents;
  const known = cachedTangents.get(m);
  if (known) return known;
  const n = m.positions.length / 3, us = new Float64Array(n * 3), vs = new Float64Array(n * 3), out: number[] = [];
  for (let i = 0; i < m.triangles.length; i += 3) {
    const [a, b, c] = m.triangles.slice(i, i + 3), at = (p: number, q: number, k: number) => m.positions[p * 3 + k] - m.positions[q * 3 + k];
    const u1 = m.uvs[b * 2] - m.uvs[a * 2], v1 = m.uvs[b * 2 + 1] - m.uvs[a * 2 + 1], u2 = m.uvs[c * 2] - m.uvs[a * 2], v2 = m.uvs[c * 2 + 1] - m.uvs[a * 2 + 1], det = u1 * v2 - u2 * v1;
    if (Math.abs(det) < 1e-12) continue;
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) {
      us[p * 3 + k] += (at(b, a, k) * v2 - at(c, a, k) * v1) / det;
      vs[p * 3 + k] += (at(c, a, k) * u1 - at(b, a, k) * u2) / det;
    }
  }
  for (let i = 0; i < n; i++) {
    const [x, y, z] = m.normals.slice(i * 3, i * 3 + 3), u = [...us.subarray(i * 3, i * 3 + 3)], d = x * u[0] + y * u[1] + z * u[2];
    let t = [u[0] - x * d, u[1] - y * d, u[2] - z * d], l = Math.hypot(...t);
    if (l < 1e-9) { t = Math.abs(x) < 0.9 ? [1 - x * x, -x * y, -x * z] : [-y * x, 1 - y * y, -y * z]; l = Math.hypot(...t); }
    t = t.map(v => v / l);
    const side = (y * t[2] - z * t[1]) * vs[i * 3] + (z * t[0] - x * t[2]) * vs[i * 3 + 1] + (x * t[1] - y * t[0]) * vs[i * 3 + 2];
    out.push(...t, side < 0 ? -1 : 1);
  }
  cachedTangents.set(m, out);
  return out;
}
