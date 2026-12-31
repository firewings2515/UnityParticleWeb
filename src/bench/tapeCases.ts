import { between, constant, curve, defaultBurst, defaultSubEmitter, defaultSystem, linearKeys } from '../core/defaults';
import type { MinMaxCurve, ParticleSystemConfig } from '../core/types';
import type { BenchCase } from './cases';

/**
 * Compared by the numbers of every particle after every step in Play mode, not by pictures (docs/BENCH.md).
 * `fix-*` have no random numbers, so everything has to be the same; of `odds-*` every layer is one more sample of the same settings.
 */
export interface TapeCase extends BenchCase { /** How many layers at a time are samples of one thing; 0 if nothing is random. */ copies: number }

const COPIES = 150;
/** For numbers of particles that vary a lot from one sample to the next. */
const MANY = 900;
type Edit = (s: ParticleSystemConfig) => void;
const system = (name: string, ...edits: Edit[]): ParticleSystemConfig => {
  const s = defaultSystem(name);
  Object.assign(s.main, { startSpeed: constant(1), startLifetime: constant(1), startSize: constant(0.2), duration: 1, loop: true, useAutoRandomSeed: false, randomSeed: 1, maxParticles: 200 });
  s.transform = { position: { x: 0, y: 1, z: 0 }, rotation: { x: -70, y: 30, z: 0 }, scale: { x: 1, y: 1, z: 1 } };
  s.shape.enabled = false;
  s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [] };
  for (const e of edits) e(s);
  return s;
};
const rate = (v: number | MinMaxCurve): Edit => s => { s.emission.rateOverTime = typeof v === 'number' ? constant(v) : v; };
const main = (o: Partial<ParticleSystemConfig['main']>): Edit => s => { Object.assign(s.main, o); };
const burst = (...list: Partial<ParticleSystemConfig['emission']['bursts'][number]>[]): Edit => s => { s.emission.bursts = list.map(b => ({ ...defaultBurst(), count: constant(1), ...b })); };
const life = (v: number) => main({ startLifetime: constant(v) }), speed = (v: number) => main({ simulationSpeed: v }), duration = (v: number) => main({ duration: v }), once = main({ loop: false }), prewarm = main({ prewarm: true });

