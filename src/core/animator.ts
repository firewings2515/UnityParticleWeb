import type { Clip, ModelData } from './model';
import { NO_CLIP } from './model';
import type { AnimatorState } from './types';

/** A clip somewhere in its run, and how much it counts. No clip stands for the model as it is without any. */
export interface Layer { clip: Clip | undefined; time: number; weight: number }

/** How much each clip of a 1D blend tree counts. */
export function treeWeights(motions: readonly { threshold: number }[], at: number): number[] {
  const order = motions.map((_, i) => i).sort((a, b) => motions[a].threshold - motions[b].threshold), out = motions.map(() => 0);
  if (!order.length) return out;
  let k = order.findIndex(i => motions[i].threshold > at);
  if (k < 0) k = order.length;
  if (k === 0 || k === order.length) { out[order[k ? k - 1 : 0]] = 1; return out; }
  const a = order[k - 1], b = order[k], share = (at - motions[a].threshold) / (motions[b].threshold - motions[a].threshold);
  out[a] = 1 - share; out[b] = share;
  return out;
}

const find = (m: ModelData, name: string) => (name === NO_CLIP ? undefined : m.clips.find(c => c.name === name) ?? m.clips[0]);
interface Playing { state: AnimatorState; parts: { clip: Clip | undefined; weight: number }[]; /** Of one round, in seconds. */ length: number; /** Rounds per second. */ rate: number }
function playing(m: ModelData, state: AnimatorState): Playing {
  const motions = state.motion === 'BlendTree' ? state.motions.filter(x => x.clip !== NO_CLIP) : [], parts = motions.length ? treeWeights(motions, state.blend).map((weight, i) => ({ clip: find(m, motions[i].clip), weight })).filter(p => p.weight > 0) : [{ clip: find(m, state.clip), weight: 1 }];
  // Clips of different lengths go round together. A state without a clip counts as one second.
  const length = parts.reduce((n, p) => n + (p.clip ? Math.max(1e-4, p.clip.length) : 1) * p.weight, 0);
  return { state, parts, length, rate: Math.abs(state.speed) / length };
}
function layers({ state, parts }: Playing, rounds: number, share: number, out: Layer[]) {
  // Backwards the clock still counts up, and the clip is read from its end.
  const n = state.speed < 0 ? 1 - rounds : rounds, at = state.loop ? n - Math.floor(n) : Math.min(1, Math.max(0, n));
  for (const p of parts) out.push({ clip: p.clip, time: at * (p.clip?.length ?? 0), weight: p.weight * share });
}

const MOST = 20000;
/** What an Animator plays `time` seconds after it started: the first state, then wherever the transitions lead. Measured in Unity; see docs/BENCH.md. */
export function animate(m: ModelData, states: readonly AnimatorState[], time: number): Layer[] {
  // Next to a state without a clip the other one counts in full.
  const all = timeline(m, states, time), real = all.filter(l => l.clip && l.weight > 0), sum = real.reduce((n, l) => n + l.weight, 0);
  return real.length ? real.map(l => ({ ...l, weight: l.weight / sum })) : [{ clip: undefined, time: 0, weight: 1 }];
}
function timeline(m: ModelData, states: readonly AnimatorState[], time: number): Layer[] {
  const out: Layer[] = [], all = new Map<number, Playing>(), get = (i: number) => { let p = all.get(i); if (!p) all.set(i, p = playing(m, states[i])); return p; };
  if (!states.length) return out;
  for (let i = 0, start = 0, from = 0, n = 0; ; n++) {
    const now = get(i), { state: s, rate } = now, rounds = start + rate * (time - from), to = states.findIndex(x => x.name === s.next);
    if (to < 0 || !rate || n >= MOST) { layers(now, rounds, 1, out); return out; }
    // Up to 1 it is looked at in every round, and only once it is passed; above that a single time.
    let exit = s.exitTime;
    if (exit <= 1) { exit += Math.floor(start - exit) + 1; if (exit <= start) exit++; }
    if (exit < start) { layers(now, rounds, 1, out); return out; }
    const leaves = from + (exit - start) / rate, lasts = s.fixedDuration ? s.duration : s.duration * now.length / Math.abs(s.speed), into = time - leaves;
    if (into < 0) { layers(now, rounds, 1, out); return out; }
    const then = get(to), entered = s.offset + then.rate * into;
    if (into < lasts) { const share = into / lasts; layers(now, rounds, 1 - share, out); layers(then, entered, share, out); return out; }
    i = to; start = s.offset + then.rate * lasts; from = leaves + lasts;
  }
}
