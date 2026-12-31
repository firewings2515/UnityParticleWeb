import { evalMinMax } from '../core/curve';
import type { Placement } from '../core/hierarchy';
import { FIXED_STEP, ParticleSim } from '../core/simulation';
import type { MinMaxCurve, ParticleSystemConfig } from '../core/types';
import type { Tape } from './replay';

// Unity draws other random numbers than the web version. Whether two numbers of particles differ for that reason alone
// shows once every particle of the simulation lives as long as the one that Unity had at that moment.

const random = (c: MinMaxCurve) => c.mode === 'TwoConstants' ? c.constantMin !== c.constantMax : c.mode === 'TwoCurves';
/** What random numbers decide about how many particles a system has. */
export interface Chance { life: boolean; /** Anything else, for which no recording can stand in. */ other: boolean }
export function chance(c: ParticleSystemConfig): Chance {
  const e = c.emission, t = c.trigger, k = c.collision;
  return {
    life: random(c.main.startLifetime) || c.lifetimeByEmitterSpeed.enabled && random(c.lifetimeByEmitterSpeed.curve),
    other: random(c.main.startDelay) || e.enabled && (random(e.rateOverTime) || random(e.rateOverDistance) || e.bursts.some(b => b.probability < 1 || random(b.count))) ||
      k.enabled || t.enabled && [t.inside, t.outside, t.enter, t.exit].includes('Kill'),
  };
}

interface Birth { at: number; life: number }
/** When and for how long every particle of a layer lived, in the seconds of a simulation of the same settings. */
export function births(cfg: ParticleSystemConfig, place: Placement, tape: Tape, layer: number): { list: Birth[]; /** Where that clock is after every step. */ ends: number[]; /** Lifetimes of those that prewarming left behind dead, which count in the first frame; when they were born does not show. */ gone: number[] } {
  // How time goes by does not depend on random numbers; without emission this is quick.
  const clock = new ParticleSim({ ...cfg, emission: { ...cfg.emission, enabled: false } }, 0, place), out: Birth[] = [], ends: number[] = [], gone: number[] = [];
  let before = new Set<string>();
  for (let step = 0; step < tape.steps; step++) {
    if (step) clock.step();
    ends.push(clock.passed);
    const now = new Set<string>();
    for (const p of tape.lives(step, layer)) {
      const key = `${p.seed} ${p.life}`;
      now.add(key);
      if (!step && p.left <= 0) gone.push(p.life);
      else if (!before.has(key)) out.push({ at: clock.passed - (p.life - p.left), life: p.life });
    }
    before = now;
  }
  return { list: out.sort((a, b) => a.at - b.at), ends, gone };
}

/** Between what a lifetime may be. */
function reach(cfg: ParticleSystemConfig): [number, number] {
  if (cfg.lifetimeByEmitterSpeed.enabled) return [0, Infinity];
  const all = Array.from({ length: 65 }, (_, i) => [0, 1].map(r => evalMinMax(cfg.main.startLifetime, i / 64, r))).flat();
  return [Math.min(...all), Math.max(...all)];
}

/** Lets the particles of `sim` live as long as those of Unity, from the next reset on, and tells how many births then had no counterpart. One that Unity never showed goes missing only if it may have died that soon. */
export function follow(sim: ParticleSim, { list, ends, gone }: ReturnType<typeof births>) {
  const [shortest] = reach(sim.cfg);
  let free: Birth[] = [], alone = 0;
  sim.fate = () => {
    const dead = [...gone];
    free = [...list]; alone = 0;
    let step = 0;
    return (born, life) => {
      let best = -1;
      for (let i = 0; i < free.length && free[i].at < born + NEAR; i++) if (Math.abs(free[i].at - born) < NEAR && (best < 0 || Math.abs(free[i].at - born) < Math.abs(free[best].at - born))) best = i;
      if (best >= 0) return free.splice(best, 1)[0].life;
      // The first sight of it would have been at the end of the step, or of the prewarming.
      while (step < ends.length - 1 && ends[step] < born - 1e-6) step++;
      const age = ends[step] - born, k = step ? -1 : dead.findIndex(l => l < age);
      if (k >= 0) return dead.splice(k, 1)[0];
      if (shortest < age) return null;
      alone++;
      return life;
    };
  };
  return { unpaired: () => ({ web: alone, unity: free.length }) };
}
/** How far apart two times of birth may be, in the seconds of the scene. */
const NEAR = FIXED_STEP / 4;

