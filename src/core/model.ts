import type { Quat } from './math';
import { apply, matMul, mul, turnScale, type Mat3 } from './math';
import type { MeshData } from './meshes';
import type { Placement } from './hierarchy';
import type { Color, SourceConfig, Vec3 } from './types';

// A character or other model as it is after import, in Unity's axes. Whatever reads FBX or GLB turns it into this.

export interface ModelNode { name: string; parent: number; t: Vec3; r: Quat; s: Vec3 }
export interface Skin {
  /** Nodes, in the order that `indices` counts them. */
  bones: number[];
  /** Mesh to bone in the bind pose: 3 rows of 4 for every bone. */
  bind: number[];
  /** The root bone, or -1. */
  root: number;
  /** Four of each for every vertex. */
  indices: number[]; weights: number[];
}
export interface ModelMesh { name: string; node: number; mesh: MeshData; skin?: Skin; /** One for each submesh. */ looks: Look[] }
/** Texture reference, or '' for none. */
export interface Look { color: Color; map: string }
export const MAX_MODEL_VERTICES = 200000;
/** Of a node: place, rotation or scale. Straight lines in between. */
export interface Track { node: number; path: 't' | 'r' | 's'; times: number[]; values: number[] }
export interface Clip { name: string; length: number; tracks: Track[] }
export interface ModelData { name: string; nodes: ModelNode[]; meshes: ModelMesh[]; clips: Clip[] }

/** The models that are at hand, by reference. */
export const models = new Map<string, ModelData>();
export const MODEL_REF = /^(|builtin:Bending Tube|model:[0-9a-f]{16,64})$/;
export const BUILTIN_MODELS = ['Bending Tube'] as const;

export function getModel(ref: string): ModelData | undefined {
  if (ref === 'builtin:Bending Tube' && !models.has(ref)) models.set(ref, tube());
  return models.get(ref);
}
export const skinned = (m: ModelData | undefined): ModelMesh[] => m?.meshes.filter(x => x.skin) ?? [];
/** The skinned mesh that goes by this name, or else the first one. */
export const pickSkinned = (m: ModelData | undefined, name: string): ModelMesh | undefined => skinned(m).find(x => x.name === name) ?? skinned(m)[0];
export const pickClip = (m: ModelData | undefined, name: string): Clip | undefined => (name === NO_CLIP ? undefined : m?.clips.find(c => c.name === name) ?? m?.clips[0]);
/** Stands for the pose that the model has without any animation. */
export const NO_CLIP = '\u2014';

/** Checks a model that comes from a file or from the browser's storage. */
export function parseModel(raw: unknown): ModelData | undefined {
  const m = raw as ModelData, list = (v: unknown, size?: number): v is number[] => Array.isArray(v) && (size === undefined || v.length === size) && v.every(x => typeof x === 'number' && Number.isFinite(x));
  const text = (v: unknown) => typeof v === 'string' && v.length <= 300, vec = (v: Vec3) => list([v.x, v.y, v.z]), index = (v: unknown, end: number, from = 0) => Number.isInteger(v) && (v as number) >= from && (v as number) < end;
  try {
    const good = text(m.name) && m.nodes.length > 0 && m.meshes.length > 0
      && m.nodes.every((n, i) => text(n.name) && index(n.parent, i, -1) && vec(n.t) && list(n.r, 4) && vec(n.s))
      && m.meshes.every(({ name, node, mesh: g, skin: s, looks }) => {
        const n = g.positions.length / 3;
        return text(name) && index(node, m.nodes.length) && n <= MAX_MODEL_VERTICES && Number.isInteger(n) && list(g.positions) && list(g.normals, n * 3) && list(g.uvs, n * 2) && g.triangles.length % 3 === 0 && g.triangles.every(v => index(v, n))
          && (g.colors === undefined || list(g.colors, n * 4)) && (g.groups === undefined || (g.groups.length > 0 && g.groups.every((v, i) => index(v, g.triangles.length / 3 + 1, i ? g.groups![i - 1] : 0))))
          && looks.length > 0 && looks.every(l => list([l.color.r, l.color.g, l.color.b, l.color.a]) && (l.map === '' || (typeof l.map === 'string' && l.map.startsWith('data:image/'))))
          && (s === undefined || (s.bones.length > 0 && s.bones.every(b => index(b, m.nodes.length)) && list(s.bind, s.bones.length * 12) && index(s.root, m.nodes.length, -1) && s.indices.length === n * 4 && s.indices.every(v => index(v, s.bones.length)) && list(s.weights, n * 4)));
      })
      && m.clips.every(c => text(c.name) && Number.isFinite(c.length) && c.tracks.every(k => index(k.node, m.nodes.length) && ['t', 'r', 's'].includes(k.path) && k.times.length > 0 && list(k.times) && list(k.values, k.times.length * (k.path === 'r' ? 4 : 3))));
    return good ? m : undefined;
  } catch { return undefined; }
}

