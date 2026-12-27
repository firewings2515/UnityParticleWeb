import { evalMinMax } from './curve';
import { apply, conj, cross, normalize, quatEuler, rotate, type Mat3 } from './math';
import type { ForceField, MinMaxCurve, Vec3 } from './types';

/** How far out a place in the field's own axes is, or -1 above or below it. */
function distance(f: ForceField, p: Vec3): number {
  switch (f.shape) {
    case 'Sphere': return Math.hypot(p.x, p.y, p.z);
    case 'Hemisphere': return p.y < 0 ? -1 : Math.hypot(p.x, p.y, p.z);
    case 'Cylinder': return Math.abs(p.y) > f.length / 2 ? -1 : Math.hypot(p.x, p.z);
    case 'Box': return Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z));
  }
}

/**
 * What a field does to a velocity in one step (measured, docs/BENCH.md): direction, gravity, rotation, then drag, each going by
 * what the ones before made of it. `toSim` turns the world into the space of `v`; `random` gives the particle's own number per curve.
 */
export function push(f: ForceField, world: Vec3, v: Vec3, size: number, power: number, dt: number, toSim: Mat3 | null, random: (curve: number) => number): Vec3 {
  const q = quatEuler(f.rotation), local = rotate(conj(q), { x: world.x - f.position.x, y: world.y - f.position.y, z: world.z - f.position.z });
  const d = distance(f, local);
  if (d < 0 || d > f.endRange || d < f.startRange) return v;
  const t = f.endRange > f.startRange ? (d - f.startRange) / (f.endRange - f.startRange) : 0, at = (c: MinMaxCurve, i: number) => evalMinMax(c, t, random(i));
  const out = (p: Vec3) => { const w = rotate(q, p); return toSim ? apply(toSim, w) : w; };
  const unit = (p: Vec3) => (Math.hypot(p.x, p.y, p.z) > 1e-6 ? normalize(out(p)) : { x: 0, y: 0, z: 0 });
  const pull = power * dt * 30, a = out({ x: at(f.directionX, 0), y: at(f.directionY, 1), z: at(f.directionZ, 2) });
  v = { x: v.x + a.x * power * dt, y: v.y + a.y * power * dt, z: v.z + a.z * power * dt };
  const g = at(f.gravity, 3);
  if (g !== 0) {
    // Towards the focus from both sides.
    const n = unit(f.shape === 'Cylinder' ? { ...local, y: 0 } : local), k = (t < f.gravityFocus ? 1 : -1) * g * pull;
    v = { x: v.x + n.x * k, y: v.y + n.y * k, z: v.z + n.z * k };
  }
  const speed = at(f.rotationSpeed, 4);
  if (speed !== 0) {
    const n = unit(cross({ x: 0, y: 1, z: 0 }, local)), k = at(f.rotationAttraction, 5) * pull, s = speed * power;
    v = { x: v.x + (n.x * s - v.x) * k, y: v.y + (n.y * s - v.y) * k, z: v.z + (n.z * s - v.z) * k };
  }
  let drag = at(f.drag, 6) * power;
  const now = Math.hypot(v.x, v.y, v.z);
  if (drag > 0 && now > 0) {
    if (f.multiplyDragByParticleSize) drag *= Math.PI * size * size / 4;
    if (f.multiplyDragByParticleVelocity) drag *= now * now;
    const k = Math.max(0, now - drag * dt) / now;
    v = { x: v.x * k, y: v.y * k, z: v.z * k };
  }
  return v;
}
