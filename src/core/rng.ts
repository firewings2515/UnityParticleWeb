/** mulberry32: small, seedable, good enough for visual randomness. */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    return hash(this.s);
  }
}

function hash(s: number): number {
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Stable per-particle random for one purpose (salt), independent of draw order. */
export const particleRandom = (seed: number, salt: number) =>
  hash((Math.imul(seed, 0x9e3779b1) + Math.imul(salt, 0x85ebca6b)) >>> 0);

export const newSeed = () => (Math.random() * 0xffffffff) >>> 0;

// Salts keep each module's per-particle random independent.
export const enum Salt { Color = 1, Size, Rotation, Frame, StartFrame, Row, Gravity, FlipU, FlipV, VelocityX, VelocityY, VelocityZ, OrbitX, OrbitY, OrbitZ, CenterX, CenterY, CenterZ, Radial, SpeedModifier,
  LimitX, LimitY, LimitZ, Drag, ForceX, ForceY, ForceZ, Inherit, ColorSpeed, SizeSpeed, RotationSpeed, Noise, NoisePosition, NoiseRotation, NoiseSize, TrailRatio, TrailLife, TrailWidth, Bounce, Dampen, LifetimeLoss, FlipW, CustomColor, CustomColor2, /** And the 7 after it. */ Custom = 60, /** And the 3 after it. */ Stable = 70, /** And the 3 after it. */ Varying = 80, /** And the 3 after it. */ Lane = 90, /** And the 64 after it. */ Field = 100 }
