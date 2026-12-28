import type { MinMaxCurve, ParticleSystemConfig, Vec3 } from './types';
import { evalMinMax } from './curve';
import { onSurface, ownSurface, type Surface } from './surface';
import { mul, quatEuler, rotate, type Mat3, type Quat } from './math';

/** Lowest and highest value a curve can give. */
export function rangeOf(c: MinMaxCurve): [number, number] {
  const at = [...c.curveMin, ...c.curveMax].map(k => k.time);
  for (let i = 0; i <= 64; i++) at.push(i / 64);
  const v = at.flatMap(t => [evalMinMax(c, t, 0), evalMinMax(c, t, 1)]);
  return [Math.min(...v), Math.max(...v)];
}

/** Unity knows the path of these particles in advance, and works out their bounds from that. */
export function predictable(c: ParticleSystemConfig): boolean {
  const v = c.velocityOverLifetime, f = c.forceOverLifetime;
  return c.main.simulationSpace === 'Local' && c.main.gravityModifier.mode === 'Constant' && !inTurn(c.shape)
    && !(v.enabled && [v.orbitalX, v.orbitalY, v.orbitalZ, v.radial].some(some)) && !(f.enabled && f.randomized && (f.x.mode === 'TwoConstants' || f.x.mode === 'TwoCurves'))
    && !c.limitVelocityOverLifetime.enabled && !c.rotationBySpeed.enabled && !c.noise.enabled && !some(c.emission.rateOverDistance) && !c.collision.enabled && !c.externalForces.enabled && !c.trigger.enabled && !(c.trails.enabled && c.trails.mode === 'Particles');
}
/** Whether a curve is anything but zero. */
export const some = (c: MinMaxCurve) => c.mode === 'Constant' ? c.constantMax !== 0 : rangeOf(c).some(v => v !== 0);
/** Lowest and highest value that a curve adds up to on the way, from 0 to 1; `twice` adds it up twice. */
function sumRange(c: MinMaxCurve, twice: boolean): [number, number] {
  const n = 128, out: [number, number] = [0, 0];
  for (const u of c.mode === 'Constant' || c.mode === 'Curve' ? [1] : [0, 1]) {
    let one = 0, two = 0;
    for (let i = 0; i < n; i++) {
      const next = one + evalMinMax(c, (i + 0.5) / n, u) / n;
      two += (one + next) / 2 / n; one = next;
      const v = twice ? two : one;
      out[0] = Math.min(out[0], v); out[1] = Math.max(out[1], v);
    }
  }
  return out;
}
/** Places of birth that follow each other along an arc or an edge. */
const inTurn = (s: ParticleSystemConfig['shape']) => s.enabled && (s.shapeType === 'SingleSidedEdge' ? s.radiusMode : s.shapeType === 'Cone' || s.shapeType === 'Circle' || s.shapeType === 'Donut' ? s.arcMode : 'Random') !== 'Random';

export interface Bounds { min: Vec3; max: Vec3 }
const AXES = ['x', 'y', 'z'] as const;
const each = (f: (k: 'x' | 'y' | 'z') => number): Vec3 => ({ x: f('x'), y: f('y'), z: f('z') });
/** Box around a turned box that is centred across its own z axis. */
function turned(q: Quat, x: number, y: number, near: number, far: number): Bounds {
  const mid = rotate(q, { x: 0, y: 0, z: (near + far) / 2 });
  const sides = [rotate(q, { x, y: 0, z: 0 }), rotate(q, { x: 0, y, z: 0 }), rotate(q, { x: 0, y: 0, z: (far - near) / 2 })];
  const half = each(k => sides.reduce((sum, s) => sum + Math.abs(s[k]), 0));
  return { min: each(k => mid[k] - half[k]), max: each(k => mid[k] + half[k]) };
}

const POINT = { center: { x: 0, y: 0, z: 0 }, half: { x: 0, y: 0, z: 0 } };
function meshBox({ center: c, half: h }: NonNullable<Surface['box']>, k: Vec3, q: Quat): Bounds {
  const mid = rotate(q, { x: c.x * k.x, y: c.y * k.y, z: c.z * k.z }), b = turned(q, h.x * k.x, h.y * k.y, -h.z * k.z, h.z * k.z);
  return { min: each(a => b.min[a] + mid[a]), max: each(a => b.max[a] + mid[a]) };
}

