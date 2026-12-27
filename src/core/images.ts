/** Straight RGBA, top row first. */
export interface Pixels { width: number; height: number; data: Uint8Array | Uint8ClampedArray }
/** Textures the simulation reads, by reference. Filled in by whoever can decode them (render/textures.ts). */
export const images = new Map<string, Pixels>();

/** Channels 0..1 at `u`, `v`, from the bottom left. */
export function pixelAt({ width: w, height: h, data }: Pixels, u: number, v: number, smooth: boolean): [number, number, number, number] {
  const at = (x: number, y: number, c: number) => data[((h - 1 - Math.min(h - 1, Math.max(0, y))) * w + Math.min(w - 1, Math.max(0, x))) * 4 + c] / 255;
  if (!smooth) { const x = Math.floor(u * w), y = Math.floor(v * h); return [at(x, y, 0), at(x, y, 1), at(x, y, 2), at(x, y, 3)]; }
  const x = u * w - 0.5, y = v * h - 0.5, i = Math.floor(x), j = Math.floor(y), s = x - i, t = y - j;
  const mix = (c: number) => (at(i, j, c) * (1 - s) + at(i + 1, j, c) * s) * (1 - t) + (at(i, j + 1, c) * (1 - s) + at(i + 1, j + 1, c) * s) * t;
  return [mix(0), mix(1), mix(2), mix(3)];
}
