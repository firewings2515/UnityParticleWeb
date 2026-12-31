import type { Color, MinMaxCurve, ParticleSystemConfig, Range, SimSpace, SubEmitter, Vec3 } from './types';
import { evalMinMax, evalMinMaxGradient, maxOf } from './curve';
import { predictable, predictedBounds } from './bounds';
import { meshSize } from './meshes';
import { placeAlone, spaceOf, subTarget, turnOf, type Placement, type Space } from './hierarchy';
import { FROM_RENDERER, noOutlet, outletOf, ownSurface, sourceIndex, spriteMesh, type Outlet, type Surface } from './surface';
import { apply, conj, lookRotation, matMul, mul, normalize, quatEuler, rotate, turnScale, type Mat3 } from './math';
import { push } from './forceField';
import { curl } from './noise';
import { Lanes, meshIndex, particleRandom, Salt, Xorshift, type Draws } from './rng';
import { addLine, extend, shorten, startTrail, trailLifetime, trailPoints, travelledBy, type Head, type Lines, type Trail } from './trails';
import { sampleShape, type Sample, type Turn } from './shape';
import { touches } from './trigger';
import { reciprocal } from './reciprocal';

export const FIXED_STEP = 1 / 60;
/** Unity's default Maximum Particle Timestep: a longer step is split up. */
const MAX_STEP = 0.03;
/** Measured from what Unity has left over after prewarming: a hair less than 0.02, so that 50 of them fit into a second. */
const PREWARM_STEP = Math.fround(0.02) - 4 * 2 ** -29;
/** Measured: when prewarming, less time than this is dropped. */
const LEAST = 1e-6;
/** Seconds at the end of prewarming that go by in steps of MAX_STEP. */
const FINE = 5;
/** No more long steps than this, as a lifetime may stand for never: whole cycles before them are left out. */
const MOST = 5000;
/** Measured by how far things fall: what lies further back goes by in long steps, but no longer than a cycle; the last may reach into those seconds. */
const longStep = (span: number, cycle: number) => Math.fround(Math.min(span > 2 * FINE ? 1 : 0.2, cycle));
const GRAVITY = -9.81;
export const FIELDS = 42;
/** How many were born before it. */
const ORDER = 41;
/** One over LIFE, as Unity keeps it. */
const PART = 40;
/** Numbers in a record: eleven texels of what only vertex streams ask for, see `record`. */
export const RECORD = 44;
// Particle record layout. AGE is in percent of LIFE: as in Unity, its rounding decides the step of death.
export const PX = 0, PY = 1, PZ = 2, VX = 3, VY = 4, VZ = 5, AGE = 6, LIFE = 7, SIZE = 8, ROT = 9, CR = 10, CG = 11, CB = 12, CA = 13, SPIN = 14, SIZEY = 15, ROTX = 16, ROTY = 17, SIZEZ = 18,
  /** Velocity the modules add for one step only, and what all velocity is multiplied by. */ AX = 19, AY = 20, AZ = 21, MOD = 22,
  /** What noise makes of the size. */ GROWX = 23, GROWY = 24, /** Velocity of the emitter at birth. */ EX = 25, EY = 26, EZ = 27,
  /** Whether the ring buffer has given its place to another one: it only lives out its time. */ OUT = 28,
  /** Axis a mesh turns around. */ KX = 29, KY = 30, KZ = 31, /** Whether it touched a collider of the trigger. */ WITHIN = 32,
  /** What noise adds, and the sum of that over time: three each. */ PUSH = 33, SHIFT = 36,
  /** Dead, but still in the list, where it takes a place until its trail is gone. */ DEAD = 39;

/** Per-instance output, in Unity (left-handed) world space. */
export interface InstanceBuffers {
  /** Colours in the 8 bits that Unity draws with, rather than what its scripts report. */
  bytes?: boolean;
  posBlend: Float32Array;
  velocity: Float32Array;
  /** size, rotation (radians), frame, next frame */
  misc: Float32Array;
  color: Float32Array;
  /** height, rotation about x and y (radians), mirrored: 1 along x + 2 along y + 4 along z, + 8 times which mesh */
  extra: Float32Array;
  /** Only for meshes: axis of rotation, depth */
  mesh: Float32Array;
  /** Only for shaders that ask for them. */
  custom1: Float32Array;
  custom2: Float32Array;
  /** Share of its life, 1 / lifetime, frame of the sheet with its fraction */
  life: Float32Array;
  random: Float32Array;
}
export const makeBuffers = (n: number, streams = false): InstanceBuffers => ({
  custom1: new Float32Array(streams ? n * 4 : 0), custom2: new Float32Array(streams ? n * 4 : 0), life: new Float32Array(streams ? n * 3 : 0), random: new Float32Array(streams ? n * 4 : 0),
  posBlend: new Float32Array(n * 4), velocity: new Float32Array(n * 3), misc: new Float32Array(n * 4), color: new Float32Array(n * 4), extra: new Float32Array(n * 4), mesh: new Float32Array(n * 4),
});

/** `late` = seconds from birth to the end of the step, `at` = the moment of birth in the cycle. */
interface Birth { burst?: boolean; late: number; at: number }

/** A particle that another system emits from, in world space at the end of the step. */
interface Source {
  key: number; position: Vec3; velocity: Vec3; /** Seconds since its birth, and share of its lifetime. */ age: number; t: number; left: number;
  color: Color; size: Vec3; rotation: Vec3;
}
/** How far emission from one particle has come. */
interface Feed { on: boolean; /** Start Delay, which counts towards the duration here. */ wait: number; time: number; rest: number }
interface Link { from: ParticleSim; to: ParticleSim; cfg: SubEmitter; feeds: Map<number, Feed> }
/** What is different when a particle comes from a source rather than from the emitter. */
interface Origin { source: Source; pace: Vec3; /** Turns from simulation space to the world, facing where the source goes. */ matrix: Mat3; cfg: SubEmitter }

const f32 = Math.fround;
/** Seconds as percent of a lifetime. Measured bit by bit, as is the birth of particles in emit(): the rounding decides in which step one dies. */
const share = (seconds: number, part: number) => f32(f32(f32(seconds) * 100) * part);
/** Not quite 1/100: it decides which sheet frame shows on a boundary, as in Unity. */
const PERCENT = f32(0.01);
const NONE: Vec3 = { x: 0, y: 0, z: 0 };
/** Where a speed is in the range of a module. */
const within = (r: Range, speed: number) => r.max > r.min ? Math.min(1, Math.max(0, (speed - r.min) / (r.max - r.min))) : 0;
/** Particles in a burst. Measured: only whole ones count, and between two constants every whole number is as likely, both ends included. */
const howMany = (c: MinMaxCurve, t: number, r: Draws) => {
  if (c.mode !== 'TwoConstants') return Math.max(0, Math.floor(f32(evalMinMax(c, t, c.mode === 'TwoCurves' ? r.next() : 0))));
  const [a, b] = [c.constantMin, c.constantMax].map(v => Math.trunc(f32(v))), low = Math.min(a, b);
  return Math.max(0, low + r.bits() % (Math.abs(b - a) + 1));
};
const constantly = (c: MinMaxCurve) => c.mode === 'Constant' || c.mode === 'Curve';
const constantMode = (c: MinMaxCurve) => c.mode === 'Constant' || c.mode === 'TwoConstants';

/** Unity keeps the numbers of a sheet's frames just short of the end (measured, docs/BENCH.md). */
const SHORT = 0.9999, short = {} as MinMaxCurve;
const shortOf = (c: MinMaxCurve): MinMaxCurve => (c.constantMin <= SHORT && c.constantMax <= SHORT && c.curveMultiplier <= SHORT ? c
  : Object.assign(short, c, { constantMin: Math.min(c.constantMin, SHORT), constantMax: Math.min(c.constantMax, SHORT), curveMultiplier: Math.min(c.curveMultiplier, SHORT) }));

/**
 * Deterministic CPU simulation of one particle system. Works in Unity's
 * coordinate system; the renderer converts handedness.
 */
/** The random numbers a particle starts with, 0..1. */
interface Drawn { seed: number; life: number; size: number[]; /** About x, y and z. */ rot: number[]; color: number; place: Sample }

export class ParticleSim {
  count = 0;
  time = 0;
  protected data = new Float32Array(0);
  protected seeds = new Uint32Array(0);
  private capacity = 0;
  /** How many particles may be alive, and whose turn it is to be replaced in a ring buffer. */
  private limitCount = 0;
  /** How many may be born at once: a looping ring buffer takes as many again as are replaced (measured). */
  private birthLimit = 0;
  /** Those left out while prewarming, as they do not live to see its end. Measured: they take up room all the same. */
  private lost = 0;
  /** Places that the dead have left in this step. */
  private held = 0;
  /** How many of what write() gave are to be drawn: the first ones. */
  drawn = 0;
  private ring = 0;
  /** Births so far. */
  private vertex = 0;
  /** Moves the emitter on its own, as something in the game would; for the preview. */
  path: ((time: number) => Vec3) | null = null;
  /** When things are born: one number for Rate over Time in every step, and those of the bursts that are due (measured). */
  protected rng = new Xorshift(0);
  /** What newborns start with, and where. */
  private lanes = new Lanes(0);
  private shapeLanes = new Lanes(0);
  /** For collisions: how many there were in this step so far, and what the latest four got: bounce, lifetime loss and dampen. */
  private hitLanes = new Lanes(0);
  /** Seed of the first of the four that are born together. */
  private lead = 0;
  private spawned = 0;
  /** Measured: four neighbours share the Speed Modifier of the first; as they were before the dead made room, and at first those born together. */
  private leads = new Map<number, number>();
  private hits = { step: -1, count: 0, drawn: [] as number[][] };
  seed = 0;
  private emitTime = 0;
  /** Where emitTime will be at the end of the step under way. */
  private clock = 0;
  private accumulator = 0;
  private cycle = 0;
  /** Rounds the arc and the edge of the shape have made; they go on through every cycle and through the start delay. */
  private arc = 0;
  private edge = 0;
  private arcSpeed = 0;
  private edgeSpeed = 0;
  /** Prewarming in Local space follows the exact path instead of adding up steps. */
  private exact = false;
  /** Prewarming runs for whole cycles. */
  private whole = false;
  /** Age of each particle, in percent, by the end of that; -1 if it does not live that long. */
  private ages: number[] = [];
  private warming = false;
  /** In the first step of prewarming. What rounding puts a hair before it is over. */
  private opening = false;
  /** While prewarming that way: how long it still goes on after this step. */
  private ahead = 0;
  /** Time prewarming left over for the next step. */
  private rest = 0;
  /** Where the emitter was a step ago, how fast it went since, and where it is at the end of the step under way. */
  private was: Vec3 | null = null;
  private pace: Vec3 = NONE;
  private emitter: Vec3 = NONE;
  /** Where in the noise this system is, and how far that has scrolled. */
  private noiseAt: Vec3 = NONE;
  private scroll = 0;
  /** Trails by the seed of their particle, and the running clock they go by. */
  private trails = new Map<number, Trail>();
  private now = 0;
  /** Sub-emitters that this system feeds, and those that feed it: then it emits nothing by itself. */
  private feeding: Link[] = [];
  private fedBy: Link[] = [];
  /** Particles that died or collided in this step. */
  private events: { type: 'Collision' | 'Death'; source: Source }[] = [];
  private origin: Origin | null = null;
  private col: Color = { r: 0, g: 0, b: 0, a: 0 };
  private tint: Color = { r: 0, g: 0, b: 0, a: 0 };
  private order: number[] = [];
  protected sortKey = new Float32Array(0);

