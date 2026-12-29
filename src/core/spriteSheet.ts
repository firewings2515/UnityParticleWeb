import { defaultSprite } from './defaults';
import type { Pixels } from './images';
import type { SheetSprite } from './types';

export const MOST_SPRITES = 256;
type Rect = Pick<SheetSprite, 'x' | 'y' | 'width' | 'height'>;
const seen = (p: Pixels, x: number, up: number) => p.data[((p.height - 1 - up) * p.width + x) * 4 + 3] > 0;
const named = (rects: Rect[]): SheetSprite[] => rects.slice(0, MOST_SPRITES).map((r, i) => ({ ...defaultSprite(`Sprite ${i + 1}`), ...r }));

/** Even parts, row by row from the top left. What is all transparent is left out, as in Unity's Sprite Editor. */
export function sliceGrid(p: Pixels, columns: number, rows: number): SheetSprite[] {
  const width = Math.floor(p.width / columns), height = Math.floor(p.height / rows), out: Rect[] = [];
  if (width < 1 || height < 1) return [];
  for (let row = 0; row < rows; row++) for (let i = 0; i < columns; i++) {
    const r = { x: i * width, y: p.height - (row + 1) * height, width, height };
    let any = false;
    for (let y = r.y; y < r.y + height && !any; y++) for (let x = r.x; x < r.x + width && !any; x++) any = seen(p, x, y);
    if (any) out.push(r);
  }
  return named(out);
}

/** A part around each group of touching pixels that are not transparent, in reading order. */
export function sliceIslands(p: Pixels, least = 4): SheetSprite[] {
  const { width: w, height: h } = p, done = new Uint8Array(w * h), found: Rect[] = [], stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (done[start] || !seen(p, start % w, Math.floor(start / w))) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    done[start] = 1; stack.push(start);
    while (stack.length) {
      const at = stack.pop()!, x = at % w, y = (at - x) / w;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
        const next = v * w + u;
        if (!done[next] && seen(p, u, v)) { done[next] = 1; stack.push(next); }
      }
    }
    if (x1 - x0 + 1 >= least || y1 - y0 + 1 >= least) found.push({ x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 });
  }
  // Rows: whatever overlaps the highest one that is left.
  const out: Rect[] = [];
  let left = found.sort((a, b) => b.y + b.height - a.y - a.height);
  while (left.length) {
    const { y } = left[0], row = left.filter(r => r.y + r.height > y);
    out.push(...row.sort((a, b) => a.x - b.x));
    left = left.filter(r => r.y + r.height <= y);
  }
  return named(out);
}

/** Puts pictures on one, a little apart so that they do not bleed into each other. */
export function packPictures(list: Pixels[], gap = 2): { picture: Pixels; sprites: SheetSprite[] } {
  const widest = Math.max(...list.map(p => p.width)), area = list.reduce((n, p) => n + (p.width + gap) * (p.height + gap), 0);
  const width = Math.max(widest, Math.ceil(Math.sqrt(area)));
  let x = 0, top = 0, tall = 0;
  const places = list.map(p => {
    if (x && x + p.width > width) { x = 0; top += tall + gap; tall = 0; }
    const at = { x, top };
    x += p.width + gap; tall = Math.max(tall, p.height);
    return at;
  });
  const height = top + tall, data = new Uint8Array(width * height * 4);
  list.forEach((p, i) => { for (let y = 0; y < p.height; y++) data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((places[i].top + y) * width + places[i].x) * 4); });
  return { picture: { width, height, data }, sprites: named(list.map((p, i) => ({ x: places[i].x, y: height - places[i].top - p.height, width: p.width, height: p.height }))) };
}
