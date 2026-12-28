import type { Placement } from './hierarchy';
import { images } from './images';
import { apply, invert, matMul, turnScale, type Mat3 } from './math';
import { outlineOf } from './outline';
import { getMesh, meshSize, submeshSize, type MeshData } from './meshes';
import { animate } from './animator';
import { blend, clipTime, getModel, pickClip, pickSkinned, play, resting, stand, type ModelData, type ModelMesh, type Pose } from './model';
import type { ParticleSystemConfig, SourceConfig, Vec3 } from './types';

/** What a shape emits from that is not a formula: a mesh, a sprite, or the renderer of another node. */
export interface Surface {
  mesh: MeshData;
  /** Of each submesh, for particles where the mesh has no colours of its own; 0..1. The last one also stands for all that follow. */
  color: readonly (readonly number[])[] | null;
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
/** A sprite: the whole picture, or what is around the parts of it that show. Its size is only known once the picture is there. */
export function spriteMesh(ref: string, perUnit: number, pivot: { x: number; y: number }, type: 'FullRect' | 'Tight' = 'FullRect'): MeshData {
  const picture = images.get(ref), w = (picture?.width ?? 0) / perUnit, h = (picture?.height ?? 0) / perUnit, key = [ref.length, ref.slice(-64), w, h, pivot.x, pivot.y, type].join();
  let m = sprites.get(key);
  if (m) return m;
  const l = -pivot.x * w, b = -pivot.y * h;
  if (picture && type === 'Tight') {
    const { points, triangles } = outlineOf(picture);
    m = { name: 'Sprite', positions: [], normals: [], uvs: [], triangles };
    for (let i = 0; i < points.length; i += 2) { m.positions.push(l + points[i] / perUnit, b + points[i + 1] / perUnit, 0); m.normals.push(0, 0, 1); m.uvs.push(points[i] / picture.width, points[i + 1] / picture.height); }
  } else
  m = picture ? { name: 'Sprite', positions: [l, b + h, 0, l + w, b + h, 0, l, b, 0, l + w, b, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uvs: [0, 1, 1, 1, 0, 0, 1, 0], triangles: [0, 1, 2, 2, 1, 3] }
    : { name: '', positions: [], normals: [], uvs: [], triangles: [] };
  if (sprites.size > 200) sprites.clear();
  sprites.set(key, m);
  return m;
}

/** A mesh or sprite of the shape's own; undefined for the other shapes. */
export function ownSurface(s: Shape): Surface | undefined {
  if (s.shapeType === 'Mesh') { const mesh = getMesh(s.mesh); /* Measured: Unity looks at one submesh here, whether or not Single Material is on. */ return { mesh, color: null, box: submeshSize(mesh, s.meshMaterialIndex) }; }
  return s.shapeType === 'Sprite' ? { mesh: spriteMesh(s.sprite, s.spritePixelsPerUnit, s.spritePivot, s.spriteMeshType), color: null, box: null } : undefined;
}

/** Where the nodes of a model are and how far the blend shapes of each mesh. */
export function modelPose(source: SourceConfig, model: ModelData, place: Placement, time: number): { nodes: Placement[]; weights: number[][] } {
  const rest = resting(model, source.shapeWeights);
  let p: Pose;
  if (source.playback === 'Animator' && source.states.length) p = blend(animate(model, source.states, time).map(l => ({ pose: play(model, rest, l.clip, l.time), weight: l.weight })));
  else { const clip = pickClip(model, source.clip); p = play(model, rest, clip, clip ? clipTime(source, clip, time) : 0); }
  return { nodes: stand(model, p, place), weights: p.weights };
}

const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255) / 255;
export function outletOf(c: ParticleSystemConfig, host: Host, time: number): Outlet {
  const s = c.shape, source = host.cfg.source, place = host.placeAt(time);
  if (source.kind === 'SpriteRenderer') return { mesh: spriteMesh(source.sprite, source.pixelsPerUnit, source.pivot, source.meshType), color: null, box: null, frame: place, stretched: c.main.scalingMode === 'Shape' };
  if (source.kind === 'MeshRenderer') { const mesh = getMesh(source.mesh), { r, g, b, a } = source.color; return { mesh, color: [[r, g, b, a].map(byte)], box: meshSize(mesh), frame: place, stretched: true }; }
  const model = getModel(source.model), part = pickSkinned(model, s.sourceMesh);
  if (!model || !part) return noOutlet(place);
  const { nodes, weights } = modelPose(source, model, place, time), skin = part.skin!, frame = nodes[skin.root < 0 ? part.node : skin.root];
  // Measured: the bounds go through all of the matrix, slant and all, apart from its rotation.
  const box = rootBox(model, part), still = { x: 1, y: 1, z: 1 }, [x, y, z, w] = frame.rotation, k = matMul(turnScale([-x, -y, -z, w], still), frame.matrix), m = c.main.scalingMode === 'Hierarchy' ? frame.matrix : turnScale(frame.rotation, still);
  return {
    mesh: part.mesh, color: part.looks.map(({ color: { r, g, b, a } }) => [r, g, b, a].map(byte)), frame, stretched: false, vertex: posed(part, nodes, frame, invert(m), weights[model.meshes.indexOf(part)]),
    box: { center: apply(k, box.center), half: apply(k.map(Math.abs) as Mat3, box.half) },
  };
}

/** Vertices where the bones take them, seen from `frame` through `back`. Only those that are asked for get worked out. */
export function posed({ mesh, skin, shapes }: ModelMesh, nodes: readonly Placement[], frame: Pick<Placement, 'position'>, back: Mat3, shaped: readonly number[] = []): (i: number) => number[] {
  const moved = shapes ? morphed(mesh, shapes, shaped) : mesh;
  // Measured: without bones the scale of the object does not count, unless the frame has it.
  if (!skin!.bones.length) return i => [0, 1, 2].map(k => moved.positions[i * 3 + k]).concat([0, 1, 2].map(k => moved.normals[i * 3 + k]));
  const { bones, bind, indices, weights } = skin!, ready: number[][] = [];
  const matrix = (b: number) => {
    if (ready[b]) return ready[b];
    const n = nodes[bones[b]], o = b * 12, m = matMul(back, n.matrix), p = n.position, f = frame.position;
    const to = apply(back, { x: p.x - f.x, y: p.y - f.y, z: p.z - f.z }), move = apply(m, { x: bind[o + 3], y: bind[o + 7], z: bind[o + 11] });
    const t = matMul(m, [bind[o], bind[o + 1], bind[o + 2], bind[o + 4], bind[o + 5], bind[o + 6], bind[o + 8], bind[o + 9], bind[o + 10]]);
    return ready[b] = [...t, move.x + to.x, move.y + to.y, move.z + to.z];
  };
  return i => {
    const out = [0, 0, 0, 0, 0, 0], x = moved.positions[i * 3], y = moved.positions[i * 3 + 1], z = moved.positions[i * 3 + 2], u = moved.normals[i * 3], v = moved.normals[i * 3 + 1], w = moved.normals[i * 3 + 2];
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

/** A mesh with its blend shapes on. */
export function morphed(mesh: MeshData, shapes: NonNullable<ModelMesh['shapes']>, weights: readonly number[]): Pick<MeshData, 'positions' | 'normals'> {
  if (!weights.some(w => w)) return mesh;
  const out = { positions: mesh.positions.slice(), normals: mesh.normals.slice() };
  shapes.forEach((s, k) => {
    const by = (weights[k] ?? 0) / 100;
    if (by) s.vertices.forEach((v, j) => { for (let c = 0; c < 3; c++) { out.positions[v * 3 + c] += s.positions[j * 3 + c] * by; out.normals[v * 3 + c] += s.normals[j * 3 + c] * by; } });
  });
  return out;
}

const AT_ORIGIN: Placement = { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], position: { x: 0, y: 0, z: 0 }, rotation: [0, 0, 0, 1], scale: { x: 1, y: 1, z: 1 }, active: true };
const boxes = new WeakMap<ModelMesh, { center: Vec3; half: Vec3 }>();
/** SkinnedMeshRenderer.localBounds as Unity's importer makes it: a box around the vertices of every bone, turned with the bone, then one around all of these; as seen from the root bone. */
export function rootBox(model: ModelData, part: ModelMesh): { center: Vec3; half: Vec3 } {
  let out = boxes.get(part);
  if (!out) {
    const { bones, bind, root, indices, weights } = part.skin!, p = part.mesh.positions, nodes = stand(model, resting(model), AT_ORIGIN), frame = nodes[root < 0 ? part.node : root], away = invert(frame.matrix), at = bones.indexOf(root);
    const around = new Map<number, number[]>(), grow = (b: number[], v: number[]) => v.forEach((x, k) => { b[k] = Math.min(b[k], x); b[k + 3] = Math.max(b[k + 3], x); }), empty = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const bound = (b: number, x: number, y: number, z: number) => [0, 4, 8].map(r => bind[b * 12 + r] * x + bind[b * 12 + r + 1] * y + bind[b * 12 + r + 2] * z + bind[b * 12 + r + 3]);
    const all = empty(), reach = (v: number, x: number, y: number, z: number) => {
      if (!bones.length) return grow(all, [x, y, z]);
      for (let i = v * 4; i < v * 4 + 4; i++) if (weights[i] > 0) {
        let b = around.get(indices[i]);
        if (!b) around.set(indices[i], b = empty());
        grow(b, bound(indices[i], x, y, z));
      }
    };
    for (let v = 0; v * 3 < p.length; v++) reach(v, p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
    // Each blend shape at 100, one at a time.
    for (const s of part.shapes ?? []) s.vertices.forEach((v, j) => reach(v, p[v * 3] + s.positions[j * 3], p[v * 3 + 1] + s.positions[j * 3 + 1], p[v * 3 + 2] + s.positions[j * 3 + 2]));
    for (const [b, box] of around) {
      const m = bind.slice(b * 12, b * 12 + 12), back = invert([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]), node = nodes[bones[b]];
      for (let c = 0; c < 8; c++) {
        const v = { x: box[c & 1 ? 3 : 0], y: box[c & 2 ? 4 : 1], z: box[c & 4 ? 5 : 2] };
        if (at >= 0) { const o = apply(back, { x: v.x - m[3], y: v.y - m[7], z: v.z - m[11] }); grow(all, bound(at, o.x, o.y, o.z)); }
        // Unity never bound the mesh to its root bone: as the model stands without any animation.
        else { const w = apply(node.matrix, v), o = apply(away, { x: w.x + node.position.x - frame.position.x, y: w.y + node.position.y - frame.position.y, z: w.z + node.position.z - frame.position.z }); grow(all, [o.x, o.y, o.z]); }
      }
    }
    const v = (f: (k: number) => number): Vec3 => (all[0] <= all[3] ? { x: f(0), y: f(1), z: f(2) } : { x: 0, y: 0, z: 0 });
    boxes.set(part, out = { center: v(k => (all[k] + all[k + 3]) / 2), half: v(k => (all[k + 3] - all[k]) / 2) });
  }
  return out;
}