export function tapeCases(): TapeCase[] {
  const out: TapeCase[] = [];
  const add = (id: string, title: string, systems: ParticleSystemConfig[], copies = 0) => out.push({
    id, title, systems, copies, group: '逐格資料', steps: [1], camera: { position: { x: 0, y: 1, z: -8 }, target: { x: 0, y: 1, z: 0 } }, background: '#000000', random: copies > 0, play: false, prefab: '', move: { velocity: { x: 0, y: 0, z: 0 }, acceleration: { x: 0, y: 0, z: 0 } },
  } as TapeCase);
  const SPEEDS = [0.25, 0.7, 1, 1.37, 2, 3.3], LIVES = [0.13, 0.5, 1, 1.71];

  add('fix-rate', 'Rate over Time × 壽命', [2.3, 7, 10, 29, 60, 143].flatMap(r => LIVES.map(l => system(`Rate ${r} Life ${l}`, rate(r), life(l), duration(0.9)))));
  add('fix-rate-speed', 'Rate over Time × Simulation Speed', [3.7, 12, 60].flatMap(r => SPEEDS.map(v => system(`Rate ${r} Speed ${v}`, rate(r), speed(v), life(0.8), duration(1.3)))));
  add('fix-rate-once', 'Rate over Time，不循環', [7, 10, 33].flatMap(r => [0.5, 1, 1.45].flatMap(d => [0.7, 1, 2].map(v => system(`Rate ${r} Duration ${d} Speed ${v}`, once, rate(r), duration(d), speed(v), life(0.6))))));
  add('fix-rate-curve', 'Rate over Time 曲線', [1, 1.7].flatMap(v => [true, false].map(loop => system(`Speed ${v} ${loop}`, main({ loop }), rate(curve(linearKeys(0, 30))), speed(v), life(0.7)))));
  add('fix-burst', 'Burst 時間 × Simulation Speed', [0, 0.1, 0.213, 0.5, 0.9999].flatMap(time => SPEEDS.map(v => system(`Time ${time} Speed ${v}`, burst({ time, count: constant(3) }), speed(v), life(0.4)))));
  add('fix-burst-end', 'Burst 在循環結尾', [0.94, 0.965, 0.98, 0.99, 0.995].flatMap(time => [0.7, 1.1, 1.37, 1.63, 2.9].map(v => system(`Time ${time} Speed ${v}`, burst({ time }), speed(v), life(0.4)))));
  add('fix-burst-end-odd', 'Burst 在循環結尾，週期 0.61', [0.55, 0.58, 0.6].flatMap(time => [0.7, 1, 1.37, 2.9].map(v => system(`Time ${time} Speed ${v}`, burst({ time, cycleCount: 2, repeatInterval: 0.02 }), rate(17), duration(0.61), speed(v), life(0.4)))));
  add('fix-burst-cycles', 'Burst 重複', [2, 5, 0].flatMap(cycleCount => [0.01, 0.05, 0.1, 0.17].flatMap(repeatInterval => [1, 1.7].map(v => system(`Cycles ${cycleCount} Interval ${repeatInterval} Speed ${v}`, burst({ time: 0.12, cycleCount, repeatInterval }), speed(v), life(0.3))))));
  add('fix-burst-once', 'Burst，不循環', [0, 0.35, 1].flatMap(time => [0.5, 1, 2.6].map(v => system(`Time ${time} Speed ${v}`, once, burst({ time, count: constant(2) }, { time: 0.6, cycleCount: 3, repeatInterval: 0.13 }), speed(v), life(0.5)))));
  add('fix-delay', 'Start Delay', [0.1, 0.25, 0.5131, 1].flatMap(d => [0.6, 1, 2].flatMap(v => [true, false].map(loop => system(`Delay ${d} Speed ${v} ${loop}`, main({ startDelay: constant(d), loop }), rate(9), burst({ count: constant(2) }), speed(v), life(0.6))))));
  add('fix-prewarm', 'Prewarm × 壽命 × 週期', [0.5, 1, 2.2].flatMap(d => LIVES.flatMap(l => [6, 23].map(r => system(`Duration ${d} Life ${l} Rate ${r}`, prewarm, rate(r), life(l), duration(d))))));
  add('fix-prewarm-speed', 'Prewarm × Simulation Speed', SPEEDS.flatMap(v => [0.4, 1, 1.9].map(l => system(`Speed ${v} Life ${l}`, prewarm, rate(8), burst({ time: 0.31, count: constant(2) }), speed(v), life(l)))));
  add('fix-prewarm-burst', 'Prewarm，Burst', [0, 0.2, 0.77].flatMap(time => [0.6, 1, 2.3].flatMap(l => [1, 0].map(cycleCount => system(`Time ${time} Life ${l} Cycles ${cycleCount}`, prewarm, burst({ time, cycleCount, repeatInterval: 0.23 }), life(l))))));
  // Births right on a step, where the clock of prewarming decides.
  add('fix-prewarm-world-long', 'Prewarm，World，不同長度', [[9, 10, 8], [9, 10, 4], [9.5, 10, 8], [7, 10, 8], [8, 10, 8], [5, 5, 8], [6, 10, 12], [3, 5, 4], [4, 5, 10], [12, 5, 4], [10, 10, 8], [1, 1, 20], [2, 2, 12], [2.5, 5, 8]].map(([l, d, r]) => system(`Life ${l} Duration ${d} Rate ${r}`, prewarm, duration(d), rate(r), life(l), main({ simulationSpace: 'World' }))));
  // Gravity shows how long the steps are: far back in time they are longer.
  add('fix-prewarm-world-fall', 'Prewarm，World 與重力，長壽命', [[4, 10], [5, 10], [5.5, 10], [6, 10], [7, 10], [8, 10], [9, 10], [9.5, 10], [10, 10], [12, 5], [16, 5], [20, 10], [30, 10]].map(([l, d]) => system(`Life ${l} Duration ${d}`, prewarm, duration(d), rate(2), life(l), main({ startSpeed: constant(0), simulationSpace: 'World', gravityModifier: constant(0.1) }))));
  add('fix-prewarm-world-fall-more', 'Prewarm，World 與重力，步長的分界', [[5.01, 10, 1], [5.1, 10, 1], [5.21, 10, 1], [7.3, 5, 1], [10.001, 10, 1], [10.2, 10, 1], [10.5, 10, 1], [11, 10, 1], [11.5, 10, 1], [9, 10, 2], [4, 10, 2], [12, 10, 0.5], [50, 10, 1], [120, 10, 1]].map(([l, d, v]) => system(`Life ${l} Duration ${d} Speed ${v}`, prewarm, duration(d), rate(2), life(l), speed(v), main({ startSpeed: constant(0), simulationSpace: 'World', gravityModifier: constant(0.1) }))));
  add('fix-prewarm-long', 'Prewarm，長壽命', [[5, 10, 8], [5.01, 10, 8], [6, 10, 12], [7, 10, 8], [8, 10, 8], [9, 10, 8], [9, 10, 4], [9.5, 10, 8], [10, 10, 8], [10.001, 10, 8], [11, 10, 4], [12, 5, 4], [20, 10, 4], [50, 10, 2]].map(([l, d, r]) => system(`Life ${l} Duration ${d} Rate ${r}`, prewarm, duration(d), rate(r), life(l))));
  add('fix-prewarm-long-burst', 'Prewarm，長壽命，Burst', [true, false].flatMap(world => [[7, 5, 0.37, 1], [9, 5, 0, 3], [12, 5, 1.6, 1], [12, 4, 0.5, 4], [16, 10, 9.9, 2], [8, 3, 2.95, 1], [20, 1, 0, 1]].map(([l, d, time, cycleCount]) => system(`${world ? 'World' : 'Local'} Life ${l} Duration ${d} Time ${time}`, prewarm, duration(d), life(l), burst({ time, cycleCount, repeatInterval: 0.23, count: constant(3) }), main({ simulationSpace: world ? 'World' : 'Local' })))));
  add('fix-prewarm-long-speed', 'Prewarm，長壽命 × Simulation Speed', [true, false].flatMap(world => [0.5, 1.37, 3].flatMap(v => [7.3, 13].map(l => system(`${world ? 'World' : 'Local'} Speed ${v} Life ${l}`, prewarm, duration(4), life(l), rate(5), speed(v), main({ simulationSpace: world ? 'World' : 'Local' }))))));
  // Cycles that are over within one long step.
  add('fix-prewarm-long-cycles', 'Prewarm，長壽命，短週期', [true, false].flatMap(world => [1, 0.7, 0.5, 0.3, 1.5].flatMap(d => [true, false].map(rated => system(`${world ? 'World' : 'Local'} Duration ${d} ${rated ? 'Rate' : 'Burst'}`, prewarm, duration(d), life(12), ...(rated ? [rate(5)] : [burst({ time: 0.1, count: constant(2) })]), main({ simulationSpace: world ? 'World' : 'Local' }))))));
  add('fix-prewarm-world', 'Prewarm，World、重力與阻力', LIVES.flatMap(l => [1, 1.9].map(v => system(`Life ${l} Speed ${v}`, prewarm, rate(11), life(l), speed(v), main({ simulationSpace: 'World', gravityModifier: constant(0.4) }), s => { Object.assign(s.limitVelocityOverLifetime, { enabled: true, drag: constant(0.5), limit: constant(100) }); }))));
  add('fix-max', 'Max Particles', [1, 5, 12].flatMap(maxParticles => [1, 1.7].flatMap(v => [false, true].map(warm => system(`Max ${maxParticles} Speed ${v} ${warm}`, main({ maxParticles, prewarm: warm }), rate(31), burst({ time: 0.4, count: constant(6) }), speed(v), life(0.5))))));
  add('fix-max-zero', 'Max Particles 0', (['Disabled', 'PauseUntilReplaced', 'LoopUntilReplaced'] as const).flatMap(ringBufferMode => [false, true].map(warm => system(`${ringBufferMode} ${warm}`, main({ maxParticles: 0, ringBufferMode, prewarm: warm }), rate(31), burst({ time: 0.4, count: constant(6) }), life(0.5)))));
  add('fix-motion', '重力、力、速度模組、阻力', SPEEDS.flatMap(v => (['Local', 'World'] as const).map(simulationSpace => system(`Speed ${v} ${simulationSpace}`, rate(9), speed(v), main({ simulationSpace, gravityModifier: constant(0.3), startRotation: constant(20) }), s => {
    Object.assign(s.velocityOverLifetime, { enabled: true, x: curve(linearKeys(0, 1)), y: curve(linearKeys(1, 0)), z: curve(linearKeys(0, 0)) }); Object.assign(s.forceOverLifetime, { enabled: true, x: constant(1) });
    Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(90) }); Object.assign(s.sizeOverLifetime, { enabled: true, size: curve(linearKeys(1, 0.2)) });
  }))));

  // Numbers of particles at their edges: fractions, room for one, and moments that fall on a step.
  const PARTS = [0, 0.4, 0.5, 0.6, 1, 1.1, 1.5, 1.9, 2, 2.5, 2.67, 3, 3.5, 9.99], RINGS = ['Disabled', 'PauseUntilReplaced', 'LoopUntilReplaced'] as const;
  const same = (v: number): MinMaxCurve => ({ ...between(v, v), mode: 'TwoCurves', curveMultiplier: v, curveMin: linearKeys(1, 1), curveMax: linearKeys(1, 1) });
  add('fix-burst-parts', 'Burst Count 是小數', PARTS.flatMap(v => ([['Constant', constant(v)], ['Curve', curve(linearKeys(1, 1), v)], ['TwoConstants', between(v, v)], ['TwoCurves', same(v)]] as const).map(([mode, count]) => system(`Count ${v} ${mode}`, once, burst({ time: 0.1, count }), life(0.5)))));
  add('fix-burst-parts-curve', 'Burst Count 是斜的曲線', [2.67, 5, 9.3].flatMap(v => [0, 0.13, 0.5, 0.77].flatMap(time => [true, false].map(loop => system(`Curve ${v} Time ${time} ${loop}`, main({ loop }), burst({ time, count: curve(linearKeys(0.2, 1), v), cycleCount: 2, repeatInterval: 0.11 }), life(0.3))))));
  for (const type of ['Birth', 'Death'] as const) add(`fix-burst-parts-${type.toLowerCase()}`, `Sub Emitter ${type}，Burst Count 是小數`, PARTS.flatMap(v => [
    system(`Parent ${v}`, once, burst({ time: 0.1 }), life(0.5), s => { s.subEmitters = { enabled: true, items: [{ ...defaultSubEmitter(`Child ${v}`), type }] }; }), system(`Child ${v}`, once, burst({ count: constant(v) }), life(0.4), s => { s.depth = 1; })]));
  add('fix-ring', 'Ring Buffer × 上限 × Burst × 壽命', RINGS.flatMap(ringBufferMode => [1, 2, 5].flatMap(maxParticles => [1, 2, 3, 7].flatMap(n => [0.5, 2].map(l => system(`${ringBufferMode} Max ${maxParticles} Burst ${n} Life ${l}`, main({ ringBufferMode, maxParticles }), burst({ count: constant(n) }), life(l)))))));
  add('fix-ring-rate', 'Ring Buffer × Rate', RINGS.slice(1).flatMap(ringBufferMode => [1, 2, 5].flatMap(maxParticles => [3, 11].flatMap(r => [0.4, 2].map(l => system(`${ringBufferMode} Max ${maxParticles} Rate ${r} Life ${l}`, main({ ringBufferMode, maxParticles }), rate(r), life(l)))))));
  add('fix-prewarm-whole', 'Prewarm 整數個週期', [1, 2].flatMap(d => [1, 2, 4].flatMap(l => [3, 4, 5, 10].map(r => system(`Duration ${d} Life ${l} Rate ${r}`, prewarm, rate(r), life(l), duration(d))))));
  add('fix-prewarm-max', 'Prewarm、上限與 Burst', [1, 2, 10].flatMap(maxParticles => [0.5, 1, 2.5, 5].flatMap(l => [true, false].flatMap(warm => [1, 2, 3].map(n => system(`Max ${maxParticles} Life ${l} ${warm} Burst ${n}`, main({ maxParticles, prewarm: warm }), burst({ count: constant(n) }), life(l)))))));
  add('fix-prewarm-steps', 'Prewarm × 速度 × 壽命 × Rate', [0.8, 1, 1.25].flatMap(v => [0.6, 1.2, 1.7].flatMap(l => [3, 4, 7].flatMap(r => [true, false].map(warm => system(`Speed ${v} Life ${l} Rate ${r} ${warm}`, main({ prewarm: warm }), speed(v), rate(r), life(l)))))));
  add('fix-short', '短壽命與循環 Burst', [0.5, 1].flatMap(d => [0.1, 0.15, 0.2, 0.25, 0.35].flatMap(l => [0, 12, 20].map(r => system(`Duration ${d} Life ${l} Rate ${r}`, duration(d), rate(r), burst({}), life(l))))));

  // The same with one module more: some of them make Unity prewarm in small steps, or keep particles for longer.
  const KINDS: [string, ...Edit[]][] = [['Plain'], ['World', main({ simulationSpace: 'World' })], ['Gravity', main({ gravityModifier: constant(0.2) })], ['Speed 0', main({ startSpeed: constant(0) })], ['Life Curve', s => { s.main.startLifetime = curve(linearKeys(1, 1), s.main.startLifetime.constantMax); }],
    ['Life Two', s => { const v = s.main.startLifetime; if (v.mode === 'Constant') s.main.startLifetime = between(v.constantMax, v.constantMax); }], ['Velocity', s => { Object.assign(s.velocityOverLifetime, { enabled: true, x: curve(linearKeys(0, 1)), y: curve(linearKeys(1, 0)), z: curve(linearKeys(0, 0)) }); }], ['Limit', s => { Object.assign(s.limitVelocityOverLifetime, { enabled: true, limit: constant(0.5), dampen: 0.2 }); }],
    ['Force', s => { Object.assign(s.forceOverLifetime, { enabled: true, x: constant(1) }); }], ['Size', s => { Object.assign(s.sizeOverLifetime, { enabled: true, size: curve(linearKeys(1, 0.2)) }); }], ['Rotation', s => { Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(90) }); }],
    ['Trails', s => { s.trails.enabled = true; }], ['Trails stay', s => { s.trails.enabled = true; s.trails.dieWithParticles = false; }], ['Ribbon', s => { s.trails.enabled = true; s.trails.mode = 'Ribbon'; }], ['Mesh', s => { s.renderer.renderMode = 'Mesh'; s.renderer.mesh = 'builtin:Cube'; }]];
  const kind = (name: string): Edit => KINDS.find(k => k[0] === name)![1]!;
  const kinds = (id: string, title: string, ...edits: Edit[]) => add(id, title, KINDS.map(([name, ...more]) => system(name, ...edits, ...more)));
  kinds('fix-kinds-short', '各模組，短壽命與循環 Burst', duration(0.5), rate(12), burst({}), life(0.15));
  const far = (y: number): Edit => s => { s.trigger.colliders = [{ ...s.trigger.colliders[0], position: { x: 0, y, z: 0 } }]; }, when = (o: Partial<ParticleSystemConfig['trigger']>): Edit => s => { Object.assign(s.trigger, { enabled: true, inside: 'Ignore' }, o); }, up: Edit = s => { s.transform.rotation = { x: -90, y: 0, z: 0 }; };
  add('fix-trigger', 'Trigger 移除粒子的那一步', ([['Born inside', when({ inside: 'Kill' })], ['Born inside, still', when({ inside: 'Kill' }), main({ startSpeed: constant(0) })], ['Flies in', up, far(2), when({ inside: 'Kill' })], ['Enters', up, far(2), when({ enter: 'Kill' })], ['Born inside, enter', when({ enter: 'Kill' })], ['Leaves', up, when({ exit: 'Kill' })], ['Born outside', far(5), when({ outside: 'Kill' })], ['Flies out', up, when({ outside: 'Kill' })],
    ['Prewarm', up, far(2), when({ inside: 'Kill' }), main({ prewarm: true })], ['World', up, far(2), when({ inside: 'Kill' }), main({ simulationSpace: 'World' })], ['Fast', up, far(2), when({ inside: 'Kill' }), main({ startSpeed: constant(20) })]] as [string, ...Edit[]][]).map(([name, ...more]) => system(name, duration(1), rate(7), burst({}), ...more)));
  const lives: [string, MinMaxCurve][] = [[0.3, 0.5], [3, 0.05], [0.75, 0.2], [0.6, 0.25], [1.5, 0.1]].map(([m, v]) => [`Curve ${m} x ${v}`, curve(linearKeys(v, v), m)]);
  add('fix-short-more', '短壽命與循環 Burst，其他設定', ([...lives.map(([name, c]) => [name, main({ startLifetime: c })]), ['Two Curves', main({ startLifetime: { ...same(0.15) } })], ['Max 1000', main({ maxParticles: 1000 })], ['Collision', s => { s.collision.enabled = true; }], ['Death', s => { s.subEmitters = { enabled: true, items: [{ ...defaultSubEmitter('Nobody'), type: 'Death' }] }; }],
    ['By Speed', s => { s.lifetimeByEmitterSpeed.enabled = true; }], ['Inherit', s => { s.inheritVelocity.enabled = true; }], ['Custom', s => { s.customData.enabled = true; }], ['Sheet', s => { s.textureSheetAnimation.enabled = true; }], ['Delay 0', main({ startDelay: between(0, 0) })], ['Cycles 0', burst({ cycleCount: 0, repeatInterval: 0.5 })], ['Cycles 0 fast', burst({ cycleCount: 0, repeatInterval: 10 })],
    ['Life 0.1499', life(0.1499)], ['Life 0.1501', life(0.1501)], ['Trail short', s => { s.trails.enabled = true; s.trails.dieWithParticles = false; s.trails.lifetime = constant(0.1); }], ['Trail part', s => { s.trails.enabled = true; s.trails.dieWithParticles = false; s.trails.ratio = 0; }], ['Trail fine', s => { s.trails.enabled = true; s.trails.dieWithParticles = false; s.trails.minVertexDistance = 0.01; }],
    ['Trail still', main({ startSpeed: constant(0) }), s => { s.trails.enabled = true; s.trails.dieWithParticles = false; }], ['Trail World', main({ simulationSpace: 'World' }), s => { s.trails.enabled = true; s.trails.dieWithParticles = false; s.trails.minVertexDistance = 0.01; }], ['Ribbon stay', s => { s.trails.enabled = true; s.trails.mode = 'Ribbon'; s.trails.dieWithParticles = false; }]] as [string, ...Edit[]][]).map(([name, ...more]) => system(name, duration(0.5), rate(12), burst({}), life(0.15), ...more)));
  for (const [n, r, l] of [[1, 3, 1.2], [2, 4, 1.7], [3, 4, 2]]) for (const v of [0.8, 1]) kinds(`fix-kinds-prewarm-${n}-${v}`.replace('.', '-'), `各模組，Prewarm，速度 ${v}、Rate ${r}、壽命 ${l}`, prewarm, duration(n === 3 ? 2 : 1), speed(v), rate(r), life(l));

  const samples = (copies: number, id: string, title: string, ...edits: Edit[]) => add('odds-' + id, title, Array.from({ length: copies }, (_, i) => system(`Sample ${i}`, ...edits)), copies);
  const odds = (id: string, title: string, ...edits: Edit[]) => samples(COPIES, id, title, ...edits);
  odds('life', '隨機壽命', rate(8), main({ startLifetime: between(0.2, 0.8) }));
  odds('life-prewarm', '隨機壽命與 Prewarm', prewarm, rate(8), main({ startLifetime: between(0.2, 0.8) }));
  odds('life-prewarm-long', '隨機壽命長於週期，Prewarm', prewarm, rate(5), main({ startLifetime: between(0.5, 2.6) }));
  odds('life-fast', '隨機壽命，Simulation Speed 2.3', rate(8), speed(2.3), main({ startLifetime: between(0.2, 0.8) }));
  odds('life-shape', '隨機壽命，Shape 與其他隨機模組', rate(8), main({ startLifetime: between(0.2, 0.8), startSpeed: between(0.5, 3), startSize: between(0.1, 0.9), startRotation: between(-90, 180) }), s => {
    s.shape.enabled = true; Object.assign(s.shape, { shapeType: 'Cone', angle: 25, radius: 1, radiusThickness: 1 });
    Object.assign(s.velocityOverLifetime, { enabled: true, x: between(-1, 1), y: between(0, 2), z: between(0, 0) }); Object.assign(s.noise, { enabled: true, strength: between(0.5, 2), frequency: 0.7 });
  });
  for (const r of [3, 4, 5]) odds(`life-prewarm-whole-${r}`, `隨機壽命，Prewarm 整數個週期，Rate ${r}`, prewarm, duration(2), rate(r), main({ startLifetime: between(1, 2) }));
  for (const maxParticles of [1, 2, 10]) for (const [a, b] of [[5, 2.5], [2.5, 5]]) odds(`life-prewarm-max-${maxParticles}-${a}`.replace('.', '-'), `隨機壽命 ${a} 到 ${b}，Prewarm，上限 ${maxParticles}`, main({ prewarm: true, maxParticles, startLifetime: between(a, b) }), burst({ count: constant(2) }));
  odds('life-reversed', '隨機壽命，下限大於上限', rate(8), main({ startLifetime: between(0.8, 0.2) }));
  samples(MANY, 'burst-parts', 'Burst 隨機的小數數量', burst({ time: 0.1, count: between(0.5, 3.67) }), life(0.35));
  samples(MANY, 'burst-parts-one', 'Burst 隨機數量，不到 1 的範圍', burst({ time: 0.1, count: between(1.2, 1.9) }), life(0.35));
  for (const [id, title, count] of [['ints', '1 到 4', between(1, 4)], ['back', '4 到 1', between(4, 1)], ['curves', '兩條曲線 1 到 4', { ...same(1), curveMultiplier: 4, curveMin: linearKeys(0.25, 0.25), curveMax: linearKeys(1, 1) }], ['curves-parts', '兩條曲線 0.5 到 3.67', { ...same(1), curveMultiplier: 3.67, curveMin: linearKeys(0.5 / 3.67, 0.5 / 3.67), curveMax: linearKeys(1, 1) }]] as [string, string, MinMaxCurve][]) samples(MANY, `burst-${id}`, `Burst 隨機數量，${title}`, burst({ time: 0.1, count }), life(0.35));
  for (const [id, title, edit] of [['world', 'World', main({ simulationSpace: 'World', gravityModifier: constant(0.2) })], ['velocity', '速度模組', kind('Velocity')], ['limit', '速度上限', kind('Limit')], ['noise', 'Noise', s => { s.noise.enabled = true; }], ['trails', '拖尾', kind('Trails stay')]] as [string, string, Edit][]) odds(`life-prewarm-${id}`, `隨機壽命，Prewarm 整數個週期，${title}`, prewarm, duration(2), rate(4), main({ startLifetime: between(1, 2) }), edit);
  odds('rate', '隨機 Rate', rate(between(2, 30)), life(0.7));
  samples(MANY, 'burst', 'Burst 隨機數量與機率', burst({ time: 0.1, count: between(1, 9), probability: 0.6, cycleCount: 3, repeatInterval: 0.21 }), life(0.35));
  samples(MANY * 4, 'burst-prewarm', 'Burst 隨機數量，Prewarm', prewarm, burst({ time: 0.1, count: between(1, 9), probability: 0.6, cycleCount: 3, repeatInterval: 0.21 }), main({ startLifetime: between(0.2, 1.4) }));
  // Long lives, where a birth falls right on every 15th step.
  for (const [d, low, high, r] of [[10, 7, 9, 8], [10, 7, 9, 4], [10, 9, 9.5, 8], [5, 3, 5, 8], [10, 2, 6, 12]]) samples(30, `life-prewarm-long-${d}-${low}-${high}-${r}`, `隨機壽命 ${low} 到 ${high}，Prewarm，週期 ${d}，Rate ${r}`, duration(d), rate(r), main({ prewarm: true, maxParticles: 150, startLifetime: between(low, high) }));
  odds('delay', '隨機 Start Delay', main({ startDelay: between(0, 1), loop: false }), rate(12), life(0.5));
  odds('start', '隨機速度、大小、旋轉、顏色、重力', rate(9), main({ startSpeed: between(0.5, 3), startSize: between(0.1, 0.9), startRotation: between(-90, 180), gravityModifier: between(-0.3, 0.6), startColor: { ...defaultSystem('').main.startColor, mode: 'TwoColors', colorMin: { r: 1, g: 0.5, b: 0, a: 1 }, colorMax: { r: 0, g: 0.1, b: 0.8, a: 0.2 } } }));
  odds('start-curves', '隨機，兩條曲線之間', rate(9), s => { const two: MinMaxCurve = { ...between(0, 1), mode: 'TwoCurves', curveMultiplier: 1, curveMin: linearKeys(0.2, 0.5), curveMax: linearKeys(0.6, 1) }; Object.assign(s.main, { startLifetime: two, startSpeed: two, startSize: two }); });
  odds('modules', '隨機的模組數值', rate(9), s => {
    Object.assign(s.velocityOverLifetime, { enabled: true, x: between(-1, 1), y: between(0, 2), z: between(0, 0) }); Object.assign(s.rotationOverLifetime, { enabled: true, z: between(-90, 200) });
    Object.assign(s.sizeOverLifetime, { enabled: true, size: between(0.3, 2) });
  });
  odds('limit', '隨機的速度上限與阻力', rate(9), s => { s.main.startSpeed = between(1, 4); Object.assign(s.limitVelocityOverLifetime, { enabled: true, limit: between(0.5, 3), dampen: 0.2, drag: between(0, 2) }); });
  odds('cone', '圓錐體積', rate(9), s => { s.shape.enabled = true; Object.assign(s.shape, { shapeType: 'Cone', angle: 25, radius: 1, radiusThickness: 1 }); });
  odds('box', '盒子', rate(9), s => { s.shape.enabled = true; Object.assign(s.shape, { shapeType: 'Box' }); });
  odds('sphere', '球，厚度 0.3，方向隨機', rate(9), s => { s.shape.enabled = true; Object.assign(s.shape, { shapeType: 'Sphere', radius: 1, radiusThickness: 0.3, randomDirectionAmount: 0.4 }); });
  odds('noise', 'Noise', rate(9), s => { Object.assign(s.noise, { enabled: true, strength: between(0.5, 2), frequency: 0.7 }); });
  odds('few-prewarm', '少量粒子：隨機壽命、Prewarm、速度 1.5', prewarm, speed(1.5), rate(4), main({ startLifetime: between(0.4, 1), startSize: between(0.8, 1.2), startRotation: between(0, 360) }));
  return out;
}
