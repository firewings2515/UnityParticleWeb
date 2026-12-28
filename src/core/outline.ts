import type { Pixels } from './images';

/** Points in pixels from the bottom left, two numbers each, and clockwise triangles between them. */
export interface Outline { points: number[]; triangles: number[] }
const MAX_POINTS = 2000;

/** What Unity's Tight sprites do, roughly: a coarse polygon around everything that is not fully transparent, a little outside of it, without holes. */
export function outlineOf(p: Pixels): Outline {
  // A picture of dust would take forever; it gets coarser until it does not.
  for (let grow = 2; ; grow *= 2) {
    const loops = trace(widen(p, grow), p.width, p.height).map(l => simplify(l, grow * 0.7)).filter(l => l.length > 2);
    if (loops.reduce((n, l) => n + l.length, 0) <= MAX_POINTS) loops.forEach((_, i) => coarsen(loops, i, p.width, p.height));
    const count = loops.reduce((n, l) => n + l.length, 0);
    if (count > MAX_POINTS && grow < 64) continue;
    if (!count || count > MAX_POINTS) return whole(p.width, p.height);
    const out: Outline = { points: [], triangles: [] };
    for (const l of loops) { const from = out.points.length / 2; for (const [x, y] of l) out.points.push(x, y); for (const i of cut(l)) out.triangles.push(from + i); }
    return out;
  }
}
/** In Unity's order. */
export const whole = (w: number, h: number): Outline => ({ points: [0, h, w, h, 0, 0, w, 0], triangles: [0, 1, 2, 2, 1, 3] });

/** Which pixels are at most `by` steps from one that shows; bottom row first. */
function widen({ width: w, height: h, data }: Pixels, by: number): Uint8Array {
  const far = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[((h - 1 - y) * w + x) * 4 + 3] > 0) far[y * w + x] = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; far[i] = Math.min(far[i], (x ? far[i - 1] : 254) + 1, (y ? far[i - w] : 254) + 1); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; far[i] = Math.min(far[i], (x < w - 1 ? far[i + 1] : 254) + 1, (y < h - 1 ? far[i + w] : 254) + 1); }
  return far.map(d => (d <= by ? 1 : 0));
}

type Point = [x: number, y: number];
/** Walks clockwise around every patch of pixels. What is inside of a patch, holes and all, belongs to it. */
function trace(on: Uint8Array, w: number, h: number): Point[][] {
  const loops: Point[][] = [], seen = new Uint8Array(w * h), at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && on[y * w + x] === 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on[y * w + x] || seen[y * w + x]) continue;
    // The lowest pixel, and of these the leftmost: its left side is on the outline.
    const loop: Point[] = [];
    let px = x, py = y, dx = 0, dy = 1;
    do {
      loop.push([px, py]);
      px += dx; py += dy;
      // The pixels ahead, to the left and right of the way.
      const left = at(px + (dx - dy - 1) / 2, py + (dy + dx - 1) / 2), right = at(px + (dx + dy - 1) / 2, py + (dy - dx - 1) / 2);
      if (!right) [dx, dy] = [dy, -dx]; else if (left) [dx, dy] = [-dy, dx];
    } while (px !== x || py !== y || dx !== 0 || dy !== 1);
    loops.push(loop);
    fill(loop, seen, w);
  }
  return loops;
}
/** Marks everything inside of a loop. */
function fill(loop: Point[], seen: Uint8Array, w: number) {
  const rows = new Map<number, number[]>();
  loop.forEach(([x, y], i) => { const v = loop[(i + 1) % loop.length][1]; if (v !== y) { const row = Math.min(y, v); let r = rows.get(row); if (!r) rows.set(row, r = []); r.push(x); } });
  for (const [y, xs] of rows) { xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) seen.fill(1, y * w + xs[i], y * w + xs[i + 1]); }
}