  protected space!: Space;
  /** Gravity in simulation space. */
  private down!: Vec3;

  /** `place` says where the node is in the world; whoever changes a transform passes on the new one. */
  constructor(public cfg: ParticleSystemConfig, seed: number, private base: Placement = placeAlone(cfg)) { this.reset(seed); }
  /** Runs linked systems, listed as for link(), from the start. */
  static seek(sims: readonly ParticleSim[], time: number, seeds?: readonly number[]) {
    // Last to first: a system that prewarms feeds those below it at once.
    for (let i = sims.length - 1; i >= 0; i--) sims[i].reset(seeds?.[i]);
    for (let n = Math.round(time / FIXED_STEP); n > 0; n--) for (const s of sims) s.step();
  }
  /** Lets the systems of an effect feed their sub-emitters. The simulations go with the nodes one by one, and are stepped in that order. True when anything changed. */
  static link(nodes: readonly ParticleSystemConfig[], sims: readonly ParticleSim[]): boolean {
    const before = sims.map(s => s.feeding);
    for (const s of sims) { s.feeding = []; s.fedBy = []; }
    nodes.forEach((n, i) => {
      if (!n.particles || !n.subEmitters.enabled) return;
      for (const cfg of n.subEmitters.items) {
        const k = subTarget(nodes, i, cfg.target);
        if (k < 0) continue;
        const link = before[i].find(l => l.cfg === cfg && l.to === sims[k]) ?? { from: sims[i], to: sims[k], cfg, feeds: new Map<number, Feed>() };
        sims[i].feeding.push(link); sims[k].fedBy.push(link);
      }
    });
    nodes.forEach((n, i) => { const k = n.particles && n.shape.enabled ? sourceIndex(nodes, n.shape) : -1; sims[i].host = k < 0 ? null : sims[k]; });
    return sims.some((s, i) => s.feeding.length !== before[i].length || s.feeding.some((l, k) => l !== before[i][k]));
  }
  set place(p: Placement) { this.base = p; }
  get place(): Placement { return this.placeAt(this.time); }
  placeAt(time: number): Placement {
    if (!this.path) return this.base;
    const p = this.base.position, m = this.path(time);
    return { ...this.base, position: { x: p.x + m.x, y: p.y + m.y, z: p.z + m.z } };
  }

  /** A velocity or force that a module gives in local or world space, in simulation space. Measured: world space is scaled too. */
  private toSim(space: SimSpace, v: Vec3): Vec3 {
    const { matrix, inverse, size } = this.space, world = this.cfg.main.simulationSpace === 'World';
    if (space === 'Local') return world ? apply(matrix, v) : v;
    const w = { x: v.x * size.x, y: v.y * size.y, z: v.z * size.z };
    return world ? w : apply(inverse, w);
  }

  /** The node whose renderer it emits from. */
  private host: ParticleSim | null = null;
  /** That renderer now. It takes the place of the system's own transform in everything but the size of the particles. */
  protected outlet: Outlet | null = null;
  /** What it emits from, unless that is just a formula. */
  surface: Surface | undefined;
  /** Where the system is in the world, or the renderer that it emits from. */
  home!: Placement;
  /** From simulation space to the world. */
  get toWorld(): Space { this.locate(); return this.space; }

  protected locate() {
    const s = this.cfg.shape;
    this.outlet = !s.enabled || !(s.shapeType in FROM_RENDERER) ? null : this.host ? outletOf(this.cfg, this.host, this.time) : noOutlet(this.place);
    this.surface = this.outlet ?? ownSurface(s);
    this.home = this.outlet?.frame ?? this.place;
    this.space = spaceOf(this.cfg, this.home, !this.outlet ? 'self' : this.outlet.stretched ? 'stretched' : 'renderer');
    const g = { x: 0, y: GRAVITY, z: 0 };
    this.down = this.cfg.main.simulationSpace === 'World' ? g : apply(this.space.inverse, g);
  }

  reset(seed = this.seed) {
    this.seed = seed;
    this.rng = new Xorshift(seed);
    this.lanes = new Lanes(seed); this.shapeLanes = new Lanes(seed); this.hitLanes = new Lanes(seed); this.hits.step = -1;
    this.told = this.fate?.() ?? null;
    this.count = 0;
    this.noted = false;
    this.time = 0;
    this.accumulator = 0;
    this.cycle = 0;
    this.arc = this.edge = 0;
    this.exact = false;
    this.rest = this.ring = this.vertex = 0;
    this.spawned = 0;
    this.trails.clear(); this.now = 0; this.events.length = 0;
    for (const l of this.fedBy) l.feeds.clear();
    this.was = null; this.pace = NONE; this.scroll = 0;
    const own = new Xorshift(seed);
    this.noiseAt = { x: own.next() * 100, y: own.next() * 100, z: own.next() * 100 };
    if (!this.cfg.particles) return;
    this.locate();
    this.emitter = this.home.position;
    const m = this.cfg.main;
    if (m.loop && m.prewarm && !this.fedBy.length) {
      // Runs for the longest lifetime and ends where a cycle does.
      const life = maxOf(m.startLifetime), most = MOST * longStep(life, m.duration), span = life > most + m.duration ? life - Math.floor((life - most) / m.duration) * m.duration : life;
      this.cycle = 1;
      const over = f32(f32(span) % f32(m.duration));
      this.whole = !over;
      this.emitTime = over ? f32(f32(m.duration) - over) : 0;
      if (!this.feeding.length && predictable(this.cfg) && m.ringBufferMode === 'Disabled') {
        // Counts down what remains; what is less than a step waits until after the first frame.
        const left = [f32(span)];
        const sizes: number[] = [], long = longStep(left[0], m.duration);
        for (let rest = left[0]; rest > FINE || rest >= PREWARM_STEP; left.push(rest)) { sizes.push(rest > FINE ? long : PREWARM_STEP); rest = f32(rest - sizes[sizes.length - 1]); }
        const steps = sizes.length, after = sizes.map((_, i) => { let sum = 0; for (let k = i + 1; k < steps; k++) sum = f32(sum + sizes[k]); return sum; });
        this.exact = true; this.opening = true;
        this.ensureCapacity();
        for (let i = 0; i < steps; i++) {
          this.ahead = after[i];
          this.substep(sizes[i]);
          this.opening = false;
        }
        this.exact = false;
        this.shapeLanes.level();
        this.lost = 0;
        // Measured: next to nothing is dropped, and ages come from the time since birth, not from adding up steps.
        this.rest = left[steps] < LEAST ? 0 : left[steps];
        this.ages.forEach((age, i) => { this.data[i * FIELDS + AGE] = age < 0 ? 100 : age; this.data[i * FIELDS + DEAD] = age < 0 ? 1 : 0; });
        this.ages.length = 0;
      } else { this.warming = true; this.advance(span); this.warming = false; }
    } else {
      this.emitTime = f32(-Math.max(0, evalMinMax(m.startDelay, 0, new Xorshift(seed).next())));
    }
  }

  seek(time: number) {
    this.reset();
    const steps = Math.round(time / FIXED_STEP);
    for (let i = 0; i < steps; i++) this.step();
  }

  step() {
    this.time += FIXED_STEP;
    if (!this.cfg.particles) return;
    this.locate();
    const dt = f32(f32(FIXED_STEP) * f32(this.cfg.main.simulationSpeed)), to = this.home.position, from = this.was ?? to;
    this.pace = dt > 0 ? { x: (to.x - from.x) / dt, y: (to.y - from.y) / dt, z: (to.z - from.z) / dt } : NONE;
    this.emitter = from;
    this.events.length = 0;
    this.advance(dt);
    // Measured: what prewarming left over comes after the first step.
    if (this.rest && dt > 0) { this.advance(this.rest); this.rest = 0; }
    this.noted ||= this.count > 0;
    this.emitter = this.was = to;
    // Measured: what happens during the step comes before Birth.
    for (const birth of [false, true]) for (const l of this.fedBy) if (birth === (l.cfg.type === 'Birth')) this.feed(l, FIXED_STEP * l.from.cfg.main.simulationSpeed);
  }

  /** True once emission is over and every particle has died. */
  get finished(): boolean {
    if (this.fedBy.length) return this.count === 0 && !this.trails.size && this.fedBy.every(l => l.from.finished);
    return !this.cfg.particles || !this.cfg.main.loop && this.emitTime >= this.cfg.main.duration && this.count === 0 && !this.trails.size;
  }

  private ensureCapacity() {
    const { maxParticles, ringBufferMode: ring } = this.cfg.main;
    // A looping ring buffer lets the replaced ones live on for a while; both need one place to put a new one in.
    const twice = ring === 'LoopUntilReplaced' ? maxParticles * 2 : maxParticles, cap = ring === 'Disabled' ? maxParticles : twice + 1;
    this.limitCount = maxParticles; // Measured: a ring buffer that waits lets everyone in, however few places there are.
    this.birthLimit = ring === 'PauseUntilReplaced' && maxParticles ? 1e5 : twice;
    if (cap === this.capacity) return;
    this.count = Math.min(this.count, cap);
    const d = new Float32Array(cap * FIELDS), s = new Uint32Array(cap);
    d.set(this.data.subarray(0, this.count * FIELDS));
    s.set(this.seeds.subarray(0, this.count));
    this.data = d; this.seeds = s; this.capacity = cap;
    this.sortKey = new Float32Array(cap);
  }

  private advance(dt: number) {
    this.ensureCapacity();
    if (dt <= 0) return;
    const n = Math.ceil(f32(f32(dt) / f32(MAX_STEP)));
    let left = f32(dt);
    dt = f32(left / n);
    if (this.warming) for (const long = longStep(left, this.cfg.main.duration); left > FINE; left = f32(left - long)) this.substep(long);
    // Measured: what the steps fall short of the whole time makes one more.
    if (this.warming) for (; left >= LEAST; left = f32(left - dt)) this.substep(Math.min(dt, left));
    else for (let i = 0; i < n; i++) this.substep(dt);
  }

  /** Measured: Unity keeps account of the noise only once it has drawn particles that ask for it. */
  private noted = false;
  /** Small steps so far, which VaryingRandom goes by. */
  private ticks = 0;
  /** Length of the last small step. */
  private lag = 0;
  /** Custom data as Unity has it: from where the particle was one small step ago (measured, docs/BENCH.md). */
  protected custom(which: 0 | 1, i: number, t: number, out: Float32Array, at: number) {
    const seed = this.seeds[i], c = this.cfg.customData, s = which ? c.custom2 : c.custom1;
    out[at] = out[at + 1] = out[at + 2] = out[at + 3] = 0;
    if (!c.enabled || s.customMode === 'Disabled') return;
    if (s.customMode === 'Color') {
      const q = evalMinMaxGradient(s.color, t, particleRandom(seed, Salt.CustomColor + which), this.customColor);
      out[at] = q.r; out[at + 1] = q.g; out[at + 2] = q.b; out[at + 3] = q.a;
    } else for (let k = 0; k < s.components; k++) out[at + k] = evalMinMax([s.x, s.y, s.z, s.w][k], t, particleRandom(seed, Salt.Custom + which * 4 + k));
  }
  private customColor: Color = { r: 1, g: 1, b: 1, a: 1 };

