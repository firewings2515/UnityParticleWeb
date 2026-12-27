import type { Vec3 } from './types';

export type Quat = [number, number, number, number];
const RAD = Math.PI / 180;

/** Quaternion.Euler: rotates about Z, then X, then Y. */
export function quatEuler(e: Vec3): Quat {
  const cx = Math.cos(e.x * RAD / 2), sx = Math.sin(e.x * RAD / 2);
  const cy = Math.cos(e.y * RAD / 2), sy = Math.sin(e.y * RAD / 2);
  const cz = Math.cos(e.z * RAD / 2), sz = Math.sin(e.z * RAD / 2);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v.z - z * v.y), ty = 2 * (z * v.x - x * v.z), tz = 2 * (x * v.y - y * v.x);
  return {
    x: v.x + w * tx + y * tz - z * ty,
    y: v.y + w * ty + z * tx - x * tz,
    z: v.z + w * tz + x * ty - y * tx,
  };
}

export const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

export const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z);
  return l > 1e-8 ? { x: v.x / l, y: v.y / l, z: v.z / l } : { x: 0, y: 0, z: 1 };
}

export const mul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] + a[1] * b[3] + a[2] * b[0] - a[0] * b[2],
  a[3] * b[2] + a[2] * b[3] + a[0] * b[1] - a[1] * b[0],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

/** The angles quatEuler() would turn into this rotation. */
export function toEuler(q: Quat): Vec3 {
  const [x, y, z, w] = q, sx = 2 * (w * x - y * z), D = 180 / Math.PI;
  if (Math.abs(sx) > 0.999999) return { x: 90 * Math.sign(sx), y: 2 * Math.atan2(y, w) * D, z: 0 };
  return {
    x: Math.asin(sx) * D, y: Math.atan2(2 * (w * y + x * z), 1 - 2 * (x * x + y * y)) * D, z: Math.atan2(2 * (w * z + x * y), 1 - 2 * (x * x + z * z)) * D,
  };
}

/** 3x3, row by row. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];
export const apply = (m: Mat3, v: Vec3): Vec3 => ({
  x: m[0] * v.x + m[1] * v.y + m[2] * v.z, y: m[3] * v.x + m[4] * v.y + m[5] * v.z, z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
});
export function matMul(a: Mat3, b: Mat3): Mat3 {
  const out = [] as number[];
  for (let r = 0; r < 9; r += 3) for (let c = 0; c < 3; c++) out.push(a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]);
  return out as Mat3;
}
/** Turning after scaling. */
export function turnScale(q: Quat, s: Vec3): Mat3 {
  const x = rotate(q, { x: s.x, y: 0, z: 0 }), y = rotate(q, { x: 0, y: s.y, z: 0 }), z = rotate(q, { x: 0, y: 0, z: s.z });
  return [x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z];
}
/** Zero where there is no inverse: something scaled flat. */
export function invert(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return [0, 0, 0, 0, 0, 0, 0, 0, 0];
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / det) as Mat3;
}
/** The rotation that takes z along `v` and y as close to `up` as it can; none for a zero vector. */
export function lookRotation(v: Vec3, up: Vec3 = { x: 0, y: 1, z: 0 }): Quat {
  if (Math.hypot(v.x, v.y, v.z) < 1e-6) return [0, 0, 0, 1];
  const z = normalize(v);
  let x = cross(up, z);
  if (Math.hypot(x.x, x.y, x.z) < 1e-6) x = cross(Math.abs(z.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: -Math.sign(z.y) }, z);
  x = normalize(x);
  const y = cross(z, x), t = x.x + y.y + z.z;
  // From the largest component, so that nothing gets lost.
  const q: Quat = t > 0 ? [y.z - z.y, z.x - x.z, x.y - y.x, 1 + t]
    : x.x > y.y && x.x > z.z ? [1 + x.x - y.y - z.z, y.x + x.y, z.x + x.z, y.z - z.y]
    : y.y > z.z ? [y.x + x.y, 1 + y.y - x.x - z.z, z.y + y.z, z.x - x.z]
    : [z.x + x.z, z.y + y.z, 1 + z.z - x.x - y.y, x.y - y.x];
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