/** Leaves out points that are no further than `off` from the line between those that stay. */
function simplify(loop: Point[], off: number): Point[] {
  const n = loop.length, keep = new Uint8Array(n), away = (i: number, a: Point, b: Point) => { const [x, y] = loop[i % n], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); };
  let start = 0, end = 0;
  for (let i = 0; i < n; i++) { if (loop[i][0] + loop[i][1] < loop[start][0] + loop[start][1]) start = i; if (loop[i][0] + loop[i][1] > loop[end][0] + loop[end][1]) end = i; }
  keep[start] = keep[end] = 1;
  const todo = [[start, end < start ? end + n : end], [end, start < end ? start + n : start]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    let worst = off, at = -1;
    for (let i = a + 1; i < b; i++) { const d = away(i, loop[a % n], loop[b % n]); if (d > worst) { worst = d; at = i; } }
    if (at >= 0) { keep[at % n] = 1; todo.push([a, at], [at, b]); }
  }
  return loop.filter((_, i) => keep[i]);
}

/** Lets a loop grow over small bays and corners until it has few points. Measured: Unity keeps about ten, more on something large. */
function coarsen(loops: Point[][], which: number, w: number, h: number) {
  const l = loops[which], twice = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (a: Point, b: Point, c: Point, p: Point) => twice(a, b, p) >= 0 && twice(b, c, p) >= 0 && twice(c, a, p) >= 0;
  const area = l.reduce((n, a, i) => n - (a[0] * l[(i + 1) % l.length][1] - a[1] * l[(i + 1) % l.length][0]) / 2, 0), enough = Math.max(9, area / 2500);
  while (l.length > enough) {
    let least = Infinity, at = -1, put: Point | null = null;
    for (let i = 0; i < l.length; i++) {
      const n = l.length, a = l[(i + n - 1) % n], b = l[i], c = l[(i + 1) % n], d = l[(i + 2) % n], bay = twice(a, b, c);
      let more: number, corner: Point | null = null;
      if (bay >= 0) more = bay;
      else {
        if (twice(b, c, d) >= 0) continue;
        // Where the edges before and after this one would meet.
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - d[0], vy = c[1] - d[1], cross = ux * vy - uy * vx;
        if (cross <= 0) continue;
        const t = ((c[0] - b[0]) * vy - (c[1] - b[1]) * vx) / cross;
        corner = [b[0] + ux * t, b[1] + uy * t];
        if (t < 0 || corner[0] < 0 || corner[1] < 0 || corner[0] > w || corner[1] > h) continue;
        more = -twice(b, corner, c);
      }
      if (more >= least) continue;
      const t: [Point, Point, Point] = corner ? [b, c, corner] : [a, b, c];
      if (loops.some(o => o.some(p => p !== a && p !== b && p !== c && inside(...t, p)))) continue;
      least = more; at = i; put = corner;
    }
    if (at < 0) return;
    if (put) { l[at] = put; l.splice((at + 1) % l.length, 1); } else l.splice(at, 1);
  }
}

/** Triangles of a clockwise polygon, by cutting off one corner after another. */
function cut(loop: Point[]): number[] {
  const left = loop.map((_, i) => i), out: number[] = [], turn = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  while (left.length > 3) {
    let best = -1, most = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const ia = left[(i || left.length) - 1], ib = left[i], ic = left[(i + 1) % left.length], a = loop[ia], b = loop[ib], c = loop[ic], area = -turn(a, b, c);
      if (area < 0) continue;
      // Thin slivers last. Points on a corner itself are where the outline touches itself.
      const size = area / Math.max(1e-9, Math.hypot(b[0] - a[0], b[1] - a[1]) ** 2 + Math.hypot(c[0] - b[0], c[1] - b[1]) ** 2 + Math.hypot(a[0] - c[0], a[1] - c[1]) ** 2);
      if (size <= most) continue;
      if (left.some(k => k !== ia && k !== ib && k !== ic && turn(a, b, loop[k]) <= 0 && turn(b, c, loop[k]) <= 0 && turn(c, a, loop[k]) <= 0 && !same(loop[k], a) && !same(loop[k], b) && !same(loop[k], c))) continue;
      most = size; best = i;
    }
    if (best < 0) break;
    const [a, b, c] = [left[(best || left.length) - 1], left[best], left[(best + 1) % left.length]];
    if (turn(loop[a], loop[b], loop[c]) !== 0) out.push(a, b, c);
    left.splice(best, 1);
  }
  if (left.length === 3 && turn(loop[left[0]], loop[left[1]], loop[left[2]]) < 0) out.push(...left);
  return out;
}
const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