  private substep(dt: number) {
    this.lag = dt;
    this.ticks++;
    this.clock = this.emitTime + dt;
    this.emitter = { x: this.emitter.x + this.pace.x * dt, y: this.emitter.y + this.pace.y * dt, z: this.emitter.z + this.pace.z * dt };
    // Measured: it waits for particles.
    if (this.cfg.noise.enabled && this.count) this.scroll += evalMinMax(this.cfg.noise.scrollSpeed, this.cycleTime(this.clock), 1) * dt;
    this.now += dt;
    const d = this.data;
    for (let i = 0; i < this.count; i++) d[i * FIELDS + AGE] += share(dt, d[i * FIELDS + PART]);
    const ring = this.cfg.main.ringBufferMode !== 'Disabled', { min, max } = this.cfg.main.ringBufferLoop;
    if (this.cfg.main.ringBufferMode === 'LoopUntilReplaced') for (let i = 0; i < this.count; i++) {
      const o = i * FIELDS + AGE, span = (max - min) * 100, over = d[o] - max * 100;
      if (over >= 0 && !d[i * FIELDS + OUT]) d[o] = span > 0 ? min * 100 + over % span : max * 100;
    }
    this.held = 0;
    this.leads.clear();
    if (this.cfg.velocityOverLifetime.enabled && this.cfg.velocityOverLifetime.speedModifier.mode.startsWith('Two')) for (let i = 0; i < this.count; i++) this.leads.set(this.seeds[i], this.seeds[i & ~3]);
    // Unity works on four particles at a time, each four from the back; without sorting this order is the draw order.
    // Measured: who takes the place of a dead one is only looked at once the four are through.
    for (let block = 0; block < this.count && !this.exact; block += 4) for (let again = true; again;) {
      again = false;
      for (let i = Math.min(block + 3, this.count - 1); i >= block; i--) {
        if (i >= this.count || !(d[i * FIELDS + AGE] > 100) || (ring && !d[i * FIELDS + OUT])) continue;
        if (d[i * FIELDS + DEAD]) {
          if (this.lingers(i)) continue;
          // Measured: its place is not free before the next step.
          this.held++;
        } else {
          if (this.lingers(i)) { this.lay(i, dt); continue; }
          this.trails.delete(this.seeds[i]);
          if (this.wants('Death')) { this.integrate(i, dt); this.events.push({ type: 'Death', source: this.source(i) }); }
        }
        this.kill(i); again = true;
      }
    }
    for (let i = 0; i < this.count; i++) this.integrate(i, dt);
    const s = this.cfg.shape, at = this.cycleTime(this.clock) || (this.clock > 0 ? 1 : 0);
    this.arcSpeed = evalMinMax(s.arcSpeed, at, 1); this.edgeSpeed = evalMinMax(s.radiusSpeed, at, 1);
    this.arc = f32(this.arc + f32(this.arcSpeed * dt)); this.edge = f32(this.edge + f32(this.edgeSpeed * dt));
    this.emit(dt);
    if (this.cfg.trails.enabled) this.lengthen();
    else if (this.trails.size) this.trails.clear();
    // Only a prewarming system goes ahead of the ones it feeds.
    if (this.warming) for (const l of this.feeding) { l.to.locate(); l.to.emitter = l.to.home.position; l.to.advance(dt); l.to.feed(l, dt); }
    if (this.warming) this.events.length = 0;
  }

  /** What a trail goes by of particle `i`, `lead` seconds from now. */
  private head(i: number, lead = 0): Head {
    const d = this.data, o = i * FIELDS, c = this.cfg, seed = this.seeds[i], k = d[o + MOD] * lead, t = Math.min(1, d[o + AGE] * PERCENT + lead / d[o + LIFE]);
    const color = this.shade(i, t, { r: 1, g: 1, b: 1, a: 1 }), s = this.size(i, t);
    color.r *= d[o + CR]; color.g *= d[o + CG]; color.b *= d[o + CB]; color.a *= d[o + CA];
    // Measured: with a size per axis the trail is as wide as the square root of x times y.
    const size = c.main.startSize3D || c.sizeOverLifetime.separateAxes || c.sizeBySpeed.separateAxes ? Math.sqrt(Math.max(0, s.x * s.y)) : s.x;
    const p = this.trailSpace({ x: d[o + PX] + (d[o + VX] + d[o + AX]) * k, y: d[o + PY] + (d[o + VY] + d[o + AY]) * k, z: d[o + PZ] + (d[o + VZ] + d[o + AZ]) * k });
    return { ...p, t, life: d[o + LIFE], size, color, seed };
  }
  /** World Space keeps the trail of a Local system where it was drawn. */
  private trailSpace(p: Vec3): Vec3 {
    const c = this.cfg;
    if (!c.trails.worldSpace || c.trails.mode === 'Ribbon' || c.main.simulationSpace === 'World') return p;
    const e = this.emitter, w = apply(this.space.matrix, p);
    return { x: w.x + e.x, y: w.y + e.y, z: w.z + e.z };
  }
  private lengthen() {
    const c = this.cfg.trails;
    if (c.mode === 'Ribbon') { this.trails.clear(); return; }
    for (let i = 0; i < this.count; i++) {
      const trail = this.trails.get(this.seeds[i]);
      if (!trail) continue;
      const h = this.head(i);
      extend(trail, h, this.now, c.minVertexDistance);
      if (!shorten(trail, this.now, trailLifetime(this.cfg, h))) this.trails.delete(this.seeds[i]);
    }
  }
  /** Whether particle `i`, whose time is up, stays for the sake of its trail. */
  private lingers(i: number): boolean {
    const { trails: m, main } = this.cfg;
    return m.enabled && !m.dieWithParticles && main.ringBufferMode === 'Disabled' && this.trails.has(this.seeds[i]);
  }
  private lay(i: number, dt: number) {
    const d = this.data, o = i * FIELDS;
    if (this.wants('Death')) {
      const was = d.slice(o, o + FIELDS);
      this.integrate(i, dt); this.events.push({ type: 'Death', source: this.source(i) });
      d.set(was, o);
    }
    this.trails.get(this.seeds[i])!.over = true;
    d[o + DEAD] = 1; d[o + AGE] = 100;
    for (const k of [VX, VY, VZ, AX, AY, AZ]) d[o + k] = 0;
  }

  /** All trails as lines in world space. */
  lines(out: Lines, lead = 0) {
    out.data.length = out.ends.length = out.along.length = 0;
    const c = this.cfg, m = c.trails;
    if (!m.enabled || !this.count && !this.trails.size) return;
    this.locate();
    const { matrix, position: o, size } = this.space, scale = Math.cbrt(Math.abs(size.x * size.y * size.z)), lt = lead * c.main.simulationSpeed;
    const local = c.main.simulationSpace === 'Local' && !(m.worldSpace && m.mode === 'Particles');
    const world = (pts: number[]) => {
      if (local) for (let i = 0; i < pts.length; i += 3) { const p = apply(matrix, { x: pts[i], y: pts[i + 1], z: pts[i + 2] }); pts[i] = p.x + o.x; pts[i + 1] = p.y + o.y; pts[i + 2] = p.z + o.z; }
      return pts;
    };
    if (m.mode === 'Ribbon') {
      // From the oldest to the youngest particle; with several ribbons they take turns.
      const d = this.data, born = (i: number) => d[i * FIELDS + ORDER], age = (i: number) => d[i * FIELDS + AGE] * d[i * FIELDS + LIFE];
      const all = Array.from({ length: this.count }, (_, i) => i).filter(i => particleRandom(this.seeds[i], Salt.TrailRatio) < m.ratio).sort((a, b) => Math.abs(age(b) - age(a)) > 1e-3 ? age(b) - age(a) : born(a) - born(b));
      for (let k = 0; k < m.ribbonCount; k++) {
        const heads = all.filter(i => born(i) % m.ribbonCount === k).map(i => ({ ...this.head(i, lt), row: i })), pts = heads.flatMap(h => [h.x, h.y, h.z]);
        if (!heads.length) continue;
        if (m.attachRibbonsToTransform) { const e = c.main.simulationSpace === 'World' ? this.home.position : NONE; pts.push(e.x, e.y, e.z); }
        addLine(out, c, world(pts), i => heads[Math.min(i, heads.length - 1)], scale);
      }
      return;
    }
    const draw = (trail: Trail, h: Head) => addLine(out, c, world(trailPoints(trail, h, this.now + lt, trailLifetime(c, h))), () => h, scale, travelledBy(trail, h));
    for (let i = 0; i < this.count; i++) { const trail = this.trails.get(this.seeds[i]); if (trail) draw(trail, { ...this.head(i, lt), row: i }); }
  }

  /** The records of all particles, in the order drawn last or as they are kept. */
  records(out: Float32Array, drawn: boolean, lead = 0) {
    this.locate();
    for (let n = 0; n < this.count; n++) this.record(drawn ? this.order[n] : n, out, n * RECORD, lead);
  }
  /**
   * What a vertex stream may ask for of particle `i`, four by four: rotation speed and its place in the list; VaryingRandom; sum of the noise
   * and sheet frame; noise and blend; size and rotation; rotation about x and y, age, 1 / lifetime; velocity; StableRandom; Custom1; Custom2; axis of rotation.
   */
  /** Whether particles have an axis of their own to turn around; to shaders it is (0, 0, 1) otherwise. */
  protected get axes(): boolean { return this.cfg.renderer.renderMode === 'Mesh'; }

  protected record(i: number, out: Float32Array, at: number, lead = 0) {
    const d = this.data, o = i * FIELDS, c = this.cfg, seed = this.seeds[i], life = d[o + LIFE], lt = lead * c.main.simulationSpeed, t = Math.min(1, d[o + AGE] * PERCENT + lt / life), past = d[o + DEAD] ? 1 : Math.min(1, Math.max(0, t - this.lag / life));
    const over = c.rotationOverLifetime, by = c.rotationBySpeed, u = particleRandom(seed, Salt.Rotation), w = particleRandom(seed, Salt.RotationSpeed), x = by.enabled ? within(by.range, this.speed(o)) : 0;
    const spin = (k: 'x' | 'y' | 'z') => d[o + SPIN] * ((over.enabled && (k === 'z' || over.separateAxes) ? evalMinMax(over[k], past, u) : 0) + (by.enabled && (k === 'z' || by.separateAxes) ? evalMinMax(by[k], x, w) : 0));
    const f = this.frame(seed, t, Math.min(d[o + AGE] * PERCENT * life + lt, life), o), s = this.size(i, t), mod = d[o + MOD], now = (seed + Math.imul(this.ticks, 0x9e3779b9)) >>> 0;
    let v: Vec3 = { x: (d[o + VX] + d[o + AX]) * mod, y: (d[o + VY] + d[o + AY]) * mod, z: (d[o + VZ] + d[o + AZ]) * mod };
    const own = this.axes;
    // Measured: trails, the only ones to read this, get it turned along with the system even in World space.
    v = apply(this.space.matrix, v);
    out[at] = spin('x'); out[at + 1] = spin('y'); out[at + 2] = spin('z'); out[at + 3] = i;
    for (let k = 0; k < 4; k++) { out[at + 4 + k] = particleRandom(now, Salt.Varying + k); out[at + 28 + k] = particleRandom(seed, Salt.Stable + k); }
    for (let k = 0; k < 3; k++) { out[at + 8 + k] = d[o + SHIFT + k]; out[at + 12 + k] = d[o + PUSH + k]; }
    out[at + 11] = d[o + DEAD] ? 0 : f[0] + f[2]; out[at + 15] = d[o + DEAD] ? 0 : f[2];
    out[at + 16] = Math.max(0, s.x); out[at + 17] = Math.max(0, s.y); out[at + 18] = Math.max(0, s.z); out[at + 19] = d[o + ROT];
    out[at + 20] = d[o + ROTX]; out[at + 21] = d[o + ROTY]; out[at + 22] = t; out[at + 23] = 1 / life;
    out[at + 24] = v.x; out[at + 25] = v.y; out[at + 26] = v.z; out[at + 27] = 0;
    out[at + 40] = own ? d[o + KX] : 0; out[at + 41] = own ? d[o + KY] : 0; out[at + 42] = own ? d[o + KZ] : 1; out[at + 43] = 0;
    this.custom(0, i, past, out, at + 32); this.custom(1, i, past, out, at + 36);
  }

