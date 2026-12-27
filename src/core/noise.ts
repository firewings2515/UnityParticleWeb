import type { NoiseQuality, Vec3 } from './types';

// The Noise module, worked out from Unity's own output (docs/BENCH.md): particles follow the curl of three Perlin
// noise fields, which are 1D, 2D or 3D by quality. Where in the noise a system starts is random, as in Unity.

/** Ken Perlin's published table; the signs of Unity's noise follow it exactly. */
const TABLE = [
  151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225, 140, 36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148,
  247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32, 57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175,
  74, 165, 71, 134, 139, 48, 27, 166, 77, 146, 158, 231, 83, 111, 229, 122, 60, 211, 133, 230, 220, 105, 92, 41, 55, 46, 245, 40, 244, 102, 143, 54,
  65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208, 89, 18, 169, 200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64,
  52, 217, 226, 250, 124, 123, 5, 202, 38, 147, 118, 126, 255, 82, 85, 212, 207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213,
  119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9, 129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232, 178, 185, 112, 104,
  218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162, 241, 81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106, 157,
  184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93, 222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180,
];
const PERM = Uint8Array.from({ length: 512 }, (_, i) => TABLE[i & 255]);
const D = Math.SQRT2;
const G2 = [[1, 1], [-1, 1], [1, -1], [-1, -1], [D, 0], [-D, 0], [0, D], [0, -D]];
const G3 = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1], [1, 1, 0], [-1, 1, 0], [0, -1, 1], [0, -1, -1]];
const fade = (f: number) => f * f * f * (f * (f * 6 - 15) + 10), slope = (f: number) => 30 * f * f * (f - 1) * (f - 1);

const out = [0, 0, 0];
/** Derivatives of Perlin noise along its first `dims` coordinates. */
export function noiseSlope(dims: 1 | 2 | 3, x: number, y: number, z: number): number[] {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  x -= ix; y -= iy; z -= iz;
  const u = fade(x), du = slope(x), a = PERM[ix & 255], b = PERM[(ix + 1) & 255];
  out[0] = out[1] = out[2] = 0;
  if (dims === 1) {
    const g0 = a & 1 ? -2 : 2, g1 = b & 1 ? -2 : 2;
    out[0] = g0 + u * (g1 - g0) + du * (g1 * (x - 1) - g0 * x);
    return out;
  }
  const v = fade(y), dv = slope(y), w = dims === 3 ? fade(z) : 0, dw = dims === 3 ? slope(z) : 0;
  for (let c = 0; c < (dims === 3 ? 8 : 4); c++) {
    const cx = c & 1, cy = c >> 1 & 1, cz = c >> 2, X = x - cx, Y = y - cy, Z = z - cz;
    const wx = cx ? u : 1 - u, wy = cy ? v : 1 - v, wz = cz ? w : 1 - w;
    let h = PERM[(cx ? b : a) + ((iy + cy) & 255)], g: number[], n: number;
    if (dims === 3) { h = PERM[h + ((iz + cz) & 255)]; g = G3[h & 15]; n = g[0] * X + g[1] * Y + g[2] * Z; out[2] += wx * wy * ((cz ? dw : -dw) * n + wz * g[2]); }
    else { g = G2[h & 7]; n = g[0] * X + g[1] * Y; }
    out[0] += wy * wz * ((cx ? du : -du) * n + wx * g[0]);
    out[1] += wx * wz * ((cy ? dv : -dv) * n + wy * g[1]);
  }
  return out;
}

const DIMS = { Low: 1, Medium: 2, High: 3 } as const;
/** Far enough apart for the three fields to have nothing to do with each other. */
const APART = 85;

/** One octave at a place in the noise. `scroll` moves each field along an axis of its own. */
export function curl(quality: NoiseQuality, x: number, y: number, z: number, scroll: number, to: Vec3, scale: number) {
  const d = DIMS[quality];
  if (d === 1) {
    to.x += noiseSlope(1, y + scroll, 0, 0)[0] * scale;
    to.y += noiseSlope(1, z + scroll + APART, 0, 0)[0] * scale;
    to.z += noiseSlope(1, x + scroll + 2 * APART, 0, 0)[0] * scale;
    return;
  }
  // Fields across x, y and z; at medium quality each is flat along its own axis.
  let g = d === 3 ? noiseSlope(3, y, z, x + scroll) : noiseSlope(2, z + scroll, y, 0);
  if (d === 3) { to.y += g[1] * scale; to.z -= g[0] * scale; } else { to.y += g[0] * scale; to.z -= g[1] * scale; }
  g = d === 3 ? noiseSlope(3, z + APART, x, y + scroll) : noiseSlope(2, x + scroll + APART, z, 0);
  if (d === 3) { to.z += g[1] * scale; to.x -= g[0] * scale; } else { to.z += g[0] * scale; to.x -= g[1] * scale; }
  g = d === 3 ? noiseSlope(3, x + 2 * APART, y, z + scroll) : noiseSlope(2, y + scroll + 2 * APART, x, 0);
  if (d === 3) { to.x += g[1] * scale; to.y -= g[0] * scale; } else { to.x += g[0] * scale; to.y -= g[1] * scale; }
}