/** Where in its clip a source is after `time` seconds. */
export function clipTime(s: Pick<SourceConfig, 'clipSpeed' | 'clipOffset' | 'clipLoop'>, clip: Clip, time: number): number {
  const t = s.clipOffset + time * s.clipSpeed, l = clip.length;
  if (l <= 0) return 0;
  return s.clipLoop ? ((t % l) + l) % l : Math.min(l, Math.max(0, t));
}

function valueAt({ times, values }: Track, size: number, t: number, out: number[]) {
  let lo = 0, hi = times.length - 1;
  if (t <= times[0]) hi = 0; else if (t >= times[hi]) lo = hi; else { while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; } }
  const span = times[hi] - times[lo], k = hi > lo && span > 0 ? (t - times[lo]) / span : 0;
  for (let i = 0; i < size; i++) out[i] = values[lo * size + i] + (values[hi * size + i] - values[lo * size + i]) * k;
}

/** The nodes of a model under `host`, `time` seconds into the clip. */
export function pose(m: ModelData, clip: Clip | undefined, time: number, host: Placement): Placement[] {
  const local = m.nodes.map(n => ({ t: n.t, r: n.r, s: n.s })), v = [0, 0, 0, 0];
  for (const track of clip?.tracks ?? []) {
    const n = local[track.node];
    if (!n || !track.times.length) continue;
    valueAt(track, track.path === 'r' ? 4 : 3, time, v);
    if (track.path === 'r') { const l = Math.hypot(...v) || 1; n.r = [v[0] / l, v[1] / l, v[2] / l, v[3] / l]; } else n[track.path] = { x: v[0], y: v[1], z: v[2] };
  }
  const out: Placement[] = [];
  m.nodes.forEach((n, i) => {
    const p = n.parent < 0 ? host : out[n.parent], { t, r, s } = local[i], o = apply(p.matrix, t), rotation = mul(p.rotation, r), matrix = matMul(p.matrix, turnScale(r, s));
    out.push({ matrix, rotation, position: { x: p.position.x + o.x, y: p.position.y + o.y, z: p.position.z + o.z }, scale: lossy(rotation, matrix), active: p.active });
  });
  return out;
}
/** transform.lossyScale */
export function lossy(q: Quat, m: Mat3): Vec3 {
  const back = matMul(turnScale([-q[0], -q[1], -q[2], q[3]], { x: 1, y: 1, z: 1 }), m);
  return { x: back[0], y: back[4], z: back[8] };
}

/** A tube 2 high on two bones, of which the upper one swings to and fro. */
function tube(): ModelData {
  const mesh: MeshData = { name: 'Tube', positions: [], normals: [], uvs: [], triangles: [] }, indices: number[] = [], weights: number[] = [], AROUND = 12, UP = 8;
  for (let j = 0; j <= UP; j++) for (let i = 0; i <= AROUND; i++) {
    const a = i / AROUND * Math.PI * 2, y = j / UP * 2, w = Math.min(1, Math.max(0, (y - 0.75) / 0.5));
    mesh.positions.push(Math.cos(a) * 0.25, y, Math.sin(a) * 0.25); mesh.normals.push(Math.cos(a), 0, Math.sin(a)); mesh.uvs.push(i / AROUND, j / UP);
    indices.push(...(w > 0.5 ? [1, 0, 0, 0] : [0, 1, 0, 0])); weights.push(Math.max(w, 1 - w), Math.min(w, 1 - w), 0, 0);
    if (i < AROUND && j < UP) { const k = j * (AROUND + 1) + i, up = k + AROUND + 1; mesh.triangles.push(k, up, up + 1, k, up + 1, k + 1); }
  }
  const zero = { x: 0, y: 0, z: 0 }, one = { x: 1, y: 1, z: 1 }, none: Quat = [0, 0, 0, 1], turn = (deg: number) => [0, 0, Math.sin(deg * Math.PI / 360), Math.cos(deg * Math.PI / 360)];
  return {
    name: 'Bending Tube',
    nodes: [{ name: 'Tube', parent: -1, t: zero, r: none, s: one }, { name: 'Lower', parent: -1, t: zero, r: none, s: one }, { name: 'Upper', parent: 1, t: { x: 0, y: 1, z: 0 }, r: none, s: one }],
    meshes: [{ name: 'Tube', node: 0, mesh, looks: [{ color: { r: 0.6, g: 0.65, b: 0.75, a: 1 }, map: '' }], skin: { bones: [1, 2], bind: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 1, 0], root: 1, indices, weights } }],
    clips: [{ name: 'Swing', length: 2, tracks: [{ node: 2, path: 'r', times: [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2], values: [0, 45, 75, 45, 0, -45, -75, -45, 0].flatMap(turn) }] }],
  };
}