  /** What its shader gets as StableRandom, one of four. */
  protected stable(i: number, k: number): number { return particleRandom(this.seeds[i], Salt.Stable + k); }
  /** Whether every axis has an angle of its own; a mesh without turns around one axis. */
  static angled({ main, shape, rotationOverLifetime: over, rotationBySpeed: by }: ParticleSystemConfig): boolean {
    return shape.enabled && shape.alignToDirection || main.startRotation3D || over.enabled && over.separateAxes || by.enabled && by.separateAxes;
  }
  /** Which of the meshes it is. */
  protected meshOf(i: number): number {
    const r = this.cfg.renderer;
    return r.renderMode === 'Mesh' && r.moreMeshes.length ? meshIndex(this.seeds[i], r.moreMeshes.length + 1, r.meshDistribution === 'NonUniformRandom' ? r.meshWeightings : null) : 0;
  }
  /** 1 if it is mirrored along x + 2 along y + 4 along z. */
  protected mirrored(i: number, flip: Vec3): number {
    const seed = this.seeds[i];
    return (particleRandom(seed, Salt.FlipU) < flip.x ? 1 : 0) + (particleRandom(seed, Salt.FlipV) < flip.y ? 2 : 0) + (particleRandom(seed, Salt.FlipW) < flip.z ? 4 : 0);
  }

  /** Removes particle `i` for what it did with the trigger's colliders on its way from `was`. As after a collision, it is gone in the next step, unless it was only just born. */
  private pass(i: number, was: Vec3, before: number) {
    const c = this.cfg.trigger, d = this.data, o = i * FIELDS, e = this.emitter, local = this.cfg.main.simulationSpace === 'Local';
    if (d[o + AGE] >= 100) return;
    const world = (p: Vec3) => { if (!local) return p; const w = apply(this.space.matrix, p); return { x: w.x + e.x, y: w.y + e.y, z: w.z + e.z }; };
    const a = world(was), b = world({ x: d[o + PX], y: d[o + PY], z: d[o + PZ] }), radius = this.width(i, before) / 2 * c.radiusScale;
    const inside = d[o + WITHIN] > 0, now = c.colliders.some(k => touches(k, a, b, radius));
    d[o + WITHIN] = now ? 1 : 0;
    if ((now ? c.inside : c.outside) === 'Kill' || (now && !inside && c.enter === 'Kill') || (!now && inside && c.exit === 'Kill')) d[o + AGE] = 100;
  }

  /** Measured: those that hit something in a step draw three numbers each, four at a time. */
  private hit(born: boolean): number[] {
    const h = this.hits, step = this.ticks * 2 + (born ? 1 : 0);
    if (h.step !== step) { h.step = step; h.count = 0; }
    const lane = h.count++ & 3;
    if (!lane) h.drawn = [0, 1, 2].map(() => this.hitLanes.next());
    return h.drawn.map(four => four[lane]);
  }

  /** Bounces particle `i` off the planes, after it moved for `dt`. */
  private collide(i: number, a: Vec3, before: number) {
    const c = this.cfg.collision, d = this.data, o = i * FIELDS, local = this.cfg.main.simulationSpace === 'Local', { inverse } = this.space, e = this.emitter, mod = d[o + MOD];
    if (d[o + AGE] >= 100) return;
    // Measured: the size is that from before this step, and curves are read at their start.
    const radius = this.width(i, before) / 2 * c.radiusScale;
    for (const plane of c.planes) {
      let n = rotate(quatEuler(plane.rotation), { x: 0, y: 1, z: 0 }), q = plane.position;
      if (local) {
        // Measured: Unity carries over the normal like a direction, and of the plane the point nearest to the origin of the world.
        const k = n.x * q.x + n.y * q.y + n.z * q.z;
        q = apply(inverse, { x: n.x * k - e.x, y: n.y * k - e.y, z: n.z * k - e.z }); n = normalize(apply(inverse, n));
      }
      let p: Vec3 = { x: d[o + PX], y: d[o + PY], z: d[o + PZ] }, v: Vec3 = { x: d[o + VX] + a.x, y: d[o + VY] + a.y, z: d[o + VZ] + a.z };
      const deep = (p.x - q.x) * n.x + (p.y - q.y) * n.y + (p.z - q.z) * n.z - radius, into = v.x * n.x + v.y * n.y + v.z * n.z;
      if (deep >= 0 || into >= 0 || mod <= 0) continue;
      const speed = Math.hypot(v.x, v.y, v.z), [bounce, loss, dampen] = this.hit(before < 0);
      // Back to where they touched, then on from there with the new velocity.
      const back = deep / into, k = -into * (1 + evalMinMax(c.bounce, 0, bounce)), keep = 1 - Math.min(1, Math.max(0, evalMinMax(c.dampen, 0, dampen)));
      const w = { x: (v.x + n.x * k) * keep, y: (v.y + n.y * k) * keep, z: (v.z + n.z * k) * keep };
      p = { x: p.x + (w.x - v.x) * back, y: p.y + (w.y - v.y) * back, z: p.z + (w.z - v.z) * back };
      v = w;
      d[o + PX] = p.x; d[o + PY] = p.y; d[o + PZ] = p.z;
      d[o + VX] = v.x - a.x; d[o + VY] = v.y - a.y; d[o + VZ] = v.z - a.z;
      if (this.wants('Collision')) this.events.push({ type: 'Collision', source: this.source(i) });
      d[o + AGE] = speed < c.minKillSpeed || speed > c.maxKillSpeed ? 100 : Math.min(100, d[o + AGE] + evalMinMax(c.lifetimeLoss, 0, loss) * 100);
    }
  }


  private integrate(i: number, dt: number, born = false) {
    const d = this.data, o = i * FIELDS, c = this.cfg, seed = this.seeds[i], life = d[o + LIFE];
    if (d[o + DEAD]) {
      d[o + AGE] = 100;
      // Measured: all it does is turn.
      const r = c.rotationOverLifetime, k = d[o + SPIN] * dt, u = particleRandom(seed, Salt.Rotation);
      if (r.enabled) { d[o + ROT] += k * evalMinMax(r.z, 1, u); if (r.separateAxes) { d[o + ROTX] += k * evalMinMax(r.x, 1, u); d[o + ROTY] += k * evalMinMax(r.y, 1, u); } }
      return;
    }
    const t = d[o + AGE] * PERCENT, rand = (salt: Salt) => particleRandom(seed, salt);
    const was: Vec3 = { x: d[o + PX], y: d[o + PY], z: d[o + PZ] };
    const half = this.exact ? dt / 2 : 0, vx = d[o + VX], vy = d[o + VY], vz = d[o + VZ];
    // Modules read their curves at the age the particle had when the step began.
    const at = Math.min(1, Math.max(0, t - (dt - half) / life));
    const outside = c.externalForces, drag = (outside.enabled && outside.fields.some(f => f.multiplyDragByParticleSize)) || (c.limitVelocityOverLifetime.enabled && c.limitVelocityOverLifetime.multiplyDragByParticleSize);
    // Drag goes by the size the particle had until now.
    const width = drag ? this.width(i, born ? -1 : at) : 0;
    const g = evalMinMax(c.main.gravityModifier, this.cycleTime(this.clock), rand(Salt.Gravity));
    if (g !== 0) { const a = this.down; d[o + VX] += a.x * g * dt; d[o + VY] += a.y * g * dt; d[o + VZ] += a.z * g * dt; }
    if (outside.enabled) {
      const local = c.main.simulationSpace === 'Local', e = this.emitter, p = { x: d[o + PX], y: d[o + PY], z: d[o + PZ] }, w = local ? apply(this.space.matrix, p) : p;
      let v: Vec3 = { x: d[o + VX], y: d[o + VY], z: d[o + VZ] };
      if (local) { w.x += e.x; w.y += e.y; w.z += e.z; }
      outside.fields.forEach((f, k) => { v = push(f, w, v, width, outside.multiplier, dt, local ? this.space.inverse : null, i => particleRandom(seed, Salt.Field + k * 8 + i)); });
      d[o + VX] = v.x; d[o + VY] = v.y; d[o + VZ] = v.z;
    }
    const force = c.forceOverLifetime;
    if (force.enabled) {
      const r = force.randomized, f = this.toSim(force.space, {
        x: evalMinMax(force.x, at, r ? this.rng.next() : rand(Salt.ForceX)), y: evalMinMax(force.y, at, r ? this.rng.next() : rand(Salt.ForceY)), z: evalMinMax(force.z, at, r ? this.rng.next() : rand(Salt.ForceZ)),
      });
      d[o + VX] += f.x * dt; d[o + VY] += f.y * dt; d[o + VZ] += f.z * dt;
    }
    const mod = c.velocityOverLifetime.enabled ? evalMinMax(c.velocityOverLifetime.speedModifier, at, particleRandom(born ? this.lead : this.leads.get(seed) ?? seed, Salt.SpeedModifier)) : 1;
    const a = this.animated(i, at, dt * mod, born);
    let turn = NONE;
    if (c.noise.enabled) turn = this.noise(i, at, a, dt);
    if (c.limitVelocityOverLifetime.enabled) this.limit(o, at, dt, a, width, rand);
    d[o + AX] = a.x; d[o + AY] = a.y; d[o + AZ] = a.z; d[o + MOD] = mod;
    d[o + PX] += ((d[o + VX] + a.x) * dt - (d[o + VX] - vx) * half) * mod; d[o + PY] += ((d[o + VY] + a.y) * dt - (d[o + VY] - vy) * half) * mod; d[o + PZ] += ((d[o + VZ] + a.z) * dt - (d[o + VZ] - vz) * half) * mod;
    if (c.collision.enabled) this.collide(i, a, born ? -1 : at);
    if (c.trigger.enabled) this.pass(i, was, born ? -1 : at);
    if (c.rotationOverLifetime.enabled) {
      const r = c.rotationOverLifetime, u = rand(Salt.Rotation), k = d[o + SPIN] * dt;
      d[o + ROT] += k * evalMinMax(r.z, at, u);
      if (r.separateAxes) { d[o + ROTX] += k * evalMinMax(r.x, at, u); d[o + ROTY] += k * evalMinMax(r.y, at, u); }
    }
    if (c.rotationBySpeed.enabled) {
      const r = c.rotationBySpeed, u = rand(Salt.RotationSpeed), k = d[o + SPIN] * dt, x = within(r.range, this.speed(o));
      d[o + ROT] += k * evalMinMax(r.z, x, u);
      if (r.separateAxes) { d[o + ROTX] += k * evalMinMax(r.x, x, u); d[o + ROTY] += k * evalMinMax(r.y, x, u); }
    }
    if (turn !== NONE) {
      const k = dt * Math.PI / 180;
      d[o + ROT] += turn.z * k;
      if (c.main.startRotation3D || c.rotationOverLifetime.separateAxes || c.rotationBySpeed.separateAxes) { d[o + ROTX] += turn.x * k; d[o + ROTY] += turn.y * k; }
    }
  }

