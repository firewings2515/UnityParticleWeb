import { FIXED_STEP, FIELDS, ParticleSim, PX, VX, AGE, LIFE, SIZE, SIZEY, SIZEZ, ROT, ROTX, ROTY, CR, KX, MOD, GROWX, GROWY, DEAD, PUSH, SHIFT } from '../core/simulation';
import type { Mat3, Quat } from '../core/math';
import { spaceOf, type Placement } from '../core/hierarchy';
import type { Lines } from '../core/trails';
import type { ParticleSystemConfig, Vec3 } from '../core/types';

// What ParticleTape.cs of unity-package wrote; the layout is described there.
const HEAD = 27, ROW = 20, EXTRA = 31, POINT = 9;
/** Of one system after one step, as places in the numbers of the tape. */
interface Moment { head: number; count: number; rows: number; /** 0 when Unity gave none. */ extras: number; ends: number; lines: number; points: number; trails: number }

/** All particles of a recording, step by step, 60 of them a second. */
export class Tape {
  readonly f: Float32Array; readonly u: Uint32Array;
  readonly steps: number;
  private at: Moment[] = [];

  constructor(data: ArrayBuffer, private layers: number, steps: number) {
    this.f = new Float32Array(data); this.u = new Uint32Array(data); this.steps = steps;
    let p = 0;
    for (let i = 0; i < layers * steps; i++) {
      if (p + HEAD > this.u.length) throw Error('粒子資料不完整');
      const [count, extras, points, trails] = this.u.subarray(p + 23, p + HEAD), rows = p + HEAD, more = rows + count * ROW, ends = more + extras * EXTRA, lines = ends + trails;
      if ((extras && extras !== count) || lines + points * POINT > this.u.length || (trails && this.u[ends + trails - 1] !== points)) throw Error('粒子資料損毀');
      this.at.push({ head: p, count, rows, extras: extras ? more : 0, ends, lines, points, trails });
      p = lines + points * POINT;
    }
    if (p !== this.u.length) throw Error('粒子資料尾端有多餘資料');
  }
  /** Every particle of a layer after a step: which it is, how long it lives, and how much of that is left. */
  lives(step: number, layer: number) {
    const { rows, count } = this.get(step, layer);
    return Array.from({ length: count }, (_, i) => ({ seed: this.u[rows + i * ROW + 18], life: this.f[rows + i * ROW + 17], left: this.f[rows + i * ROW + 16] }));
  }
  /** Whether a layer has particles somewhere for which Unity did not give the extra numbers. */
  lacks(layer: number): boolean {
    for (let s = 0; s < this.steps; s++) { const m = this.get(s, layer); if (m.count && !m.extras) return true; }
    return false;
  }
  get(step: number, layer: number): Moment { return this.at[Math.min(this.steps - 1, Math.max(0, step)) * this.layers + layer]; }
}

/** The modules whose work the recorded numbers already hold; the renderer still goes by the effect's own settings. */
function settled(c: ParticleSystemConfig): ParticleSystemConfig {
  return {
    ...c, main: { ...c.main, simulationSpeed: 1, startSize3D: true },
    colorOverLifetime: { ...c.colorOverLifetime, enabled: false }, colorBySpeed: { ...c.colorBySpeed, enabled: false },
    sizeOverLifetime: { ...c.sizeOverLifetime, enabled: false }, sizeBySpeed: { ...c.sizeBySpeed, enabled: false },
  };
}

/** Whether the recorder asks Unity for the extra numbers of this system, as Extras in ParticleTape.cs does. Otherwise it has no use for them, and that they are missing means nothing. */
export function wantsExtras(s: ParticleSystemConfig): boolean {
  const r = s.renderer, f = r.flip, named = [...(r.customStreams ? r.vertexStreams : []), ...(s.trails.enabled && r.customTrailStreams ? r.trailVertexStreams : [])];
  return s.textureSheetAnimation.enabled || s.customData.enabled || !!(f.x || f.y || f.z) || named.some(n => /^(StableRandom|VaryingRandom|Custom[12]|Noise|RotationSpeed|MeshAxis)/.test(n));
}

