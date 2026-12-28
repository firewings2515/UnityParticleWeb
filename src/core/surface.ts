import type { Placement } from './hierarchy';
import { images } from './images';
import { apply, invert, matMul, turnScale, type Mat3 } from './math';
import { getMesh, meshSize, submeshSize, type MeshData } from './meshes';
import { clipTime, getModel, pickClip, pickSkinned, pose, type ModelData, type ModelMesh } from './model';
import type { ParticleSystemConfig, SourceConfig, Vec3 } from './types';

/** What a shape emits from that is not a formula: a mesh, a sprite, or the renderer of another node. */
export interface Surface {
  mesh: MeshData;
  /** Of particles where the mesh has no colours of its own, 0..1. */
  color: readonly number[] | null;
  /** Middle and half the size of what Unity takes for its bounds, before the shape's own transform; null for a point. */
  box: { center: Vec3; half: Vec3 } | null;
  /** Place and normal of a vertex, if they are not the mesh's own. */
  vertex?: (i: number) => readonly number[];
}
/** The renderer that a shape emits from, wherever that is now. */
export interface Outlet extends Surface {
  /** Takes the place of the system's own transform. */
  frame: Placement;
  /** Whether the scale of the renderer counts even when the Scaling Mode says otherwise. */
  stretched: boolean;
  /** Nothing there: everything comes out of the middle of the system, without its scale. */
  lost?: boolean;
}
export const noOutlet = (frame: Placement): Outlet => ({ mesh: getMesh(''), color: null, box: null, frame, stretched: false, lost: true });

type Shape = ParticleSystemConfig['shape'];
/** A node that others can emit from, and where it is at a moment. */
export interface Host { cfg: { source: SourceConfig; name: string }; placeAt(time: number): Placement }
export const FROM_RENDERER: Record<string, SourceConfig['kind']> = { MeshRenderer: 'MeshRenderer', SkinnedMeshRenderer: 'SkinnedMeshRenderer', SpriteRenderer: 'SpriteRenderer' };
export const onSurface = (s: Shape) => s.shapeType === 'Mesh' || s.shapeType === 'Sprite' || s.shapeType in FROM_RENDERER;
/** The node that a shape names: the first with that name that has the right renderer, or -1. */
export function sourceIndex(nodes: readonly { name: string; particles: boolean; source: SourceConfig }[], s: Shape): number {
  const kind = FROM_RENDERER[s.shapeType];
  return kind ? nodes.findIndex(n => !n.particles && n.source.kind === kind && n.name === s.source) : -1;
}

const sprites = new Map<string, MeshData>();
/** A sprite whose mesh is the whole picture. Its size is only known once the picture is there. */
export function spriteMesh(ref: string, perUnit: number, pivot: { x: number; y: number }): MeshData {
  const picture = images.get(ref), w = (picture?.width ?? 0) / perUnit, h = (picture?.height ?? 0) / perUnit, key = [ref.length, ref.slice(-64), w, h, pivot.x, pivot.y].join();
  let m = sprites.get(key);
  if (m) return m;
  const l = -pivot.x * w, b = -pivot.y * h;
  m = picture ? { name: 'Sprite', positions: [l, b + h, 0, l + w, b + h, 0, l, b, 0, l + w, b, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uvs: [0, 1, 1, 1, 0, 0, 1, 0], triangles: [0, 1, 2, 2, 1, 3] }
    : { name: '', positions: [], normals: [], uvs: [], triangles: [] };
  if (sprites.size > 200) sprites.clear();
  sprites.set(key, m);
  return m;
}

/** A mesh or sprite of the shape's own; undefined for the other shapes. */
export function ownSurface(s: Shape): Surface | undefined {
  if (s.shapeType === 'Mesh') { const mesh = getMesh(s.mesh); /* Measured: Unity looks at one submesh here, whether or not Single Material is on. */ return { mesh, color: null, box: submeshSize(mesh, s.meshMaterialIndex) }; }
  return s.shapeType === 'Sprite' ? { mesh: spriteMesh(s.sprite, s.spritePixelsPerUnit, s.spritePivot), color: null, box: null } : undefined;
}

export function modelPose(source: SourceConfig, model: ModelData, place: Placement, time: number): Placement[] {
  const clip = pickClip(model, source.clip);
  return pose(model, clip, clip ? clipTime(source, clip, time) : 0, place);
}

const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255) / 255;
export function outletOf(c: ParticleSystemConfig, host: Host, time: number): Outlet {
  const s = c.shape, source = host.cfg.source, place = host.placeAt(time);
  if (source.kind === 'SpriteRenderer') return { mesh: spriteMesh(source.sprite, source.pixelsPerUnit, source.pivot), color: null, box: null, frame: place, stretched: c.main.scalingMode === 'Shape' };
  if (source.kind === 'MeshRenderer') { const mesh = getMesh(source.mesh), { r, g, b, a } = source.color; return { mesh, color: [r, g, b, a].map(byte), box: meshSize(mesh), frame: place, stretched: true }; }
  const model = getModel(source.model), part = pickSkinned(model, s.sourceMesh);
  if (!model || !part) return noOutlet(place);
  const nodes = modelPose(source, model, place, time), skin = part.skin!, frame = nodes[skin.root < 0 ? part.node : skin.root], { r, g, b, a } = part.color;
  const box = rootBox(model, part), k = frame.scale, m = c.main.scalingMode === 'Hierarchy' ? frame.matrix : turnScale(frame.rotation, { x: 1, y: 1, z: 1 });
  return {
    mesh: part.mesh, color: [r, g, b, a].map(byte), frame, stretched: false, vertex: posed(part, nodes, frame, invert(m)),
    box: { center: { x: box.center.x * k.x, y: box.center.y * k.y, z: box.center.z * k.z }, half: { x: box.half.x * k.x, y: box.half.y * k.y, z: box.half.z * k.z } },
  };
}