  private speed(o: number): number {
    const d = this.data;
    return Math.hypot(d[o + VX] + d[o + AX], d[o + VY] + d[o + AY], d[o + VZ] + d[o + AZ]);
  }

  /** What the modules make of the colour. */
  private shade(i: number, t: number, col: Color, bytes = false): Color {
    const c = this.cfg, seed = this.seeds[i];
    if (c.colorOverLifetime.enabled) evalMinMaxGradient(c.colorOverLifetime.color, t, particleRandom(seed, Salt.Color), col, bytes);
    else col.r = col.g = col.b = col.a = 1;
    if (c.colorBySpeed.enabled) {
      const m = evalMinMaxGradient(c.colorBySpeed.color, within(c.colorBySpeed.range, this.speed(i * FIELDS)), particleRandom(seed, Salt.ColorSpeed), this.tint, bytes);
      col.r *= m.r; col.g *= m.g; col.b *= m.b; col.a *= m.a;
    }
    return col;
  }

  private sizeOut: Vec3 = { x: 0, y: 0, z: 0 };
  /** Size at an age, by its current speed. */
  private size(i: number, t: number): Vec3 {
    const d = this.data, o = i * FIELDS, { sizeOverLifetime: grow, sizeBySpeed: fast } = this.cfg, seed = this.seeds[i], out = this.sizeOut;
    out.x = d[o + SIZE] * d[o + GROWX]; out.y = d[o + SIZEY] * d[o + GROWY]; out.z = d[o + SIZEZ] * d[o + GROWX];
    if (grow.enabled) {
      const u = particleRandom(seed, Salt.Size), x = evalMinMax(grow.size, t, u);
      out.x *= x; out.y *= grow.separateAxes ? evalMinMax(grow.y, t, u) : x; out.z *= grow.separateAxes ? evalMinMax(grow.z, t, u) : x;
    }
    if (fast.enabled) {
      const u = particleRandom(seed, Salt.SizeSpeed), at = within(fast.range, this.speed(o)), x = evalMinMax(fast.size, at, u);
      out.x *= x; out.y *= fast.separateAxes ? evalMinMax(fast.y, at, u) : x; out.z *= fast.separateAxes ? evalMinMax(fast.z, at, u) : x;
    }
    return out;
  }
  /** The largest side, which drag goes by; before any module changed it when `t` is negative. */
  private width(i: number, t: number): number {
    const d = this.data, o = i * FIELDS;
    if (t < 0) return Math.max(d[o + SIZE], d[o + SIZEY], d[o + SIZEZ]);
    const s = this.size(i, t);
    return Math.max(s.x, s.y, s.z);
  }

  /** What Velocity over Lifetime and Inherit Velocity add for this step. `dt` includes the speed modifier. */
  private animated(i: number, at: number, dt: number, born: boolean): Vec3 {
    const c = this.cfg, v = c.velocityOverLifetime, h = c.inheritVelocity, world = c.main.simulationSpace === 'World', d = this.data, o = i * FIELDS, seed = this.seeds[i];
    const out = { x: 0, y: 0, z: 0 };
    if (v.enabled) {
      const get = (k: MinMaxCurve, salt: Salt) => evalMinMax(k, at, particleRandom(seed, salt));
      Object.assign(out, this.toSim(v.space, { x: get(v.x, Salt.VelocityX), y: get(v.y, Salt.VelocityY), z: get(v.z, Salt.VelocityZ) }));
      const wx = get(v.orbitalX, Salt.OrbitX), wy = get(v.orbitalY, Salt.OrbitY), wz = get(v.orbitalZ, Salt.OrbitZ), away = get(v.radial, Salt.Radial);
      if (wx || wy || wz || away) {
        // Around a centre in the system's own space, whatever the space of the module.
        const n = born ? this.pace : NONE, e = { x: this.emitter.x - n.x * dt, y: this.emitter.y - n.y * dt, z: this.emitter.z - n.z * dt }, p = world ? apply(this.space.inverse, { x: d[o + PX] - e.x, y: d[o + PY] - e.y, z: d[o + PZ] - e.z }) : { x: d[o + PX], y: d[o + PY], z: d[o + PZ] };
        const r = { x: p.x - get(v.orbitalOffsetX, Salt.CenterX), y: p.y - get(v.orbitalOffsetY, Salt.CenterY), z: p.z - get(v.orbitalOffsetZ, Salt.CenterZ) };
        // A step too short to divide by still has a direction.
        const k = Math.abs(dt) > 1e-6 ? dt : 1e-6, D = 180 / Math.PI * k, far = Math.hypot(r.x, r.y, r.z);
        const q = rotate(quatEuler({ x: wx * D, y: wy * D, z: wz * D }), r), s = far > 1e-9 ? 1 + away * k / far : 1;
        const move = { x: (q.x * s - r.x) / k, y: (q.y * s - r.y) / k, z: (q.z * s - r.z) / k }, m = world ? apply(this.space.matrix, move) : move;
        out.x += m.x; out.y += m.y; out.z += m.z;
      }
    }
    if (h.enabled && world && (h.mode === 'Current' || !constantMode(h.curve))) {
      const k = evalMinMax(h.curve, at, particleRandom(seed, Salt.Inherit)), now = h.mode === 'Current', p = this.pace;
      out.x += k * (now ? p.x : d[o + EX]); out.y += k * (now ? p.y : d[o + EY]); out.z += k * (now ? p.z : d[o + EZ]);
    }
    return out;
  }

  /** Adds noise to the velocity `a` and sets what it does to the size; returns degrees per second. */
  private noise(i: number, at: number, a: Vec3, dt: number): Vec3 {
    const c = this.cfg, z = c.noise, d = this.data, o = i * FIELDS, seed = this.seeds[i], w = this.noiseAt, n = { x: 0, y: 0, z: 0 };
    let f = z.frequency, k = 1, sum = 0;
    for (let q = 0; q < z.octaveCount; q++) {
      curl(z.quality, (d[o + PX] + w.x) * f, (d[o + PY] + w.y) * f, (d[o + PZ] + w.z) * f, this.scroll * f, n, k * f, f);
      sum += k; k *= z.octaveMultiplier; f *= z.octaveScale;
    }
    const by = 1 / sum / (z.damping ? z.frequency : 1), u = particleRandom(seed, Salt.Noise);
    const one = (v: number, map: MinMaxCurve, strength: MinMaxCurve) => {
      v *= by;
      if (z.remapEnabled) v = 2 * evalMinMax(map, Math.min(1, Math.max(0, (v / 2 + 1) / 2)), u);
      return v * evalMinMax(strength, at, u);
    };
    const s = z.separateAxes;
    n.x = one(n.x, z.remap, z.strength); n.y = one(n.y, s ? z.remapY : z.remap, s ? z.strengthY : z.strength); n.z = one(n.z, s ? z.remapZ : z.remap, s ? z.strengthZ : z.strength);
    if (this.noted) {
      d[o + PUSH] = n.x; d[o + PUSH + 1] = n.y; d[o + PUSH + 2] = n.z;
      d[o + SHIFT] += n.x * dt; d[o + SHIFT + 1] += n.y * dt; d[o + SHIFT + 2] += n.z * dt;
    }
    const move = evalMinMax(z.positionAmount, at, particleRandom(seed, Salt.NoisePosition));
    a.x += n.x * move; a.y += n.y * move; a.z += n.z * move;
    const grow = evalMinMax(z.sizeAmount, at, particleRandom(seed, Salt.NoiseSize)) / 2, spin = evalMinMax(z.rotationAmount, at, particleRandom(seed, Salt.NoiseRotation)) / 2;
    d[o + GROWX] = Math.max(0, 1 + grow * n.x);
    d[o + GROWY] = c.main.startSize3D || c.sizeOverLifetime.separateAxes || c.sizeBySpeed.separateAxes ? Math.max(0, 1 + grow * n.y) : d[o + GROWX];
    return { x: n.x * spin, y: n.y * spin, z: n.z * spin };
  }

  /** Slows down the velocity including `a`, which itself stays what it is. */
  private limit(o: number, at: number, dt: number, a: Vec3, width: number, rand: (salt: Salt) => number) {
    const l = this.cfg.limitVelocityOverLifetime, d = this.data, { matrix, inverse } = this.space, world = this.cfg.main.simulationSpace === 'World';
    let v: Vec3 = { x: d[o + VX] + a.x, y: d[o + VY] + a.y, z: d[o + VZ] + a.z };
    const keep = Math.pow(1 - l.dampen, dt * 30);
    const cut = (speed: number, max: MinMaxCurve, salt: Salt) => { const m = Math.max(0, evalMinMax(max, at, rand(salt))), s = Math.abs(speed); return s > m ? Math.sign(speed) * (m + (s - m) * keep) : speed; };
    if (l.separateAxes) {
      // Measured: when the spaces differ, Unity applies the system's transform the wrong way round.
      const other = (l.space === 'World') !== world;
      if (other) v = apply(world ? matrix : inverse, v);
      v = { x: cut(v.x, l.limit, Salt.LimitX), y: cut(v.y, l.limitY, Salt.LimitY), z: cut(v.z, l.limitZ, Salt.LimitZ) };
      if (other) v = apply(world ? inverse : matrix, v);
    } else {
      const s = Math.hypot(v.x, v.y, v.z);
      if (s > 0) { const k = cut(s, l.limit, Salt.LimitX) / s; v = { x: v.x * k, y: v.y * k, z: v.z * k }; }
    }
    let drag = evalMinMax(l.drag, at, rand(Salt.Drag));
    const s = Math.hypot(v.x, v.y, v.z);
    if (drag > 0 && s > 0) {
      if (l.multiplyDragByParticleSize) drag *= Math.PI * width * width / 4;
      if (l.multiplyDragByParticleVelocity) drag *= s * s;
      const k = Math.max(0, s - drag * dt) / s;
      v = { x: v.x * k, y: v.y * k, z: v.z * k };
    }
    d[o + VX] = v.x - a.x; d[o + VY] = v.y - a.y; d[o + VZ] = v.z - a.z;
  }

  private kill(i: number) {
    const last = --this.count;
    if (i === last) return;
    this.data.copyWithin(i * FIELDS, last * FIELDS, (last + 1) * FIELDS);
    this.seeds[i] = this.seeds[last];
  }

  private cycleTime(at: number): number {
    const d = this.cfg.main.duration;
    if (at <= 0) return 0;
    return this.cfg.main.loop ? (at % d) / d : Math.min(1, at / d);
  }

