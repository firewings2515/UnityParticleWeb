import { between, constant, curve, defaultBurst, defaultSystem, linearKeys } from '../core/defaults';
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
  add('fix-prewarm-world', 'Prewarm，World、重力與阻力', LIVES.flatMap(l => [1, 1.9].map(v => system(`Life ${l} Speed ${v}`, prewarm, rate(11), life(l), speed(v), main({ simulationSpace: 'World', gravityModifier: constant(0.4) }), s => { Object.assign(s.limitVelocityOverLifetime, { enabled: true, drag: constant(0.5), limit: constant(100) }); }))));
  add('fix-max', 'Max Particles', [1, 5, 12].flatMap(maxParticles => [1, 1.7].flatMap(v => [false, true].map(warm => system(`Max ${maxParticles} Speed ${v} ${warm}`, main({ maxParticles, prewarm: warm }), rate(31), burst({ time: 0.4, count: constant(6) }), speed(v), life(0.5))))));
  add('fix-max-zero', 'Max Particles 0', (['Disabled', 'PauseUntilReplaced', 'LoopUntilReplaced'] as const).flatMap(ringBufferMode => [false, true].map(warm => system(`${ringBufferMode} ${warm}`, main({ maxParticles: 0, ringBufferMode, prewarm: warm }), rate(31), burst({ time: 0.4, count: constant(6) }), life(0.5)))));
  add('fix-motion', '重力、力、速度模組、阻力', SPEEDS.flatMap(v => (['Local', 'World'] as const).map(simulationSpace => system(`Speed ${v} ${simulationSpace}`, rate(9), speed(v), main({ simulationSpace, gravityModifier: constant(0.3), startRotation: constant(20) }), s => {
    Object.assign(s.velocityOverLifetime, { enabled: true, x: curve(linearKeys(0, 1)), y: curve(linearKeys(1, 0)), z: curve(linearKeys(0, 0)) }); Object.assign(s.forceOverLifetime, { enabled: true, x: constant(1) });
    Object.assign(s.rotationOverLifetime, { enabled: true, z: constant(90) }); Object.assign(s.sizeOverLifetime, { enabled: true, size: curve(linearKeys(1, 0.2)) });
  }))));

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
  odds('rate', '隨機 Rate', rate(between(2, 30)), life(0.7));
  samples(MANY, 'burst', 'Burst 隨機數量與機率', burst({ time: 0.1, count: between(1, 9), probability: 0.6, cycleCount: 3, repeatInterval: 0.21 }), life(0.35));
  samples(MANY, 'burst-prewarm', 'Burst 隨機數量，Prewarm', prewarm, burst({ time: 0.1, count: between(1, 9), probability: 0.6, cycleCount: 3, repeatInterval: 0.21 }), main({ startLifetime: between(0.2, 1.4) }));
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
