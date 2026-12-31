import type { Color, Gradient, Keyframe, MinMaxCurve, MinMaxGradient } from './types';

const stepped = (t: number | null) => t === null || !Number.isFinite(t);

/** Evaluates a Unity AnimationCurve segment list. Keys must be sorted by time. */
export function evalCurve(keys: Keyframe[], t: number): number {
  const n = keys.length;
  if (n === 0) return 0;
  if (t <= keys[0].time) return keys[0].value;
  if (t >= keys[n - 1].time) return keys[n - 1].value;
  let i = 1;
  while (keys[i].time <= t) i++;
  const a = keys[i - 1], b = keys[i];
  const dt = b.time - a.time;
  if (dt <= 0) return b.value;
  if (stepped(a.outTangent) || stepped(b.inTangent)) return a.value;
  const m0 = a.outTangent!, m1 = b.inTangent!;
  const u = (t - a.time) / dt;
  const wOut = a.weightedMode & 2, wIn = b.weightedMode & 1;
  if (!wOut && !wIn) {
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * a.value + (u3 - 2 * u2 + u) * dt * m0
      + (3 * u2 - 2 * u3) * b.value + (u3 - u2) * dt * m1;
  }
  // Weighted tangents: a cubic Bezier whose x must be solved for t.
  const w0 = wOut ? a.outWeight : 1 / 3, w1 = wIn ? b.inWeight : 1 / 3;
  const x1 = w0, x2 = 1 - w1;
  let lo = 0, hi = 1, s = u;
  for (let k = 0; k < 24; k++) {
    s = (lo + hi) / 2;
    const r = 1 - s;
    const x = 3 * r * r * s * x1 + 3 * r * s * s * x2 + s * s * s;
    if (x < u) lo = s; else hi = s;
  }
  const r = 1 - s;
  return r * r * r * a.value + 3 * r * r * s * (a.value + w0 * dt * m0)
    + 3 * r * s * s * (b.value - w1 * dt * m1) + s * s * s * b.value;
}

export function evalMinMax(c: MinMaxCurve, t: number, rand: number): number {
  switch (c.mode) {
    case 'Constant': return c.constantMax;
    case 'TwoConstants': return c.constantMin + (c.constantMax - c.constantMin) * rand;
    case 'Curve': return evalCurve(c.curveMax, t) * c.curveMultiplier;
    case 'TwoCurves': {
      const a = evalCurve(c.curveMin, t), b = evalCurve(c.curveMax, t);
      return (a + (b - a) * rand) * c.curveMultiplier;
    }
  }
}

/** Upper bound of the values a curve can produce (used for timeline length). */
export function maxOf(c: MinMaxCurve): number {
  if (c.mode === 'Constant') return c.constantMax;
  if (c.mode === 'TwoConstants') return Math.max(c.constantMin, c.constantMax);
  let m = 0;
  // The keys themselves are included: they are where a smooth curve peaks.
  const at = [...c.curveMin, ...c.curveMax].map(k => k.time);
  for (let i = 0; i <= 64; i++) at.push(i / 64);
  for (const t of at) m = Math.max(m, evalMinMax(c, t, 0), evalMinMax(c, t, 1));
  return m;
}

/** Between two numbers in 8 bits, as Unity's renderer does it (measured, docs/BENCH.md). */
const lerp8 = (a: number, b: number, u: number) => { const from = Math.round(a * 255); return (from + Math.round((Math.round(b * 255) - from) * Math.floor(u * 255) / 256)) / 255; };

/** `bytes`: with the precision that reaches the screen. */
export function evalGradient(g: Gradient, t: number, out: Color, fixed = g.mode === 'Fixed', bytes = false): Color {
  const ck = g.colorKeys, ak = g.alphaKeys;
  let i = 0;
  while (i < ck.length && ck[i].time < t) i++;
  if (i === 0 || i === ck.length || fixed) {
    const k = ck[Math.min(i, ck.length - 1)];
    out.r = k.r; out.g = k.g; out.b = k.b;
  } else {
    const a = ck[i - 1], b = ck[i], u = (t - a.time) / (b.time - a.time);
    if (bytes) { out.r = lerp8(a.r, b.r, u); out.g = lerp8(a.g, b.g, u); out.b = lerp8(a.b, b.b, u); }
    else { out.r = a.r + (b.r - a.r) * u; out.g = a.g + (b.g - a.g) * u; out.b = a.b + (b.b - a.b) * u; }
  }
  i = 0;
  while (i < ak.length && ak[i].time < t) i++;
  if (i === 0 || i === ak.length || fixed) out.a = ak[Math.min(i, ak.length - 1)].alpha;
  else {
    const a = ak[i - 1], b = ak[i];
    const u = (t - a.time) / (b.time - a.time);
    out.a = bytes ? lerp8(a.alpha, b.alpha, u) : a.alpha + (b.alpha - a.alpha) * u;
  }
  return out;
}

const tmp: Color = { r: 0, g: 0, b: 0, a: 0 };
export function evalMinMaxGradient(g: MinMaxGradient, t: number, rand: number, out: Color, bytes = false): Color {
  switch (g.mode) {
    case 'Color': return Object.assign(out, g.colorMax);
    case 'Gradient': return evalGradient(g.gradientMax, t, out, undefined, bytes);
    case 'RandomColor': return evalGradient(g.gradientMax, rand, out);
    case 'TwoColors': return mix(g.colorMin, g.colorMax, rand, out);
    case 'TwoGradients':
      evalGradient(g.gradientMin, t, tmp, undefined, bytes);
      evalGradient(g.gradientMax, t, out, undefined, bytes);
      // Measured: how much of each comes in steps, too.
      return mix(tmp, out, Math.floor(rand * 255) / 256, out);
  }
}

function mix(a: Color, b: Color, u: number, out: Color): Color {
  const r = a.r + (b.r - a.r) * u, g = a.g + (b.g - a.g) * u, bl = a.b + (b.b - a.b) * u, al = a.a + (b.a - a.a) * u;
  out.r = r; out.g = g; out.b = bl; out.a = al;
  return out;
}