  /**
   * The clock is a 32-bit float that wraps every cycle, as in Unity: its rounding decides which step an event on a
   * boundary falls in, and whether a loop restarts in this step or the next (measured, docs/BENCH.md).
   */
  /** Measured: when a batch does not fit into a looping ring buffer, every one of it takes the next place, and who was there moves to the end. */
  private crowded = false;
  private emit(dt: number) {
    const { loop } = this.cfg.main, duration = f32(this.cfg.main.duration), e = this.cfg.emission, spans: [from: number, to: number][] = [];
    let from = this.emitTime, to = f32(from + f32(dt));
    // Measured: prewarming for whole cycles that ends a hair beyond the last one ends with it.
    if (this.warming && this.whole && to > duration && to - duration < 1e-6) to = duration;
    if (loop) while (to >= duration) {
      spans.push([Math.max(0, from), duration]);
      from = 0; to = f32(to - duration);
    }
    this.emitTime = to;
    const cycle = this.cycle, end = Math.min(to, duration), past = Math.max(0, to - duration);
    this.cycle += spans.length;
    if ((to > 0 || this.cycle > 0) && from < duration) spans.push([Math.max(0, from), end]);
    if (!e.enabled || !spans.length || this.fedBy.length) return;

    // Everything born in this step: the latest of Rate over Time first, then the latest of Rate over Distance, then the bursts.
    const births: Birth[] = [], along: Birth[] = [];
    // Both rates share what is left over; distance comes first.
    const apart = constantly(e.rateOverDistance) ? 0 : this.rng.next();
    const distance = Math.hypot(this.pace.x, this.pace.y, this.pace.z) * dt, passed = distance > 0 ? Math.max(0, evalMinMax(e.rateOverDistance, end / duration, apart)) * distance : 0;
    if (passed > 0) {
      const all = f32(this.accumulator + f32(passed)), whole = Math.floor(all);
      for (let k = whole; k >= 1 && along.length < this.birthLimit; k--) {
        const ago = Math.max(0, dt * (passed - (k - this.accumulator)) / passed);
        along.push({ late: ago, at: Math.max(0, end - ago) / duration });
      }
      this.accumulator = f32(all - whole);
    }
    // Rate over Time runs through the step in one go, across the start of a new cycle. Measured: nothing more in the step that a system without a loop ends in.
    const length = spans.reduce((sum, [a, b]) => f32(sum + f32(b - a)), 0);
    const u = this.rng.next(), rateAt = (t: number) => Math.max(0, evalMinMax(e.rateOverTime, t / duration, u)), rate = rateAt(end);
    const before = this.accumulator, amount = !loop && to >= duration ? 0 : spans.reduce((sum, [a, b]) => f32(sum + f32(f32(rateAt(b)) * f32(b - a))), 0), total = f32(before + amount);
    const rated = Math.max(0, Math.floor(total));
    const left = f32(total - rated), one = f32(1 / amount);
    for (let k = rated; k >= 1 && births.length < this.birthLimit; k--) {
      // How long before the end of the step the k-th particle was born: never quite at the end.
      const ago = f32(Math.max(1e-6, f32(f32(left + rated - k) * one)) * f32(dt - past));
      births.push({ late: past + ago, at: (loop ? (((end - ago) % duration) + duration) % duration : end - ago) / duration });
    }
    this.accumulator = left;
    births.push(...along.slice(0, this.birthLimit - births.length));
    let tail = past + length;
    const rates = births.length;
    spans.forEach(([a, b], k) => {
      tail = Math.max(past, tail - (b - a));
      for (const x of e.bursts) this.burst(births, x, a, b, tail, dt, end, cycle + k > 0);
    });

    // Measured: prewarming draws each burst on its own, before what the rates give.
    // Measured: all bursts of a step count as born with the last of them.
    for (let k = rates; k < births.length; k++) births[k].late = births[births.length - 1].late;
    if (this.exact && births.length > rates && rates) { this.add(births.splice(rates), end, dt, rate); this.add(births, end, dt, rate); } else this.add(births, end, dt, rate);
  }

  /** Has everything in `births` be born at once. */
  private add(births: Birth[], end: number, dt: number, rate: number) {
    const n = births.length, duration = f32(this.cfg.main.duration);
    // Measured: vertices go by the order of birth in the step, not by the place that a particle gets.
    const places = this.places(n), drawn = this.draw(births, places.length, end / duration, j => {
      // Along an arc, a burst is spaced like Rate over Time, as far as the step reaches back.
      const ago = Math.min(dt, rate > 0 ? (j + this.accumulator) / rate : j ? dt : 0);
      return { index: j, of: n, arc: this.arc - this.arcSpeed * ago, radius: this.edge - this.edgeSpeed * ago };
    });
    for (const j of this.exact ? drawn.keys() : places) {
      const count = this.count;
      this.lead = drawn[j & ~3]?.seed ?? 0;
      this.spawn(births[j], end / duration, drawn[j]);
      if (this.count > count && (count >= this.limitCount || this.crowded)) this.replace();
    }
    this.vertex += places.length;
  }

  /** Bursts in `from`..`to` of a cycle; `tail` is what remains of the step after it, `end` the clock once the step is over. */
  /** In what order `n` newborns go in: fills up the last group of four, then adds the rest. Without room for all, the latest get in. */
  private places(n: number): number[] {
    // Measured: in a looping ring buffer, those replaced keep their places until they have lived out their time.
    // Measured: prewarming on exact paths just goes on.
    const fits = this.cfg.main.ringBufferMode === 'PauseUntilReplaced' ? n : Math.min(n, Math.max(0, this.birthLimit - this.count - this.held - this.lost)), head = this.exact ? 0 : Math.min(fits, (4 - this.count % 4) % 4);
    this.crowded = this.cfg.main.ringBufferMode === 'LoopUntilReplaced' && this.count + fits > this.limitCount;
    return Array.from({ length: fits }, (_, i) => i < head ? fits - head + i : i - head);
  }

  private burst(births: Birth[], b: ParticleSystemConfig['emission']['bursts'][number], from: number, to: number, tail: number, dt: number, end: number, again: boolean, duration = this.cfg.main.duration, fed?: { wait: number; fresh: boolean }) {
    const gap = Math.max(0.01, b.repeatInterval), length = this.cfg.main.duration;
    const lastCycle = b.cycleCount > 0 ? b.cycleCount - 1 : Infinity;
    for (let c = Math.max(0, Math.ceil((from - (fed?.wait ?? 0) - b.time) / gap) - 1); c <= lastCycle; c++) {
      const at = f32((fed?.wait ?? 0) + f32(b.time + f32(c * gap))), first = c === 0 || this.exact;
      if (at > to || at >= duration) break;
      // On a boundary, a first burst belongs to the step that starts there and a repeat to the one that ends there.
      // From a source, everything belongs to the step that ends there, but for the very start.
      if (fed ? at < from || at === from && !(fed.fresh && at === fed.wait) : first ? at < from - (this.exact && !this.opening ? 1e-6 : 0) || at >= to - (this.exact ? 1e-6 : 0) : at <= from) continue;
      // In a step that crosses the end of the cycle, Unity spreads what is left of the cycle over the whole step, but for its last 0.0001 s. Repeats get lost there.
      const share = (duration - at) / (duration - from), across = !fed && to >= duration && this.cfg.main.loop;
      if (across && !first) break;
      // Measured: a whole cycle in one step leaves out what is at its very start.
      if (across && (this.warming || this.exact) && from === 0 && at === 0) continue;
      if (b.probability < 1 && this.rng.next() >= b.probability) break;
      const n = howMany(b.count, end / length % 1 || Math.min(1, end / length), this.rng);
      // Measured: one at the very start, after a delay, has the whole step.
      if (fed && fed.fresh && at === fed.wait && at > 0) tail = Math.max(tail, dt - to + at);
      // First bursts start at their exact moment, repeats and the start of a new loop with the step.
      const late = !first || this.exact || (at === 0 && again) ? dt : across ? dt * (1e-4 + share * (duration - from - 1e-4)) / (duration - from) : again && from === 0 && to > 0 && !fed ? dt * (to - at) / to : tail + to - at;
      for (let i = 0; i < n && births.length < this.birthLimit; i++) births.push({ late, at: at / length, burst: true });
      // Measured: one burst comes once in a step at most; repeats that are closer together get lost.
      break;
    }
  }

  /** Whether other particles emit it. */
  get fed(): boolean { return this.fedBy.length > 0; }
  /** Seconds that have gone by in the simulation itself, prewarming included. */
  get passed(): number { return this.now; }
  /** Decides how long one born at a moment of `passed` lives, instead of the random number; null: it never comes to be. For comparisons, see src/compare/births.ts. */
  fate: (() => (born: number, life: number) => { life: number; /** One over it, to the last bit. */ part: number } | null) | null = null;
  private told: ReturnType<NonNullable<ParticleSim['fate']>> | null = null;

  private wants(type: SubEmitter['type']): boolean { return this.feeding.some(l => l.cfg.type === type); }

  /** Particle `i` as others see it that emit from it. */
  private source(i: number): Source {
    const d = this.data, o = i * FIELDS, local = this.cfg.main.simulationSpace === 'Local', k = d[o + MOD], t = Math.min(1, d[o + AGE] * PERCENT), e = this.emitter;
    let position: Vec3 = { x: d[o + PX], y: d[o + PY], z: d[o + PZ] }, velocity: Vec3 = { x: (d[o + VX] + d[o + AX]) * k, y: (d[o + VY] + d[o + AY]) * k, z: (d[o + VZ] + d[o + AZ]) * k };
    if (local) { const p = apply(this.space.matrix, position); position = { x: p.x + e.x, y: p.y + e.y, z: p.z + e.z }; velocity = apply(this.space.matrix, velocity); }
    const color = this.shade(i, t, { r: 1, g: 1, b: 1, a: 1 });
    color.r *= d[o + CR]; color.g *= d[o + CG]; color.b *= d[o + CB]; color.a *= d[o + CA];
    return { key: this.seeds[i], position, velocity, age: t * d[o + LIFE], t, left: (1 - t) * d[o + LIFE], color, size: { ...this.size(i, t) }, rotation: { x: d[o + ROTX], y: d[o + ROTY], z: d[o + ROT] } };
  }

  /** Emits from the particles of another system, after both have moved on; that one by `dt`. */
  private feed(link: Link, dt: number) {
    const { from, cfg, feeds } = link, c = this.cfg, { duration, loop } = c.main, e = c.emission;
    if (!c.particles || !this.place.active || !from.place.active) return;
    this.ensureCapacity();
    const add = (source: Source, births: Birth[]) => {
      if (!births.length) return;
      // Measured: it faces where the source goes, with its own local rotation on top. What it takes for up lies between its forward and its up.
      const { matrix: m } = this.space, v = normalize(source.velocity), s = Math.abs(m[2] * v.x + m[5] * v.y + m[8] * v.z);
      const up = { x: m[2] + (m[1] - m[2]) * s, y: m[5] + (m[4] - m[5]) * s, z: m[8] + (m[7] - m[8]) * s };
      const scale = matMul(turnScale(conj(this.home.rotation), { x: 1, y: 1, z: 1 }), m);
      this.origin = { source, pace: source.velocity, cfg, matrix: turnScale(mul(lookRotation(source.velocity, up), turnOf(c.transform)), { x: scale[0], y: scale[4], z: scale[8] }) };
      const places = this.places(births.length), drawn = this.draw(births, places.length, source.t, j => ({ index: j, of: births.length, arc: this.arc, radius: this.edge }));
      for (const j of places) {
        const count = this.count;
        this.lead = drawn[j & ~3]?.seed ?? 0;
        this.spawn(births[j], source.t, drawn[j]);
        if (this.count > count && (count >= this.limitCount || this.crowded)) this.replace();
      }
      this.vertex += places.length;
      this.origin = null;
    };
    if (cfg.type !== 'Birth') {
      for (const { type, source } of from.events) {
        if (type !== cfg.type || this.rng.next() >= cfg.probability) continue;
        const births: Birth[] = [];
        // Only what is due at once: there is no time for the rest.
        for (const b of e.bursts) if (b.time === 0 && (b.probability >= 1 || this.rng.next() < b.probability)) for (let n = howMany(b.count, 0, this.rng); n > 0 && births.length < this.birthLimit; n--) births.push({ late: 0, at: source.t });
        add(source, births);
      }
      return;
    }
    const alive = new Set<number>();
    for (let i = 0; i < from.count; i++) {
      if (from.data[i * FIELDS + DEAD]) continue;
      const source = from.source(i), v = source.velocity;
      alive.add(source.key);
      let feed = feeds.get(source.key), step = dt;
      if (!feed && !(source.age > 0)) continue;
      const born = !feed;
      if (!feed) {
        step = Math.min(dt, source.age);
        const on = this.rng.next() < cfg.probability, wait = f32(Math.max(0, evalMinMax(c.main.startDelay, 0, this.rng.next())));
        feed = { on, wait, time: 0, rest: 0 };
        feeds.set(source.key, feed);
      }
      const start = feed.time, to = f32(start + f32(step)), a = Math.max(feed.wait, start), b = loop ? to : Math.min(to, feed.wait + duration);
      feed.time = to;
      if (!feed.on || b < a) continue;
      const births: Birth[] = [], since = b - feed.wait, u = since % duration / duration, length = Math.max(0, b - a), past = to - b;
      const distance = Math.hypot(v.x, v.y, v.z) * step, passed = distance > 0 ? Math.max(0, evalMinMax(e.rateOverDistance, u, this.rng.next())) * distance : 0;
      const rate = Math.max(0, evalMinMax(e.rateOverTime, u, this.rng.next()));
      // Both rates share what is left over; distance comes first.
      const [along, rated] = [[passed, step], [f32(f32(rate) * f32(length)), length]].map(([many, span]) => {
        const list: Birth[] = [];
        if (!(many > 0)) return list;
        const all = f32(feed.rest + f32(many)), whole = Math.floor(all);
        for (let k = Math.max(1, whole - this.birthLimit + 1); k <= whole; k++) list.unshift({ late: past + f32(Math.max(1e-6, f32(f32(all - k) * f32(1 / f32(many)))) * f32(span)), at: source.t });
        feed.rest = f32(all - whole);
        return list;
      });
      births.push(...[...rated, ...along].slice(0, this.birthLimit));
      const first = births.length;
      for (const x of e.bursts) this.burst(births, x, a, b, past, step, b, false, loop ? Infinity : feed.wait + duration, { wait: feed.wait, fresh: born || start < feed.wait });
      for (let k = first; k < births.length; k++) births[k].at = source.t;
      add(source, births);
    }
    for (const key of feeds.keys()) if (!alive.has(key)) feeds.delete(key);
  }

