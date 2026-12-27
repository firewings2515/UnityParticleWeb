import { conj, quatEuler, rotate } from './math';
import type { TriggerCollider, Vec3 } from './types';

/** From `p`, in the collider's own axes, to its surface; 0 or less inside. */
function distance(c: TriggerCollider, p: Vec3): number {
  const x = Math.abs(c.scale.x), y = Math.abs(c.scale.y), z = Math.abs(c.scale.z);
  switch (c.shape) {
    case 'Sphere': return Math.hypot(p.x, p.y, p.z) - Math.max(x, y, z) / 2;
    case 'Box': return Math.hypot(Math.max(0, Math.abs(p.x) - x / 2), Math.max(0, Math.abs(p.y) - y / 2), Math.max(0, Math.abs(p.z) - z / 2));
    case 'Capsule': { const r = Math.max(x, z) / 2; return Math.hypot(p.x, Math.max(0, Math.abs(p.y) - Math.max(0, y - r)), p.z) - r; }
  }
}

/** Whether a ball touches the collider anywhere on its way from `a` to `b` (measured, docs/BENCH.md). */
export function touches(c: TriggerCollider, a: Vec3, b: Vec3, radius: number): boolean {
  const q = conj(quatEuler(c.rotation)), own = (p: Vec3) => rotate(q, { x: p.x - c.position.x, y: p.y - c.position.y, z: p.z - c.position.z });
  const from = own(a), to = own(b), at = (t: number) => distance(c, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t });
  if (at(0) < radius || at(1) < radius) return true;
  // The shapes are convex, so the distance has a single lowest place along the way.
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const s = lo + (hi - lo) / 3, t = hi - (hi - lo) / 3, d = at(s), e = at(t);
    if (Math.min(d, e) < radius) return true;
    if (d < e) hi = t; else lo = s;
  }
  return false;
}
