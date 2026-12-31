/** mulberry32: small, seedable, good enough for visual randomness. */
export class Rng implements Draws {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    return hash(this.s);
  }
  bits(): number { return (this.next() * 4294967296) >>> 0; }
}

function hash(s: number): number {
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export interface Draws { /** 0..1, both included. */ next(): number; /** All 32 bits. */ bits(): number }

const share = (bits: number) => (bits & 0x7fffff) / 0x7fffff;

/** George Marsaglia's published xorshift128, with its state filled from the seed. Unity's numbers follow it bit by bit (measured, docs/BENCH.md). */
export class Xorshift implements Draws {
  private x: number; private y: number; private z: number; private w: number;
  /** How many numbers were drawn. */
  used = 0;
  constructor(seed: number) { this.x = seed | 0; this.y = (Math.imul(this.x, 1812433253) + 1) | 0; this.z = (Math.imul(this.y, 1812433253) + 1) | 0; this.w = (Math.imul(this.z, 1812433253) + 1) | 0; }
  bits(): number {
    const t = this.x ^ (this.x << 11);
    this.x = this.y; this.y = this.z; this.z = this.w; this.used++;
    return (this.w = this.w ^ (this.w >>> 19) ^ t ^ (t >>> 8)) >>> 0;
  }
  next(): number { return share(this.bits()); }
}

/** Measured: newborns are drawn four at a time, each of the four from numbers of its own, whose seeds are this far apart. */
export class Lanes {
  readonly each: Xorshift[];
  constructor(seed: number) { this.each = [0, 1, 2, 3].map(k => new Xorshift(seed + 367 * k)); }
  bits(): number[] { return this.each.map(l => l.bits()); }
  next(): number[] { return this.each.map(l => l.next()); }
  /** Those that nobody needed are drawn all the same. */
  level() { const most = Math.max(...this.each.map(l => l.used)); for (const l of this.each) while (l.used < most) l.bits(); }
}

/** Stable per-particle random for one purpose (salt), independent of draw order. */
export function particleRandom(seed: number, salt: number): number {
  const known = OFFSETS[salt];
  if (known === undefined) return hash((Math.imul(seed, 0x9e3779b1) + Math.imul(salt, 0x85ebca6b)) >>> 0);
  const from = new Xorshift(seed + known[0]);
  for (let k = known[1]; k > 0; k--) from.bits();
  return from.next();
}

/** Measured: which of `n` meshes a particle gets. By turns of one number of 32 bits, or by weight with that number as a share. */
export function meshIndex(seed: number, n: number, weights: readonly number[] | null): number {
  if (n < 2) return 0;
  const bits = new Xorshift(seed + 0xbc524e5f).bits();
  if (!weights) return bits % n;
  let all = 0, upTo = 0, k = 0;
  for (let i = 0; i < n; i++) all += weights[i];
  while (k < n - 1 && share(bits) * all > (upTo += weights[k])) k++;
  return k;
}

export const newSeed = () => (Math.random() * 0xffffffff) >>> 0;

// Salts keep each module's per-particle random independent.
export const enum Salt { Color = 1, Size, Rotation, Frame, StartFrame, Row, Gravity, FlipU, FlipV, VelocityX, VelocityY, VelocityZ, OrbitX, OrbitY, OrbitZ, CenterX, CenterY, CenterZ, Radial, SpeedModifier,
  LimitX, LimitY, LimitZ, Drag, ForceX, ForceY, ForceZ, Inherit, ColorSpeed, SizeSpeed, RotationSpeed, Noise, NoisePosition, NoiseRotation, NoiseSize, TrailRatio, TrailLife, TrailWidth, FlipW, CustomColor, CustomColor2, /** And the 7 after it. */ Custom = 60, /** And the 3 after it. */ Stable = 70, /** And the 3 after it. */ Varying = 80, /** And the 64 after it. */ Field = 100, Speed = 200, Flip, LifeSpeed }

/**
 * Measured: each module starts numbers of its own from the seed of the particle, this far from it; and which of them it takes.
 * What is not here (Inherit Velocity, Color over Trail, Flip along Z, VaryingRandom) only spreads alike.
 */
export const OFFSETS: Record<number, [from: number, index: number] | undefined> = {
  [Salt.Speed]: [0x96aa4de3, 0], [Salt.LifeSpeed]: [0x0033e628, 0], [Salt.Gravity]: [0xe2b7c3c3, 0], [Salt.Flip]: [0xff2bb1a4, 0],
  [Salt.VelocityX]: [0xe0fbd834, 0], [Salt.VelocityY]: [0xe0fbd834, 1], [Salt.VelocityZ]: [0xe0fbd834, 2],
  [Salt.OrbitX]: [0xd1293bac, 0], [Salt.OrbitY]: [0xd1293bac, 1], [Salt.OrbitZ]: [0xd1293bac, 2],
  [Salt.CenterX]: [0x348bbbc3, 0], [Salt.CenterY]: [0x348bbbc3, 1], [Salt.CenterZ]: [0x348bbbc3, 2],
  [Salt.Radial]: [0xcab3921d, 0], [Salt.SpeedModifier]: [0xba821f34, 0],
  [Salt.LimitX]: [0x13371337, 0], [Salt.LimitY]: [0x13371337, 1], [Salt.LimitZ]: [0x13371337, 2], [Salt.Drag]: [0xa6790296, 0],
  [Salt.ForceX]: [0x12460f3b, 0], [Salt.ForceY]: [0x12460f3b, 1], [Salt.ForceZ]: [0x12460f3b, 2],
  [Salt.Color]: [0x591bc05c, 0], [Salt.ColorSpeed]: [0xc0eb95e4, 0], [Salt.Size]: [0x8d2c8431, 0], [Salt.SizeSpeed]: [0xf3857f6f, 0], [Salt.Rotation]: [0x6aed452e, 0], [Salt.RotationSpeed]: [0xdec4aea1, 0],
  [Salt.Noise]: [0x3edcba94, 0], [Salt.NoisePosition]: [0xb77ce39a, 0], [Salt.NoiseRotation]: [0xa92bedcb, 0], [Salt.NoiseSize]: [0x38683aaf, 0],
  [Salt.Frame]: [0x13740583, 0], [Salt.StartFrame]: [0x56b3dbb0, 0], [Salt.Row]: [0xaf502044, 0], [Salt.FlipU]: [0x294fb5c7, 0], [Salt.FlipV]: [0x00d4cb82, 0],
  [Salt.TrailRatio]: [0x0abff360, 0], [Salt.TrailLife]: [0x34bbab1b, 0], [Salt.TrailWidth]: [0xfedc345b, 0],
  [Salt.CustomColor]: [0x73a7f7bb, 0], [Salt.CustomColor2]: [0x73a7f7bf, 0],
};
for (let k = 0; k < 4; k++) OFFSETS[Salt.Stable + k] = [0x3fb09a55 + k, 0];
for (let k = 0; k < 8; k++) OFFSETS[Salt.Custom + k] = [0x73a7f7bb + k, 0];