  /** Puts the newest particle in the place of the one whose turn it is. */
  private replace() {
    const d = this.data, last = this.count - 1, i = this.ring++ % this.limitCount, o = i * FIELDS, from = last * FIELDS;
    this.ring %= this.limitCount;
    if (i === last) return;
    if (this.cfg.main.ringBufferMode === 'LoopUntilReplaced' && this.count < this.capacity) {
      const old = d.slice(o, o + FIELDS), seed = this.seeds[i];
      d.copyWithin(o, from, from + FIELDS); this.seeds[i] = this.seeds[last];
      d.set(old, from); d[from + OUT] ||= +(last >= this.limitCount); this.seeds[last] = seed;
    } else { d.copyWithin(o, from, from + FIELDS); this.seeds[i] = this.seeds[last]; this.count--; }
  }

  /** Draws what the first `n` of a step's births start with, by fours and in the order that Unity does; null for those that are never born. */
  private draw(births: Birth[], n: number, t: number, turn: (j: number) => Turn): (Drawn | null)[] {
    const c = this.cfg, m = c.main, l = this.lanes, out: (Drawn | null)[] = [], none = [0, 0, 0, 0];
    let born = 0;
    for (let g = 0; g < n; g += 4) {
      // Measured: prewarming draws the lifetimes first, and leaves out the four if none of them lives to see its end; those that only fill them up count as born with the burst, or else at the end of the step.
      let seeds = this.exact ? none : l.bits();
      const life = l.next();
      if (this.exact) {
        const last = births[births.length - 1];
        for (let k = births.length; k < g + 4; k++) births.push({ ...last, late: last.burst ? last.late : 0 });
        if (!this.told && life.every((u, k) => share(f32(births[g + k].late + this.ahead), reciprocal(f32(evalMinMax(m.startLifetime, t, u)))) > 100)) { for (let k = g; k < g + 4; k++) out.push(null); continue; }
        seeds = l.bits();
      }
      const size = l.next(), sizeY = m.startSize3D ? l.next() : none, sizeZ = m.startSize3D ? l.next() : none, rot = l.next(), rotX = m.startRotation3D ? l.next() : none, rotY = m.startRotation3D ? l.next() : none, color = l.next();
      // Measured: the ones left out make room for those that only fill up a later four.
      for (let k = 0; k < 4 && born < n; k++, born++) {
        const at = turn(g + k), place = sampleShape(c.shape, this.shapeLanes.each[this.exact ? this.count + born & 3 : k], { ...at, vertex: this.vertex + at.index }, this.surface);
        out.push(place && { seed: seeds[k], life: life[k], size: [size[k], sizeY[k], sizeZ[k]], rot: [rotX[k], rotY[k], rot[k]], color: color[k], place });
      }
      if (!this.exact) this.shapeLanes.level();
    }
    if (this.exact) this.lost += n - born;
    return out;
  }

  private spawn({ late, at }: Birth, t: number, drawn: Drawn | null) {
    if (!drawn) return;
    const c = this.cfg, m = c.main, d = this.data, from = this.origin, { seed, place } = drawn;
    const { pos, color: painted } = place;
    let { dir } = place;
    // Measured: the scale of a MeshRenderer turns the directions as well.
    if (this.outlet?.stretched) { const k = this.space.shape; dir = normalize({ x: dir.x * k.x, y: dir.y * k.y, z: dir.z * k.z }); }
    let life = evalMinMax(m.startLifetime, t, drawn.life);
    const by = c.lifetimeByEmitterSpeed, pace = from ? from.pace : this.pace;
    if (by.enabled) life *= evalMinMax(by.curve, within(by.range, Math.hypot(pace.x, pace.y, pace.z)), particleRandom(seed, Salt.LifeSpeed));
    const speed = evalMinMax(m.startSpeed, at, particleRandom(seed, Salt.Speed));
    let size = evalMinMax(m.startSize, t, drawn.size[0]);
    let rot = evalMinMax(m.startRotation, t, drawn.rot[2]) * Math.PI / 180;
    // Each axis has a random of its own at birth.
    let height = m.startSize3D ? evalMinMax(m.startSizeY, t, drawn.size[1]) : size, depth = m.startSize3D ? evalMinMax(m.startSizeZ, t, drawn.size[2]) : size;
    let rx = 0, ry = 0;
    if (m.startRotation3D) { rx = evalMinMax(m.startRotationX, t, drawn.rot[0]) * Math.PI / 180; ry = evalMinMax(m.startRotationY, t, drawn.rot[1]) * Math.PI / 180; }
    evalMinMaxGradient(m.startColor, t, drawn.color, this.col);
    if (painted) { const q = this.col; q.r *= painted[0]; q.g *= painted[1]; q.b *= painted[2]; q.a *= painted[3]; }
    const flip = particleRandom(seed, Salt.Flip) < m.flipRotation ? -1 : 1;
    if (from) {
      const { source: s, cfg: take } = from, q = this.col;
      if (take.inheritColor) { q.r *= s.color.r; q.g *= s.color.g; q.b *= s.color.b; q.a *= s.color.a; }
      if (take.inheritSize) { size *= s.size.x; height *= s.size.y; depth *= s.size.z; }
      if (take.inheritRotation) { rot += s.rotation.z; rx += s.rotation.x; ry += s.rotation.y; }
      // Measured: by the seconds it has left, not by a share.
      if (take.inheritLifetime) life *= s.left;
    }
    const told = this.told?.(this.now - late, life);
    if (told === null) { if (this.exact) this.lost++; return; }
    const part = told?.part ?? reciprocal(f32(life));
    life = told?.life ?? f32(1 / part);
    // Measured: prewarming that way keeps what does not live to see the end, unseen, until the first step.
    // Measured: seconds are added up step by step, which shows once there are more than eight.
    const since = this.exact ? f32(late + this.ahead) : late;
    const over = this.exact && share(since, part) > 100;
    if (!this.exact && life <= late) return;

    const { inverse, shape: k } = this.space, matrix = from ? from.matrix : this.space.matrix, e = from ? from.source.position : this.emitter;
    let p: Vec3 = { x: pos.x * k.x, y: pos.y * k.y, z: pos.z * k.z }, v: Vec3 = { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed };
    let spot = p;
    if (m.simulationSpace === 'World') {
      spot = p = apply(matrix, p);
      v = apply(matrix, v);
      // Measured: without a shape the scale only changes the direction.
      if (!c.shape.enabled) { const n = Math.hypot(v.x, v.y, v.z); if (n > 0) { const s = Math.abs(speed) / n; v = { x: v.x * s, y: v.y * s, z: v.z * s }; } }
      // It leaves from where the emitter was at that moment.
      p = { x: p.x + e.x - pace.x * late, y: p.y + e.y - pace.y * late, z: p.z + e.z - pace.z * late };
      const h = c.inheritVelocity;
      if (h.enabled && h.mode === 'Initial' && constantMode(h.curve)) { const k = evalMinMax(h.curve, 0, particleRandom(seed, Salt.Inherit)); v = { x: v.x + pace.x * k, y: v.y + pace.y * k, z: v.z + pace.z * k }; }
    } else if (from) {
      const o = this.emitter;
      p = apply(matrix, p);
      p = apply(inverse, { x: p.x + e.x - pace.x * late - o.x, y: p.y + e.y - pace.y * late - o.y, z: p.z + e.z - pace.z * late - o.z });
      v = apply(inverse, apply(matrix, v));
      if (!c.shape.enabled) { const n = Math.hypot(v.x, v.y, v.z); if (n > 0) { const s = Math.abs(speed) / n; v = { x: v.x * s, y: v.y * s, z: v.z * s }; } }
    }
    // Turned towards where it goes, on top of its own rotation.
    let ax = 0, ay = 0;
    if (c.shape.enabled && c.shape.alignToDirection) {
      const to = c.renderer.alignment === 'World' ? rotate(this.home.rotation, dir) : dir;
      ax = -Math.asin(Math.max(-1, Math.min(1, to.y))); ay = Math.PI - Math.atan2(to.x, to.z);
    }
    const i = this.count++, o = i * FIELDS;
    this.seeds[i] = seed;
    d[o + PX] = p.x; d[o + PY] = p.y; d[o + PZ] = p.z;
    d[o + VX] = v.x; d[o + VY] = v.y; d[o + VZ] = v.z;
    d[o + AGE] = share(late, part); d[o + LIFE] = life;
    if (this.exact) this.ages[i] = over ? -1 : share(since, part);
    d[o + SIZE] = size; d[o + ROT] = rot * flip;
    d[o + CR] = this.col.r; d[o + CG] = this.col.g; d[o + CB] = this.col.b; d[o + CA] = this.col.a;
    d[o + SPIN] = flip * Math.PI / 180;
    d.fill(0, o + PUSH, o + FIELDS); d[o + PART] = part; d[o + ORDER] = this.spawned++;
    d[o + SIZEY] = height; d[o + ROTX] = rx * flip + ax; d[o + ROTY] = ry * flip + ay;
    d[o + SIZEZ] = depth; d[o + GROWX] = d[o + GROWY] = 1;
    d[o + OUT] = d[o + WITHIN] = 0;
    // What a mesh turns around, measured: across its way as seen from ahead; across the way to it from the emitter if that is too short, and up if both are. Without a shape, and from a rectangle, it is always the way ahead.
    const ahead = Math.hypot(dir.x, dir.y) * (place.reach ?? 1) >= 0.1, side = ahead ? dir : spot, turns = c.shape.enabled && c.shape.shapeType !== 'Rectangle', across = turns ? Math.hypot(side.x, side.y) : 0;
    if (across >= (ahead ? 1e-9 : 0.1)) { d[o + KX] = -side.y / across; d[o + KY] = side.x / across; d[o + KZ] = 0; } else { d[o + KX] = 0; d[o + KY] = turns ? 1 : 0; d[o + KZ] = turns ? 0 : 1; }
    d[o + EX] = pace.x; d[o + EY] = pace.y; d[o + EZ] = pace.z;
    if (c.trails.enabled && c.trails.mode === 'Particles' && particleRandom(this.seeds[i], Salt.TrailRatio) < c.trails.ratio) this.trails.set(this.seeds[i], startTrail(this.trailSpace(m.simulationSpace === 'World' ? { x: p.x + pace.x * late, y: p.y + pace.y * late, z: p.z + pace.z * late } : p), this.now));
    this.integrate(i, late, true);
    // Measured: one that the trigger removes right where it is born never shows.
    if (c.trigger.enabled && d[o + AGE] >= 100 && !this.lingers(i) && !this.wants('Death')) { this.trails.delete(this.seeds[i]); this.kill(i); }
  }