/** Stands in for a simulation, but its particles are those that Unity had. */
export class ReplaySim extends ParticleSim {
  private tick = 0;
  private moment!: Moment;
  private sheet: ParticleSystemConfig['textureSheetAnimation'];

  constructor(cfg: ParticleSystemConfig, private tape: Tape, private layer: number, base: Placement) {
    super(settled(cfg), 0, base);
    this.sheet = cfg.textureSheetAnimation;
    this.reset();
  }

  override reset() {
    // The base class calls this before there is a tape.
    if (!this.tape) return;
    this.tick = 0; this.time = 0;
    this.load();
  }
  override step() { this.time += FIXED_STEP; this.tick++; this.load(); }

  protected override locate() {
    if (!this.tape) return super.locate();
    const f = this.tape.f, h = this.moment.head, v = (i: number): Vec3 => ({ x: f[h + i], y: f[h + i + 1], z: f[h + i + 2] });
    this.home = { position: v(0), rotation: Array.from(f.subarray(h + 3, h + 7)) as Quat, scale: v(7), matrix: Array.from(f.subarray(h + 10, h + 19)) as Mat3, active: this.tape.u[h + 22] > 0 };
    this.place = this.home;
    this.space = spaceOf(this.cfg, this.home, this.cfg.shape.enabled && /Renderer$/.test(this.cfg.shape.shapeType) ? 'renderer' : 'self');
  }

  private load() {
    const { f, u } = this.tape, m = this.moment = this.tape.get(this.tick, this.layer);
    this.count = m.count;
    if (this.seeds.length < m.count) {
      const n = Math.ceil(m.count * 1.5);
      this.data = new Float32Array(n * FIELDS); this.seeds = new Uint32Array(n); this.sortKey = new Float32Array(n);
    }
    const d = this.data;
    d.fill(0, 0, m.count * FIELDS);
    for (let i = 0; i < m.count; i++) {
      const o = i * FIELDS, r = m.rows + i * ROW, c = u[r + 15], left = f[r + 16], e = m.extras + i * EXTRA;
      for (let k = 0; k < 3; k++) { d[o + PX + k] = f[r + k]; d[o + VX + k] = f[r + 3 + k]; d[o + KX + k] = f[r + 9 + k]; }
      d[o + ROTX] = f[r + 6] * Math.PI / 180; d[o + ROTY] = f[r + 7] * Math.PI / 180; d[o + ROT] = f[r + 8] * Math.PI / 180;
      d[o + SIZE] = f[r + 12]; d[o + SIZEY] = f[r + 13]; d[o + SIZEZ] = f[r + 14];
      for (let k = 0; k < 4; k++) d[o + CR + k] = (c >>> (k * 8) & 255) / 255;
      d[o + LIFE] = f[r + 17]; d[o + AGE] = left > 0 ? Math.min(99.99999, 100 * (1 - left / f[r + 17])) : 100; d[o + DEAD] = left > 0 ? 0 : 1;
      d[o + MOD] = d[o + GROWX] = d[o + GROWY] = 1;
      if (m.extras) for (let k = 0; k < 3; k++) { d[o + SHIFT + k] = f[e + 16 + k]; d[o + PUSH + k] = f[e + 20 + k]; d[o + KX + k] = f[e + 28 + k]; }
      this.seeds[i] = u[r + 18];
    }
    this.locate();
  }

  /** Measured by Unity: the middle of its bounds, which it sorts systems by. */
  override center(): Vec3 { const f = this.tape.f, h = this.moment.head; return { x: f[h + 19], y: f[h + 20], z: f[h + 21] }; }