/** Vertices where the bones take them, seen from `frame` through `back`. Only those that are asked for get worked out. */
export function posed({ mesh, skin }: ModelMesh, nodes: readonly Placement[], frame: Pick<Placement, 'position'>, back: Mat3): (i: number) => number[] {
  const { bones, bind, indices, weights } = skin!, ready: number[][] = [];
  const matrix = (b: number) => {
    if (ready[b]) return ready[b];
    const n = nodes[bones[b]], o = b * 12, m = matMul(back, n.matrix), p = n.position, f = frame.position;
    const to = apply(back, { x: p.x - f.x, y: p.y - f.y, z: p.z - f.z }), move = apply(m, { x: bind[o + 3], y: bind[o + 7], z: bind[o + 11] });
    const t = matMul(m, [bind[o], bind[o + 1], bind[o + 2], bind[o + 4], bind[o + 5], bind[o + 6], bind[o + 8], bind[o + 9], bind[o + 10]]);
    return ready[b] = [...t, move.x + to.x, move.y + to.y, move.z + to.z];
  };
  return i => {
    const out = [0, 0, 0, 0, 0, 0], x = mesh.positions[i * 3], y = mesh.positions[i * 3 + 1], z = mesh.positions[i * 3 + 2], u = mesh.normals[i * 3], v = mesh.normals[i * 3 + 1], w = mesh.normals[i * 3 + 2];
    for (let k = i * 4; k < i * 4 + 4; k++) {
      const by = weights[k];
      if (!by) continue;
      const m = matrix(indices[k]);
      for (let r = 0; r < 3; r++) {
        out[r] += by * (m[r * 3] * x + m[r * 3 + 1] * y + m[r * 3 + 2] * z + m[9 + r]);
        out[r + 3] += by * (m[r * 3] * u + m[r * 3 + 1] * v + m[r * 3 + 2] * w);
      }
    }
    return out;
  };
}

const AT_ORIGIN: Placement = { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], position: { x: 0, y: 0, z: 0 }, rotation: [0, 0, 0, 1], scale: { x: 1, y: 1, z: 1 }, active: true };
const boxes = new WeakMap<ModelMesh, { center: Vec3; half: Vec3 }>();
/** SkinnedMeshRenderer.localBounds: around the model as it stands without any animation, as seen from the root bone. */
export function rootBox(model: ModelData, part: ModelMesh): { center: Vec3; half: Vec3 } {
  let out = boxes.get(part);
  if (!out) {
    const nodes = pose(model, undefined, 0, AT_ORIGIN), frame = nodes[part.skin!.root < 0 ? part.node : part.skin!.root], at = posed(part, nodes, frame, invert(frame.matrix)), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0, n = part.mesh.positions.length / 3; i < n; i++) at(i).forEach((v, k) => { if (k < 3) { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); } });
    const v = (f: (k: number) => number): Vec3 => (lo[0] <= hi[0] ? { x: f(0), y: f(1), z: f(2) } : { x: 0, y: 0, z: 0 });
    boxes.set(part, out = { center: v(k => (lo[k] + hi[k]) / 2), half: v(k => (hi[k] - lo[k]) / 2) });
  }
  return out;
}
