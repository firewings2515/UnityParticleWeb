// Turns a packed PixelFX sheet into the regular grid that Texture Sheet Animation needs.
// Also runs in Node (scripts/), hence the .ts extension below.
import { spritePlacement, type FxAsset } from './unityAsset.ts';

export interface Pixels { w: number; h: number; data: Uint8Array }
export interface SheetLayout {
  cols: number; rows: number;
  /** Side of a square tile, in pixels, and the tile's top-left corner on the effect's canvas. */
  cell: number; left: number; top: number;
  /** The effect frame shown by each tile. */
  frames: number[];
  seconds: number;
  /** World size of a tile, and its centre relative to the effect's origin (y up). */
  size: number; center: { x: number; y: number };
}

export const MAX_SHEET = 4096;

/** RGBA8, non-interlaced: what the package ships. Decoded here because a canvas drops the colour under zero alpha. */
export async function decodePNG(file: ArrayBuffer): Promise<Pixels> {
  const bytes = new Uint8Array(file), view = new DataView(file), parts: Uint8Array<ArrayBuffer>[] = [];
  if (view.getUint32(0) !== 0x89504e47 || bytes[24] !== 8 || bytes[25] !== 6 || bytes[28] !== 0) throw new Error('不支援的 PNG 格式');
  const w = view.getUint32(16), h = view.getUint32(20), stride = w * 4;
  for (let p = 8; p < bytes.length;) {
    const n = view.getUint32(p);
    if (view.getUint32(p + 4) === 0x49444154) parts.push(bytes.subarray(p + 8, p + 8 + n));
    p += n + 12;
  }
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], o = y * stride, src = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[o + x - 4] : 0, b = y ? out[o + x - stride] : 0, c = x >= 4 && y ? out[o + x - stride - 4] : 0;
      let v = 0;
      if (f === 1) v = a; else if (f === 2) v = b; else if (f === 3) v = (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[o + x] = raw[src + x] + v;
    }
  }
  return { w, h, data: out };
}

/** Billboards are square, so tiles are too: the union of all frames plus a 1 px border. */
export function layoutSheet(fx: FxAsset): SheetLayout {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of fx.frames) {
    const p = spritePlacement(fx, s), x = Math.round(p.x), y = Math.round(p.y);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + s.w); y1 = Math.max(y1, y + s.h);
  }
  const cell = Math.max(x1 - x0, y1 - y0) + 2;
  const left = Math.floor((x0 + x1 - cell) / 2), top = Math.floor((y0 + y1 - cell) / 2);
  const n = fx.frames.length, most = Math.min(64, Math.floor(MAX_SHEET / cell)), want = Math.min(n, most * most);
  let cols = most, rows = most, best = Infinity;
  for (let c = 1; c <= most; c++) {
    const r = Math.ceil(want / c), cost = (c * r - want) * 1000 + Math.abs(c - r);
    if (r <= most && cost < best) { best = cost; cols = c; rows = r; }
  }
  const total = cols * rows, u = fx.pixelsPerUnit;
  return {
    cols, rows, cell, left, top, seconds: n / fx.frameRate, size: cell / u,
    // Every tile is filled, so the plain 0..1 "Frame over Time" curve plays it at the right speed.
    frames: Array.from({ length: total }, (_, i) => Math.floor(((i + 0.5) * n) / total)),
    center: { x: (left + cell / 2 - fx.origin[0]) / u, y: (fx.origin[1] - top - cell / 2) / u },
  };
}

/** Top row first, still premultiplied with the glow baked in. */
export function packSheet(fx: FxAsset, layout: SheetLayout, pages: Map<string, Pixels>): Pixels {
  const { cols, rows, cell, left, top } = layout, w = cols * cell, h = rows * cell, data = new Uint8Array(w * h * 4);
  layout.frames.forEach((f, i) => {
    const s = fx.frames[f], p = pages.get(s.page)!, at = spritePlacement(fx, s);
    const X = (i % cols) * cell + Math.round(at.x) - left, Y = Math.floor(i / cols) * cell + Math.round(at.y) - top;
    for (let y = 0; y < s.h; y++) {
      const from = ((p.h - s.y - s.h + y) * p.w + s.x) * 4;
      data.set(p.data.subarray(from, from + s.w * 4), ((Y + y) * w + X) * 4);
    }
  });
  return { w, h, data };
}
