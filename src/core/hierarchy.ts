import { apply, conj, invert, matMul, mul, quatEuler, toEuler, turnScale, type Mat3, type Quat } from './math';
import type { ParticleSystemConfig, Vec3 } from './types';

// The nodes of an effect are listed from top to bottom as in the Hierarchy window. The parent of a node is the
// nearest one above it that is one level less deep.

/** Where a node ends up in the world. */
export interface Placement {
  matrix: Mat3; position: Vec3; rotation: Quat;
  /** transform.lossyScale */
  scale: Vec3;
  /** False when it or anything above it is switched off. */
  active: boolean;
}
const ORIGIN: Placement = { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], position: { x: 0, y: 0, z: 0 }, rotation: [0, 0, 0, 1], scale: { x: 1, y: 1, z: 1 }, active: true };
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
type Node = Pick<ParticleSystemConfig, 'depth' | 'active' | 'transform'>;

export function parentOf(nodes: readonly Pick<Node, 'depth'>[], i: number): number {
  const d = nodes[i].depth;
  while (d > 0 && --i >= 0) if (nodes[i].depth < d) return i;
  return -1;
}
/** Index after the last descendant. */
export function subtreeEnd(nodes: readonly Pick<Node, 'depth'>[], i: number): number {
  let end = i + 1;
  while (end < nodes.length && nodes[end].depth > nodes[i].depth) end++;
  return end;
}

/** The rotation of a transform: as Unity has it, as long as nobody changed the angles that came with it. */
export function turnOf({ rotation: r, exact }: Pick<ParticleSystemConfig['transform'], 'rotation' | 'exact'>): Quat {
  if (!exact) return quatEuler(r);
  const { of, turn: q } = exact, long = Math.hypot(q.x, q.y, q.z, q.w);
  return long > 0.5 && r.x === of.x && r.y === of.y && r.z === of.z ? [q.x / long, q.y / long, q.z / long, q.w / long] : quatEuler(r);
}

/** Index of the node that a sub-emitter of node `i` names, or -1. */
export function subTarget(nodes: readonly Pick<ParticleSystemConfig, 'depth' | 'name' | 'particles'>[], i: number, name: string): number {
  for (let k = i + 1, end = subtreeEnd(nodes, i); k < end; k++) if (nodes[k].particles && nodes[k].name === name) return k;
  return -1;
}

function placeUnder(p: Placement, n: Pick<Node, 'active' | 'transform'>): Placement {
  const { position, scale } = n.transform, q = turnOf(n.transform), r = mul(p.rotation, q), matrix = matMul(p.matrix, turnScale(q, scale));
  const flat = matMul(turnScale(conj(r), ORIGIN.scale), matrix);
  return { matrix, rotation: r, position: add(p.position, apply(p.matrix, position)), scale: { x: flat[0], y: flat[4], z: flat[8] }, active: p.active && n.active };
}
export function placeAll(nodes: readonly Node[]): Placement[] {
  const out: Placement[] = [];
  nodes.forEach((n, i) => { const p = parentOf(nodes, i); out.push(placeUnder(p < 0 ? ORIGIN : out[p], n)); });
  return out;
}
export const placeAlone = (n: Pick<Node, 'active' | 'transform'>) => placeUnder(ORIGIN, n);

/** How particles get from simulation space (Local) to the world, by Scaling Mode. Measured, docs/BENCH.md. */
export interface Space {
  matrix: Mat3; inverse: Mat3; position: Vec3;
  /** Of the size of particles: x sideways, y up, z only for horizontal billboards. */
  size: Vec3;
  /** Of the places of birth alone. */
  shape: Vec3;
}
/** `p` is the system's own placement or that of the renderer it emits from, which counts as `stretched` if it is a MeshRenderer. */
export function spaceOf(c: ParticleSystemConfig, p: Placement, from: 'self' | 'renderer' | 'stretched' = 'self'): Space {
  const one = ORIGIN.scale, mode = c.main.scalingMode, own = c.transform.scale;
  const matrix = mode === 'Hierarchy' ? p.matrix : turnScale(p.rotation, mode === 'Local' && from === 'self' ? own : one);
  return { matrix, inverse: invert(matrix), position: p.position, size: mode === 'Hierarchy' ? p.scale : mode === 'Local' ? own : one, shape: (from === 'self' ? mode === 'Shape' : from === 'stretched' && mode !== 'Hierarchy') ? p.scale : one };
}

/**
 * Moves the node at `from` and all below it, to before the node now at `to`, `depth` levels deep. Like dragging in
 * Unity it stays where it was in the world, as far as position, rotation and scale can express that. Returns its new index.
 */
export function moveNode(nodes: ParticleSystemConfig[], from: number, to: number, depth: number): number {
  const end = subtreeEnd(nodes, from);
  if (to > from && to < end) return from;
  const before = placeAll(nodes)[from], oldParent = nodes[parentOf(nodes, from)], part = nodes.splice(from, end - from);
  const at = to >= end ? to - part.length : to;
  const level = Math.min(depth, at > 0 ? nodes[at - 1].depth + 1 : 0), shift = level - part[0].depth;
  for (const n of part) n.depth += shift;
  nodes.splice(at, 0, ...part);
  const parent = parentOf(nodes, at);
  if (nodes[parent] !== oldParent) {
    const p = parent < 0 ? ORIGIN : placeAll(nodes)[parent], t = part[0].transform, inv = invert(p.matrix), tidy = (v: Vec3): Vec3 => ({ x: +v.x.toFixed(5) + 0, y: +v.y.toFixed(5) + 0, z: +v.z.toFixed(5) + 0 });
    if (inv.some(v => v !== 0)) {
      const q = mul(conj(p.rotation), before.rotation), s = matMul(turnScale(conj(q), ORIGIN.scale), matMul(inv, before.matrix));
      t.position = tidy(apply(inv, { x: before.position.x - p.position.x, y: before.position.y - p.position.y, z: before.position.z - p.position.z }));
      t.rotation = tidy(toEuler(q));
      t.scale = tidy({ x: s[0], y: s[4], z: s[8] });
    }
  }
  return at;
}