/**
 * Bounds Unity gives a predictable system: everywhere its particles could get to, whatever is alive now.
 * Measured with unity-bench. In simulation space, without the size of the particles. `down` is gravity in that space,
 * `spread` scales the places of birth, `back` turns world space into that space.
 */
export function predictedBounds(c: ParticleSystemConfig, down: Vec3, spread: Vec3, back: Mat3, on = ownSurface(c.shape)): Bounds {
  const s = c.shape, life = Math.max(0, rangeOf(c.main.startLifetime)[1]), [slow, fast] = rangeOf(c.main.startSpeed);
  const q = quatEuler(s.enabled ? s.rotation : { x: 0, y: 0, z: 0 }), sin = Math.sin(s.angle * Math.PI / 180), cos = Math.cos(s.angle * Math.PI / 180);
  // An edge sends its particles along y.
  const flight = s.shapeType === 'SingleSidedEdge' ? mul(q, quatEuler({ x: -90, y: 0, z: 0 })) : q;
  // Where flying a distance leads, starting from one point.
  const fly = (d: number) => {
    const r = Math.abs(d);
    if (!s.enabled) return turned(q, 0, 0, Math.min(0, d), Math.max(0, d));
    if (s.shapeType === 'Cone') return turned(q, r * sin, r * sin, Math.min(0, d), Math.max(0, d));
    // Random directions go everywhere, except that a cone keeps to its angle.
    if (on?.box || s.shapeType === 'Sphere' || s.shapeType === 'Circle' || s.shapeType === 'Donut' || s.randomDirectionAmount > 0) return turned(q, r, r, -r, r);
    const across = s.shapeType === 'Hemisphere' ? r : 0;
    return turned(flight, across, across, Math.min(0, d), Math.max(0, d));
  };
  let born: Bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  if (s.enabled) {
    const r = s.radius, l = s.coneEmitFrom === 'Volume' ? s.length : 0;
    const [across, near, far] = s.shapeType === 'Cone' ? [r + l * sin, 0, l * cos] : s.shapeType === 'Box' ? [0.5, -0.5, 0.5]
      : s.shapeType === 'Rectangle' ? [0.5, 0, 0] : s.shapeType === 'Donut' ? [r + s.donutRadius, -s.donutRadius, s.donutRadius]
      : s.shapeType === 'Circle' || s.shapeType === 'SingleSidedEdge' ? [r, -0.1, 0.1] : [r, s.shapeType === 'Sphere' ? -r : 0, r];
    const k = s.scale, b = onSurface(s) ? meshBox(on?.box ?? POINT, k, q) : turned(q, across * k.x, (s.shapeType === 'SingleSidedEdge' ? 0.1 : across) * k.y, Math.min(near * k.z, far * k.z), Math.max(near * k.z, far * k.z));
    const ends = { min: each(k => (b.min[k] + s.position[k]) * spread[k]), max: each(k => (b.max[k] + s.position[k]) * spread[k]) };
    born = { min: each(k => Math.min(ends.min[k], ends.max[k])), max: each(k => Math.max(ends.min[k], ends.max[k])) };
  }
  // The highest speed counts from anywhere in the shape; the lowest, if different or backwards, from the system's own position.
  const ahead = fly(Math.max(0, fast) * life), behind = fly((slow < fast ? slow : Math.min(0, slow)) * life);
  const fall = life * life / 2 * c.main.gravityModifier.constantMax, g = each(k => down[k] * fall);
  const drift: Bounds = { min: each(() => 0), max: each(() => 0) };
  for (const [m, twice] of [[c.velocityOverLifetime, false], [c.forceOverLifetime, true]] as const) {
    if (!m.enabled) continue;
    const r = AXES.map(k => sumRange(m[k], twice)), by = twice ? life * life : life;
    const w = m.space === 'World' ? back : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    AXES.forEach((k, i) => r.forEach(([lo, hi], j) => {
      const a = w[i * 3 + j] * lo * by, b = w[i * 3 + j] * hi * by;
      drift.min[k] += Math.min(a, b); drift.max[k] += Math.max(a, b);
    }));
  }
  const out: Bounds = { min: each(() => 0), max: each(() => 0) };
  for (const k of AXES) {
    out.min[k] = Math.min(born.min[k] + ahead.min[k], behind.min[k]) + Math.min(0, g[k]) + drift.min[k];
    out.max[k] = Math.max(born.max[k] + ahead.max[k], behind.max[k]) + Math.max(0, g[k]) + drift.max[k];
  }
  return out;
}