  /**
   * Writes instance data in draw order. `lead` extrapolates past the last fixed
   * step so motion stays smooth on displays faster than 60 Hz. `forward` is
   * the camera's viewing direction, for sorting by depth.
   */
  write(out: InstanceBuffers, camera: Vec3, lead = 0, forward: Vec3 = { x: 0, y: 0, z: 1 }): number {
    const d = this.data, c = this.cfg, n = this.count;
    const local = c.main.simulationSpace === 'Local';
    this.locate();
    const { matrix, inverse, position: origin } = this.space;
    const order = this.order;
    order.length = n;
    for (let i = 0; i < n; i++) order[i] = i;
    const mode = c.renderer.sortMode;
    if (mode !== 'None') {
      const key = this.sortKey;
      const cam = local
        ? apply(inverse, { x: camera.x - origin.x, y: camera.y - origin.y, z: camera.z - origin.z }) : camera;
      const f = local ? apply(inverse, forward) : forward;
      for (let i = 0; i < n; i++) {
        const o = i * FIELDS;
        // Largest key is drawn first (furthest back).
        key[i] = mode === 'Distance'
          ? (d[o + PX] - cam.x) ** 2 + (d[o + PY] - cam.y) ** 2 + (d[o + PZ] - cam.z) ** 2
          : mode === 'Depth' ? (d[o + PX] - cam.x) * f.x + (d[o + PY] - cam.y) * f.y + (d[o + PZ] - cam.z) * f.z
          // Unity goes by the lifetime that is left, not by the time of birth.
          : d[o + LIFE] * (1 - d[o + AGE] * PERCENT) * (mode === 'OldestInFront' ? 1 : -1);
      }
      order.sort((a, b) => key[b] - key[a]);
    }
    this.drawn = n;
    if (c.collision.enabled || c.trigger.enabled || (c.trails.enabled && !c.trails.dieWithParticles)) {
      // One that a collision or trigger removed still counts in this step, and one with a trail until that is gone, but neither is drawn any more.
      const gone = (i: number) => d[i * FIELDS + AGE] >= 100 && (out.bytes || !d[i * FIELDS + DEAD]) && (c.main.ringBufferMode === 'Disabled' || d[i * FIELDS + OUT] > 0), last = order.filter(gone);
      if (last.length) { order.splice(0, n, ...order.filter(i => !gone(i)), ...last); this.drawn = n - last.length; }
    }
    const lt = lead * c.main.simulationSpeed;
    const col = this.col, flip = c.renderer.flip, axes = this.axes;
    for (let k = 0; k < n; k++) {
      const i = order[k], o = i * FIELDS, seed = this.seeds[i];
      const age = Math.min(d[o + AGE] * PERCENT * d[o + LIFE] + lt, d[o + LIFE]), t = Math.min(1, d[o + AGE] * PERCENT + lt / d[o + LIFE]);
      const mod = d[o + MOD];
      let v: Vec3 = { x: (d[o + VX] + d[o + AX]) * mod, y: (d[o + VY] + d[o + AY]) * mod, z: (d[o + VZ] + d[o + AZ]) * mod };
      let p: Vec3 = { x: d[o + PX] + v.x * lt, y: d[o + PY] + v.y * lt, z: d[o + PZ] + v.z * lt };
      if (local) {
        p = apply(matrix, p); v = apply(matrix, v);
        p.x += origin.x; p.y += origin.y; p.z += origin.z;
      }
      const { x: size, y: height, z: depth } = this.size(i, t);
      this.shade(i, t, col, out.bytes);
      const f = this.frame(seed, t, age, o);
      const k4 = k * 4, k3 = k * 3;
      out.posBlend[k4] = p.x; out.posBlend[k4 + 1] = p.y; out.posBlend[k4 + 2] = p.z; out.posBlend[k4 + 3] = f[2];
      out.velocity[k3] = v.x; out.velocity[k3 + 1] = v.y; out.velocity[k3 + 2] = v.z;
      out.misc[k4] = Math.max(0, size); out.misc[k4 + 1] = d[o + ROT]; out.misc[k4 + 2] = f[0]; out.misc[k4 + 3] = f[1];
      out.extra[k4] = Math.max(0, height); out.extra[k4 + 1] = d[o + ROTX]; out.extra[k4 + 2] = d[o + ROTY];
      out.extra[k4 + 3] = this.mirrored(i, flip) + 8 * this.meshOf(i);
      out.mesh[k4] = axes ? d[o + KX] : 0; out.mesh[k4 + 1] = axes ? d[o + KY] : 0; out.mesh[k4 + 2] = axes ? d[o + KZ] : 1; out.mesh[k4 + 3] = Math.max(0, depth);
      if (out.life.length) {
        const past = d[o + DEAD] ? 1 : Math.min(1, Math.max(0, t - this.lag / d[o + LIFE]));
        this.custom(0, i, past, out.custom1, k4); this.custom(1, i, past, out.custom2, k4);
        out.life[k3] = t; out.life[k3 + 1] = 1 / d[o + LIFE]; out.life[k3 + 2] = f[0] + f[2];
        for (let j = 0; j < 4; j++) out.random[k4 + j] = this.stable(i, j);
      }
      out.color[k4] = d[o + CR] * col.r; out.color[k4 + 1] = d[o + CG] * col.g;
      out.color[k4 + 2] = d[o + CB] * col.b; out.color[k4 + 3] = d[o + CA] * col.a;
      if (out.bytes) for (let j = k4; j < k4 + 4; j++) out.color[j] = Math.round(out.color[j] * 255) / 255;
    }
    return n;
  }

  /** Middle of the system's bounds in world space: Unity measures its distance from there. */
  center(): Vec3 {
    this.locate();
    if (!this.cfg.particles) {
      const s = this.cfg.source, { matrix, position: o } = this.place;
      if (s.kind !== 'SpriteRenderer' && s.kind !== 'SpriteMask') return o;
      const turn = s.kind === 'SpriteRenderer';
      const { center: c } = meshSize(spriteMesh(s.sprite, s.pixelsPerUnit, s.pivot, s.meshType)), p = apply(matrix, { x: turn && s.flipX ? -c.x : c.x, y: turn && s.flipY ? -c.y : c.y, z: 0 });
      return { x: p.x + o.x, y: p.y + o.y, z: p.z + o.z };
    }
    const { matrix, position: o } = this.space;
    if (this.outlet?.lost) return o;
    if (predictable(this.cfg) && !this.fedBy.length && !this.feeding.length) {
      const b = predictedBounds(this.cfg, this.down, this.space.shape, this.space.inverse, this.surface);
      const p = apply(matrix, { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
      return { x: p.x + o.x, y: p.y + o.y, z: p.z + o.z };
    }
    const d = this.data, c = this.cfg, r = c.renderer, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.count; i++) {
      const o = i * FIELDS, speed = r.renderMode === 'Stretch' ? this.speed(o) : 0;
      // A stretched particle reaches back from its position.
      const tail = speed > 0 ? (r.lengthScale * d[o + SIZE] + r.velocityScale * speed) / speed : 0;
      for (let k = 0; k < 3; k++) {
        const p = d[o + k], e = p - (d[o + VX + k] + d[o + AX + k]) * tail;
        lo[k] = Math.min(lo[k], p, e); hi[k] = Math.max(hi[k], p, e);
      }
    }
    const back = c.trails.enabled && c.trails.worldSpace && c.main.simulationSpace === 'Local';
    for (const { pts } of this.trails.values()) for (let k = 0; k < pts.length; k += 5) {
      const p = back ? apply(this.space.inverse, { x: pts[k] - o.x, y: pts[k + 1] - o.y, z: pts[k + 2] - o.z }) : { x: pts[k], y: pts[k + 1], z: pts[k + 2] };
      [p.x, p.y, p.z].forEach((v, j) => { lo[j] = Math.min(lo[j], v); hi[j] = Math.max(hi[j], v); });
    }
    if (lo[0] === Infinity) return o;
    const m = { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2 };
    if (c.main.simulationSpace === 'World') return m;
    const w = apply(matrix, m);
    return { x: w.x + o.x, y: w.y + o.y, z: w.z + o.z };
  }

  protected frameOut: [number, number, number] = [0, 0, 0];
  /** [frame, next frame, blend] for texture sheet animation. */
  protected frame(seed: number, t: number, age: number, o: number): [number, number, number] {
    const s = this.cfg.textureSheetAnimation, out = this.frameOut;
    const cut = s.sheetMode === 'Sprites';
    if (!s.enabled || (cut && !(s.sprites.length && s.spriteSheet))) { out[0] = out[1] = out[2] = 0; return out; }
    const row = !cut && s.animation === 'SingleRow';
    const n = cut ? s.sprites.length : row ? s.numTilesX : s.numTilesX * s.numTilesY;
    const start = evalMinMax(shortOf(s.startFrame), 0, particleRandom(seed, Salt.StartFrame)) * n;
    let f: number;
    if (s.timeMode === 'FPS') f = age * s.fps + start;
    // Measured: by speed there is no curve, and the end of the range falls just short of the next frame.
    else if (s.timeMode === 'Speed') { const c = within(s.speedRange, this.speed(o)) * 0.9999 * s.cycleCount; f = (c - Math.floor(c)) * n + start; }
    else {
      // The curve restarts with every cycle.
      const c = t * s.cycleCount;
      f = evalMinMax(shortOf(s.frameOverTime), s.cycleCount === 1 ? t : c - Math.floor(c), particleRandom(seed, Salt.Frame)) * n + start;
    }
    // A single pass holds its last frame instead of wrapping back to the first.
    const once = s.timeMode === 'Lifetime' && s.cycleCount === 1 && start === 0;
    f = once ? Math.min(Math.max(f, 0), n - 1e-4) : ((f % n) + n) % n;
    const a = Math.min(n - 1, Math.floor(f));
    const b = once && !cut ? Math.min(n - 1, a + 1) : (a + 1) % n;
    const r = !row ? 0 : s.numTilesX * (s.rowMode === 'Random'
      ? Math.floor(particleRandom(seed, Salt.Row) * s.numTilesY) : Math.min(s.rowIndex, s.numTilesY - 1));
    out[0] = a + r; out[1] = b + r; out[2] = f - a;
    return out;
  }
}