export type Verdict = 'same' | 'wrong' | 'life' | 'chance';
/** What each verdict says of a layer whose numbers of particles are not the same. */
export const VERDICTS: Record<Verdict, string> = { same: '相同', wrong: '不該不同', life: '只差在隨機壽命', chance: '有其他亂數，看平均差' };

/** Steps of the simulation, 60 a second, at which the numbers of particles differ. */
export interface Off { wrong: number; /** The first of them, -1 if none is, and what they are there. */ first: number; at: [web: number, unity: number]; /** The most that they are apart, Web less Unity. */ most: number }
export interface Judgement {
  verdict: Verdict;
  raw: Off;
  /** Once every particle lives as long as that of Unity; null where no lifetime is random. */
  fitted: Off | null;
  /** Births that only one of the two had; null where they cannot be told, as other particles emit them. */
  unpaired: { web: number; unity: number } | null;
  /** Lifetimes that Unity had and the settings do not allow. */
  outside: number;
}

/** Why the numbers of particles differ, layer by layer; null where the recording has none. Stops after each step, as it may take a while. */
export function* judge(systems: ParticleSystemConfig[], places: Placement[], seeds: readonly number[], tape: Tape, match: readonly number[]): Generator<void, (Judgement | null)[]> {
  const outside = systems.map(() => 0), pairs: (ReturnType<typeof follow> | null)[] = systems.map(() => null), free = systems.map(c => chance(c).life);
  const run = (told: boolean) => {
    const sims = systems.map((s, i) => new ParticleSim(s, seeds[i], places[i]));
    ParticleSim.link(systems, sims);
    if (told) sims.forEach((sim, i) => { if (match[i] >= 0 && places[i].active && !sim.fed) {
      const theirs = births(systems[i], places[i], tape, match[i]), [low, high] = reach(systems[i]);
      outside[i] = theirs.list.filter(b => b.life < low * 0.98 - 1e-3 || b.life > high * 1.02 + 1e-3).length;
      pairs[i] = follow(sim, theirs);
    } });
    ParticleSim.seek(sims, 0);
    return sims;
  };
  const all = [run(false), run(true)], off = all.map(l => l.map((): Off => ({ wrong: 0, first: -1, at: [0, 0], most: 0 })));
  for (let step = 0; step < tape.steps; step++) {
    all.forEach((sims, w) => {
      if (step) for (const s of sims) s.step();
      sims.forEach((s, i) => {
        if (match[i] < 0) return;
        const web = places[i].active ? s.count : 0, unity = tape.get(step, match[i]).count, o = off[w][i];
        if (web === unity) return;
        o.wrong++;
        if (o.first < 0) { o.first = step; o.at = [web, unity]; }
        if (Math.abs(web - unity) > Math.abs(o.most)) o.most = web - unity;
      });
    });
    yield;
  }
  return systems.map((s, i) => {
    if (match[i] < 0) return null;
    const { other } = chance(s), raw = off[0][i], fitted = free[i] && pairs[i] ? off[1][i] : null;
    // From other particles: where those are is up to chance as well, and in what order they emit is not known.
    const verdict: Verdict = !raw.wrong ? 'same' : outside[i] && free[i] ? 'wrong' : fitted && !fitted.wrong ? 'life' : other || all[0][i].fed ? 'chance' : 'wrong';
    return { verdict, raw, fitted, unpaired: pairs[i]?.unpaired() ?? null, outside: outside[i] };
  });
}