  /** Whether Unity gave what scripts cannot ask for, see Extras in ParticleTape.cs. Without it the web version's own numbers have to do. */
  private extra(i: number, k: number): number { return this.moment.extras ? this.tape.f[this.moment.extras + i * EXTRA + k] : 0; }
  protected override custom(which: 0 | 1, i: number, t: number, out: Float32Array, at: number) { if (!this.moment.extras) return super.custom(which, i, t, out, at); for (let k = 0; k < 4; k++) out[at + k] = this.extra(i, 4 + which * 4 + k); }
  protected override stable(i: number, k: number): number { return this.moment.extras ? this.extra(i, k) : super.stable(i, k); }
  /** Tapes from before it was written down leave it at 0; the seed of the particle tells as well. */
  protected override meshOf(i: number): number { return (this.tape.u[this.moment.rows + i * ROW + 19] || super.meshOf(i) + 1) - 1; }
  protected override mirrored(i: number, flip: Vec3): number {
    // Of meshes this is not known, unless it is all of them or none.
    return !this.moment.extras || this.cfg.renderer.renderMode === 'Mesh' ? super.mirrored(i, flip) : Math.floor(this.extra(i, 27) / 1024);
  }
  protected override frame(seed: number, t: number, age: number, o: number): [number, number, number] {
    const s = this.sheet;
    // Without any sprites there is no frame to speak of.
    if (!s.enabled || !this.moment.extras || (s.sheetMode === 'Sprites' && !(s.sprites.length && s.spriteSheet))) return super.frame(seed, t, age, o);
    const i = o / FIELDS, out = this.frameOut, cut = s.sheetMode === 'Sprites', row = !cut && s.animation === 'SingleRow', n = cut ? s.sprites.length : row ? s.numTilesX : s.numTilesX * s.numTilesY;
    // Counts through the whole sheet, also with a single row; the blend says on which side of a boundary it is.
    const blend = this.extra(i, 23), a = Math.max(0, Math.round(this.extra(i, 19) - blend)), first = row ? Math.floor(a / n) * n : 0;
    out[0] = Math.min(a - first, n - 1) + first; out[1] = (a - first + 1) % n + first; out[2] = blend;
    return out;
  }
  // Reading the particles, as the recorder has to, gives them all one in Unity.
  protected override get axes(): boolean { return this.moment.extras > 0 || super.axes; }
  protected override record(i: number, out: Float32Array, at: number, lead = 0) {
    super.record(i, out, at, lead);
    if (!this.moment.extras) return;
    for (let k = 0; k < 3; k++) out[at + k] = this.extra(i, 24 + k);
    for (let k = 0; k < 4; k++) out[at + 4 + k] = this.extra(i, 12 + k);
    for (let k = 0; k < 4; k++) out[at + 28 + k] = this.stable(i, k);
  }

  /** The trails as Unity had them. Which particle one belongs to it does not say: the nearest. */
  override lines(out: Lines) {
    out.data.length = out.ends.length = out.along.length = 0;
    const m = this.moment, { f, u } = this.tape, ribbon = this.cfg.trails.mode === 'Ribbon';
    if (!this.cfg.trails.enabled) return;
    for (let i = 0; i < m.points * POINT; i++) out.data.push(f[m.lines + i]);
    let start = 0;
    for (let k = 0; k < m.trails; k++) {
      const end = u[m.ends + k], dist = [0], at = (i: number, j: number) => out.data[i * POINT + j];
      for (let i = start + 1; i < end; i++) dist.push(dist[i - start - 1] + Math.hypot(at(i, 0) - at(i - 1, 0), at(i, 1) - at(i - 1, 1), at(i, 2) - at(i - 1, 2)));
      let row = 0;
      for (let i = start; i < end; i++) {
        if (i === start || ribbon) row = this.nearest({ x: at(i, 0), y: at(i, 1), z: at(i, 2) });
        out.along.push(dist[i - start] / (dist[dist.length - 1] || 1), row);
      }
      out.ends.push(end);
      start = end;
    }
  }
  private nearest(p: Vec3): number {
    const d = this.data, { matrix: m, position: q } = this.space, local = this.cfg.main.simulationSpace === 'Local';
    let best = 0, least = Infinity;
    for (let i = 0; i < this.count; i++) {
      let x = d[i * FIELDS], y = d[i * FIELDS + 1], z = d[i * FIELDS + 2];
      if (local) [x, y, z] = [m[0] * x + m[1] * y + m[2] * z + q.x, m[3] * x + m[4] * y + m[5] * z + q.y, m[6] * x + m[7] * y + m[8] * z + q.z];
      const far = (x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2;
      if (far < least) { least = far; best = i; }
    }
    return best;
  }
}
