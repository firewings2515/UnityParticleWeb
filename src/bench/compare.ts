type Particles = { count: number; data: ArrayLike<number> };
export const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', '大小', '旋轉', 'R', 'G', 'B', 'A'];

export interface ImageDiff { /** Share of the pixels that show anything, on either side, and differ by more than 8/255. */ bad: number; max: number; mean: number }
export function compareImages(a: ArrayLike<number>, b: ArrayLike<number>, background: number[]): ImageDiff {
  let drawn = 0, bad = 0, max = 0, sum = 0;
  for (let i = 0; i < a.length; i += 4) {
    let d = 0, lit = 0;
    for (let k = 0; k < 3; k++) {
      d = Math.max(d, Math.abs(a[i + k] - b[i + k]));
      lit = Math.max(lit, Math.abs(a[i + k] - background[k]), Math.abs(b[i + k] - background[k]));
    }
    if (lit <= 2) continue;
    drawn++; sum += d;
    if (d > 8) bad++;
    if (d > max) max = d;
  }
  return drawn ? { bad: bad / drawn, max, mean: sum / drawn } : { bad: 0, max: 0, mean: 0 };
}

/** Largest difference per field once both sides are put in the same order; null when the counts differ. */
export function compareParticles(a: Particles, b: Particles): number[] | null {
  if (a.count !== b.count) return null;
  const order = (p: Particles) => Array.from({ length: p.count }, (_, i) => i).sort((i, j) => {
    for (const k of [0, 1, 2, 6]) { const d = p.data[i * 12 + k] - p.data[j * 12 + k]; if (Math.abs(d) > 1e-3) return d; }
    return 0;
  });
  const p = order(a), q = order(b), out = FIELDS.map(() => 0);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < 12; k++) {
    let d = Math.abs(a.data[p[i] * 12 + k] - b.data[q[i] * 12 + k]);
    if (k === 7) { d %= 360; d = Math.min(d, 360 - d); }
    out[k] = Math.max(out[k], d);
  }
  return out;
}

/** Two-sample Kolmogorov-Smirnov distance per field: 0 is the same distribution, 1 no overlap at all. */
export function compareDistributions(a: Particles, b: Particles): number[] {
  return FIELDS.map((_, k) => {
    const col = (p: Particles) => Float64Array.from({ length: p.count }, (_, i) => Math.round(p.data[i * 12 + k] * 1e3) / 1e3).sort();
    const x = col(a), y = col(b);
    // Unity reports colours in 8 bits, so constants land on either side of a step.
    if (k > 7 && Array.from({ length: 101 }, (_, q) => Math.abs(x[Math.floor((x.length - 1) * q / 100)] - y[Math.floor((y.length - 1) * q / 100)])).every(v => v <= 0.006)) return 0;
    let i = 0, j = 0, d = 0;
    while (i < x.length && j < y.length) {
      const v = Math.min(x[i], y[j]);
      while (i < x.length && x[i] === v) i++;
      while (j < y.length && y[j] === v) j++;
      d = Math.max(d, Math.abs(i / x.length - j / y.length));
    }
    return d;
  });
}
/** What chance alone produces, at about 1 in 1000. */
/** For each channel, how far apart the distributions of the colours in flat places are (Kolmogorov–Smirnov), two steps of 255 being the same. */
export function compareColours(a: ArrayLike<number>, b: ArrayLike<number>, width: number, bg: number[]): number[] {
  const sums = (p: ArrayLike<number>) => {
    const all = [0, 1, 2].map(() => new Float64Array(256)), at = (i: number, c: number) => p[i * 4 + c];
    let n = 0;
    for (let i = width + 1; i < p.length / 4 - width - 1; i++) {
      if ([0, 1, 2].every(c => Math.abs(at(i, c) - bg[c]) < 3) || [1, -1, width, -width].some(d => [0, 1, 2].some(c => at(i, c) !== at(i + d, c)))) continue;
      n++;
      for (const c of [0, 1, 2]) all[c][at(i, c)]++;
    }
    for (const s of all) for (let v = 0, sum = 0; v < 256; v++) s[v] = (sum += s[v]) / Math.max(1, n);
    return all;
  };
  const u = sums(a), w = sums(b);
  return u.map((x, c) => { let far = 0; for (let v = 0; v < 256; v++) far = Math.max(far, (v > 1 ? x[v - 2] : 0) - w[c][v], (v > 1 ? w[c][v - 2] : 0) - x[v]); return far; });
}

export const ksLimit = (n: number, m: number) => 1.95 * Math.sqrt((n + m) / Math.max(1, n * m));
