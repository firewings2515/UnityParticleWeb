import { describe, expect, it } from 'vitest';
import { between, constant, curve, defaultBurst, defaultSubEmitter, defaultSystem, linearKeys } from '../src/core/defaults';
import { predictedBounds } from '../src/core/bounds';
import { placeAll, placeAlone } from '../src/core/hierarchy';
import { curl, noiseSlope } from '../src/core/noise';
import { ribbon, type Lines, type RibbonMesh } from '../src/core/trails';
import { makeBuffers, ParticleSim, RECORD } from '../src/core/simulation';
import type { MinMaxCurve, ParticleSystemConfig, SubEmitter } from '../src/core/types';

// One particle flying at 2 units a second for a second, as the probes in Unity 6000.3 had it. The numbers are Unity's.
type Edit = (s: ParticleSystemConfig) => void;
const system = (edit: Edit) => {
  const s = defaultSystem();
  s.transform.rotation.x = 0; s.shape.enabled = false;
  Object.assign(s.main, { loop: false, startSpeed: constant(2), startLifetime: constant(1), startSize: constant(1) });
  s.emission.rateOverTime = constant(0); s.emission.bursts = [{ ...defaultBurst(), count: constant(1) }];
  edit(s);
  return s;
};
const lin = (k: number): MinMaxCurve => curve(linearKeys(0, 1), k);
function run(steps: number, edit: Edit, move?: (step: number) => number) {
  const s = system(edit), sim = new ParticleSim(s, 5);
  for (let i = 1; i <= steps; i++) { if (move) { s.transform.position.x = move(i); sim.place = placeAlone(s); } sim.step(); }
  const b = makeBuffers(Math.max(1, sim.count));
  sim.write(b, { x: 0, y: 0, z: -10 });
  return { sim, n: sim.count, p: [...b.posBlend.slice(0, 3)], v: [...b.velocity.slice(0, 3)], size: b.misc[0], rot: b.misc[1] * 180 / Math.PI, xs: Array.from({ length: sim.count }, (_, i) => b.posBlend[i * 4]), red: b.color[0], life: () => sim };
}
const near = (a: number[], b: number[], digits = 4) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
const pose = (space: 'Local' | 'World'): Edit => s => { Object.assign(s.transform, { position: { x: 1, y: 2, z: 3 }, rotation: { x: 30, y: 50, z: 0 }, scale: { x: 2, y: 1, z: 3 } }); s.main.simulationSpace = space; };

describe('Velocity over Lifetime', () => {
  const vol = (s: ParticleSystemConfig, o: Partial<ParticleSystemConfig['velocityOverLifetime']>) => Object.assign(s.velocityOverLifetime, { enabled: true }, o);
  it('reads curves at the start of the step', () => near(run(30, s => vol(s, { x: lin(2), y: curve(linearKeys(1, 0), 4) })).p, [0.24167, 1.51667, 1]));
  it('scales world space too', () => {
    const go = (space: 'Local' | 'World') => run(30, s => { pose('World')(s); vol(s, { x: constant(1), y: constant(2), z: constant(3), space }); }).p;
    near(go('Local'), [5.67459, 0.11602, 5.61704]); near(go('World'), [2.66341, 2.5, 8.05667]);
  });
  it('orbits about z, then x, then y', () => near(run(1, s => { s.main.startSpeed = constant(0); vol(s, { orbitalX: constant(1), orbitalY: constant(2), orbitalZ: constant(3), orbitalOffsetX: constant(1), orbitalOffsetY: constant(0.5), orbitalOffsetZ: constant(0.2) }); }).p, [0.01981, -0.04594, 0.02344]));
  it('orbits, drifts off and falls at once', () => near(run(45, s => { s.main.startSpeed = constant(1); s.main.gravityModifier = constant(1); vol(s, { x: constant(1), orbitalY: constant(2), radial: constant(0.5), orbitalOffsetX: constant(1) }); }).p, [1.98087, -3.00232, 1.32606]));
  it('orbits in the space of the system in a world simulation', () => near(run(45, s => { pose('World')(s); s.main.startSpeed = constant(0); vol(s, { orbitalY: constant(2), radial: constant(0.5), orbitalOffsetX: constant(1) }); }).p, [4.89027, -0.05734, 3.90744]));
  it('multiplies everything by the speed modifier', () => near(run(30, s => { s.main.gravityModifier = constant(1); vol(s, { x: constant(1), speedModifier: constant(2) }); }).p, [1, -2.53425, 2]));
});

describe('Force over Lifetime', () => {
  const force = (s: ParticleSystemConfig, o: Partial<ParticleSystemConfig['forceOverLifetime']>) => Object.assign(s.forceOverLifetime, { enabled: true }, o);
  it('follows a curve', () => near(run(30, s => force(s, { x: lin(10) })).p, [0.2081, 0, 1]));
  it('turns with the system or not', () => {
    const go = (space: 'Local' | 'World') => run(30, s => { pose('World')(s); force(s, { x: constant(1), y: constant(2), z: constant(3), space }); }).p;
    near(go('Local'), [2.69963, 1.14247, 4.08893]); near(go('World'), [1.92175, 1.75833, 4.71917]);
  });
});

describe('Limit Velocity over Lifetime', () => {
  const limit = (s: ParticleSystemConfig, o: Partial<ParticleSystemConfig['limitVelocityOverLifetime']>) => Object.assign(s.limitVelocityOverLifetime, { enabled: true, multiplyDragByParticleSize: false, multiplyDragByParticleVelocity: false }, o);
  it('dampens at the same pace whatever the time step', () => { near(run(15, s => limit(s, { dampen: 0.1 })).v, [0, 0, 1.45375]); near(run(15, s => limit(s, { dampen: 0.5 })).v, [0, 0, 1.00552]); });
  it('holds back what other modules add', () => near(run(30, s => { limit(s, { dampen: 0.1 }); Object.assign(s.velocityOverLifetime, { enabled: true, x: constant(3) }); }).p, [0.94647, 0, 0.63098]));
  it('limits axes in either space', () => {
    const go = (sim: 'Local' | 'World', space: 'Local' | 'World') => run(30, s => { pose(sim)(s); limit(s, { separateAxes: true, limit: constant(0.2), limitY: constant(0.5), limitZ: constant(0.3), dampen: 0.2, space }); }).p;
    near(go('World', 'Local'), [1.24594, 1.69904, 3.17783]); near(go('World', 'World'), [1.25351, 1.68188, 3.2608]);
  });
  it('drags by size and speed', () => {
    near(run(30, s => limit(s, { limit: constant(100), drag: constant(1) })).p, [0, 0, 0.87083]);
    near(run(30, s => { s.main.startSize = constant(3); limit(s, { limit: constant(100), drag: constant(1), multiplyDragByParticleSize: true, multiplyDragByParticleVelocity: true }); }).p, [0, 0, 0.25868]);
    near(run(45, s => { Object.assign(s.sizeOverLifetime, { enabled: true, size: lin(3) }); limit(s, { limit: constant(100), drag: constant(1), multiplyDragByParticleSize: true }); }).v, [0, 0, 1.02578]);
  });
});

describe('modules by speed', () => {
  it('grow, turn and colour with the speed, falling included', () => {
    const r = run(15, s => {
      s.main.gravityModifier = constant(1);
      Object.assign(s.sizeBySpeed, { enabled: true, range: { min: 0, max: 4 } });
      Object.assign(s.rotationBySpeed, { enabled: true, z: lin(180 / Math.PI), range: { min: 0, max: 4 } });
    });
    expect(r.size).toBeCloseTo(0.79115, 4); expect(r.rot).toBeCloseTo(8.82343, 3);
  });
});

describe('a moving emitter', () => {
  const world: Edit = s => { s.main.simulationSpace = 'World'; };
  const pace = (kick: number) => (i: number) => i * 0.1 + kick * i * i;
  const none: Edit = s => { s.emission.bursts = []; };
  it('leaves particles by the distance, and shares the remainder with the rate over time', () => {
    const r = run(3, s => { world(s); none(s); s.emission.rateOverDistance = constant(25); s.emission.rateOverTime = constant(100); }, pace(0));
    near(r.xs, [0.1, 0.1933, 0.1533, 0.1133, 0.15, 0.2867, 0.2467, 0.2067, 0.3, 0.24], 3);
  });
  it('passes on its velocity', () => {
    const go = (mode: 'Initial' | 'Current', c: MinMaxCurve) => run(24, s => { world(s); s.emission.bursts[0].time = 0.02; Object.assign(s.inheritVelocity, { enabled: true, mode, curve: c }); }, pace(0.01)).p[0];
    near([go('Initial', constant(0.5)), go('Initial', lin(1)), go('Current', constant(0.5)), go('Current', lin(1))], [1.618, 0.6746, 4.148, 1.9228], 3);
  });
});

describe('Noise', () => {
  it('is the slope of Perlin noise', () => {
    // Against the difference quotient of its own sum: the slope of a 2D field has no curl of its own.
    const h = 1e-4;
    for (const [x, y, z] of [[0.3, 0.7, 0.2], [5.21, 9.9, 3.4]]) for (const d of [2, 3] as const) {
      const s = (a: number, b: number, c: number) => [...noiseSlope(d, a, b, c)];
      expect((s(x, y + h, z)[0] - s(x, y - h, z)[0]) / 2 / h).toBeCloseTo((s(x + h, y, z)[1] - s(x - h, y, z)[1]) / 2 / h, 3);
      if (d === 3) expect((s(x, y, z + h)[0] - s(x, y, z - h)[0]) / 2 / h).toBeCloseTo((s(x + h, y, z)[2] - s(x - h, y, z)[2]) / 2 / h, 3);
    }
  });
  it.each([['Low', 1.82, 2.694], ['Medium', 1.253, 4.17], ['High', 1.0115, 3.33]] as const)('is as strong as in Unity at %s quality, without sources', (q, spread, most) => {
    let sum = 0, max = 0, div = 0; const n = 20000, h = 1e-4;
    const at = (x: number, y: number, z: number) => { const o = { x: 0, y: 0, z: 0 }; curl(q, x, y, z, 0, o, 1); return o; };
    for (let i = 0; i < n; i++) {
      const x = i * 0.37 % 200, y = i * 0.73 % 190, z = i * 1.31 % 180, v = at(x, y, z);
      sum += v.x * v.x; max = Math.max(max, Math.abs(v.x));
      if (i < 200) div = Math.max(div, Math.abs((at(x + h, y, z).x - at(x - h, y, z).x + at(x, y + h, z).y - at(x, y - h, z).y + at(x, y, z + h).z - at(x, y, z - h).z) / 2 / h));
    }
    expect(Math.sqrt(sum / n) / spread).toBeCloseTo(1, 1); expect(max).toBeLessThan(most * 1.25); expect(div).toBeLessThan(1e-2);
  });
});

describe('Noise amounts', () => {
  it('grow and turn by half of the noise', () => {
    const go = (o: object) => run(1, s => { s.main.startSpeed = constant(0); Object.assign(s.noise, { enabled: true, quality: 'Low', frequency: 1, damping: false }, o); });
    // The probe had noise (-0.24569, -1.43965, -2.08026): size 0.96929 at 0.25, turned by -4.334 degrees at 250.
    const v = go({}).v;
    expect(go({ sizeAmount: constant(0.25) }).size).toBeCloseTo(1 + 0.25 * v[0] / 2, 5);
    expect(go({ rotationAmount: constant(250) }).rot).toBeCloseTo(v[2] / 2 * 250 / 60, 4);
  });
});

describe('bounds that Unity predicts', () => {
  it('reach as far as velocity and force carry', () => {
    const s = system(s => { s.main.startSpeed = constant(1); s.main.startLifetime = constant(2); Object.assign(s.velocityOverLifetime, { enabled: true, y: constant(1) }); Object.assign(s.forceOverLifetime, { enabled: true, x: between(-1, 2) }); });
    const b = predictedBounds(s, { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    near([b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z], [-2, 4, 0, 2, 0, 2]);
  });
});

describe('Trails', () => {
  /** Side of the strip at each point, twice its reach, seen from ten units in front. */
  const sides = (points: number[][], width = 1) => {
    const lines: Lines = { data: points.flatMap(([x, y, z = 0]) => [x, y, z, width, 1, 1, 1, 1, 0]), ends: [points.length], along: [] };
    const out: RibbonMesh = { position: new Float32Array(points.length * 6), color: new Float32Array(points.length * 8), uv: new Float32Array(points.length * 4), index: new Uint32Array(points.length * 6) };
    ribbon(lines, { at: { x: 0, y: 0, z: -10 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } }, 1, out);
    return points.map((_, i) => [0, 1].map(k => out.position[i * 6 + 3 + k] - out.position[i * 6 + k]));
  };
  const check = (points: number[][], unity: number[][], width = 1, digits = 2) => sides(points, width).forEach((d, i) => near(d, unity[i], digits));
  const bend = (l: number) => [[3, 4], [3, 4], [3, 3], [3, 2], [3, 1], [3, 0], [2, 0], [1, 0], [0, 0]].map(p => p.map(v => v * l));
  it('turn corners as Unity does', () => {
    check(bend(1), [[-1, 0], [-1, 0], [-1, 0], [-1, 0], [-1, 0.41406], [-0.56645, 0.84776], [-0.29169, 0.96157], [-0.19509, 0.98079], [-0.19509, 0.98079]]);
    check(bend(0.5), [[-1, 0], [-1, 0], [-1, 0], [-1, 0], [-0.92393, 0.38256], [-0.55557, 0.83147], [-0.29029, 0.95694], [-0.19509, 0.98079], [-0.19509, 0.98079]]);
    check(bend(0.7), [[-1, 0], [-1, 0], [-1, 0], [-1, 0], [-0.97013, 0.40169], [-0.56645, 0.84776], [-0.29169, 0.96157], [-0.19509, 0.98079], [-0.19509, 0.98079]]);
    check(bend(1.4), [[-1, 0], [-1, 0], [-1, 0], [-1, 0], [-1, 0.20313], [-0.73333, 0.8275], [-0.18426, 0.98798], [-0.08149, 0.99668], [-0.03613, 0.99935]]);
    check(bend(2.5), [[-1, 0], [-1, 0], [-1, 0], [-1, 0], [-1, 0], [-1, 1], [0, 1], [0, 1], [0, 1]]);
    check(bend(1), [[-0.25, 0], [-0.25, 0], [-0.25, 0], [-0.25, 0], [-0.25, 0], [-0.25, 0.25], [0, 0.25], [0, 0.25], [0, 0.25]], 0.25);
  });
  it('turn in a zigzag, with uneven segments and in depth', () => {
    check([[3, 2], [3, 2], [2, 2], [2, 1], [1, 1], [1, 0], [0, 0]], [[0, 1], [-0.38268, 0.92388], [-0.55557, 0.83147], [-0.66294, 0.80779], [-0.69231, 0.76384], [-0.4714, 0.88192], [-0.4714, 0.88192]]);
    check([[5, 4], [5, 4], [5, 2], [5, 1], [5, 0], [2, 0], [1, 0], [0, 0]], [[-1, 0], [-1, 0], [-1, 0], [-1, 0], [-1, 1], [0, 1], [0, 1], [0, 1]]);
    check([[1.5, 2], [1.5, 1.5], [1.5, 0], [0, 0]], [[-1, 0], [-0.98681, 0.1619], [-0.70711, 0.70711], [-0.31623, 0.94868]]);
    check([[2, 0, 3], [2, 0, 3], [1, 0, 2], [0, 0, 2], [0, 0, 1], [0, 0, 0]], [[0, 1], [0, 1], [0.55585, 0.83128], [1.03997, 0.10225], [0.98076, -0.1952], [0.98076, -0.1952]]);
  });
  it('smooth a gentle curve', () => check([[0.8, -0.40875], [0.76667, -0.37605], [0.6, -0.233], [0.4, -0.10628], [0.2, -0.02861], [0, 0]],
    [[0.67618, 0.73674], [0.66313, 0.7485], [0.5504, 0.8349], [0.40734, 0.91327], [0.32126, 0.94699], [0.32126, 0.94699]].map(([x, y]) => [-x, y].map((v, k) => k ? v : -v)), 1, 2));
  const line = (steps: number, edit: Edit) => { const { sim } = run(steps, s => { s.trails.enabled = true; edit(s); }), l: Lines = { data: [], ends: [], along: [] }; sim.lines(l); return Array.from({ length: l.data.length / 9 }, (_, i) => l.data.slice(i * 9, i * 9 + 9)); };
  it('records points by distance and cuts the tail by time', () => {
    near(line(45, s => { s.trails.minVertexDistance = 0.21; }).map(p => p[2]), [1.5, 1.4, 1.16667, 0.93333, 0.7, 0.46667, 0.23333, 0]);
    near(line(40, s => { s.trails.lifetime = constant(0.237); s.trails.minVertexDistance = 0.21; }).map(p => p[2]), [1.33333, 1.16667, 0.93333, 0.85933]);
    near(line(22, s => { s.main.startLifetime = constant(0.25); s.trails.dieWithParticles = false; s.trails.minVertexDistance = 0.21; }).map(p => p[2]), [0.5, 0.46667, 0.23333]);
    expect(line(22, s => { s.main.startLifetime = constant(0.25); })).toEqual([]);
  });
  it('is as wide as the scale of all three axes makes it', () => near([line(24, s => { s.transform.scale = { x: 2, y: 3, z: 0.5 }; })[0][3]], [1.44225]));
  it('strings particles into ribbons in turns', () => {
    const l = line(36, s => { s.emission.bursts = []; s.emission.rateOverTime = constant(10); Object.assign(s.trails, { mode: 'Ribbon', ribbonCount: 2 }); });
    near(l.map(p => p[2]), [1, 0.6, 0.2, 0.8, 0.4, 0], 3); near(l.map(p => p[8]), [0, 0.5, 1, 0, 0.5, 1], 3);
  });
});

describe('Collision', () => {
  const hit = (steps: number, rotation: { x: number; y: number; z: number }, at: number, edit: Edit) => run(steps, s => { s.main.startSize = constant(0.2); s.main.startLifetime = constant(2); Object.assign(s.collision, { enabled: true, planes: [{ position: { x: 0, y: 0, z: at }, rotation }] }); edit(s); });
  it('bounces where the edge of the particle touches', () => {
    const back = { x: -90, y: 0, z: 0 }, slant = { x: -45, y: 0, z: 0 };
    const a = hit(9, back, 0.35, s => { s.collision.bounce = constant(0.5); }); near([a.p[2], a.v[2]], [0.225, -1]);
    const b = hit(9, slant, 0.35, s => { Object.assign(s.collision, { bounce: constant(0.5), dampen: constant(0.3), radiusScale: 0.5 }); }); near([...b.p, ...b.v], [0, 0.01087, 0.28291, 0, 1.05, 0.35]);
    const c = hit(1, back, -0.05, () => {}); near([c.p[2], c.v[2]], [-0.33333, -2]);
    const d = hit(9, back, 0.35, s => { s.collision.bounce = constant(0.5); Object.assign(s.velocityOverLifetime, { enabled: true, x: constant(1), z: constant(1) }); }); near([...d.p, ...d.v], [0.15, 0, 0.15, 1, 0, -1.5]);
    expect(hit(8, back, 0.35, s => { s.collision.maxKillSpeed = 1.5; }).n).toBe(1); expect(hit(9, back, 0.35, s => { s.collision.maxKillSpeed = 1.5; }).n).toBe(0);
  });
  it('comes to rest under gravity', () => near([hit(60, { x: 0, y: 0, z: 0 }, 0, s => { s.collision.planes[0].position.y = -0.4; s.main.gravityModifier = constant(1); s.main.startSpeed = constant(0); s.collision.bounce = constant(0.3); }).p[1]], [-0.29952]));
});

describe('Sub Emitters', () => {
  /** What the second system has after `steps`, fed by the first. */
  const fed = (steps: number, item: Partial<SubEmitter>, parent: Edit, child: Edit) => {
    const nodes = [system(s => { s.main.startLifetime = constant(2); s.subEmitters = { enabled: true, items: [{ ...defaultSubEmitter('Child'), ...item }] }; parent(s); }), system(s => { s.name = 'Child'; s.depth = 1; Object.assign(s.main, { startSpeed: constant(1), startLifetime: constant(3) }); child(s); })];
    const places = placeAll(nodes), sims = nodes.map((s, i) => new ParticleSim(s, 5, places[i]));
    expect(ParticleSim.link(nodes, sims)).toBe(true);
    ParticleSim.seek(sims, steps / 60);
    const c = sims[1], b = makeBuffers(Math.max(1, c.count));
    c.write(b, { x: 0, y: 0, z: -10 });
    return { sims, p: Array.from({ length: c.count }, (_, i) => [...b.posBlend.slice(i * 4, i * 4 + 3)]), v: Array.from({ length: c.count }, (_, i) => [...b.velocity.slice(i * 3, i * 3 + 3)]) };
  };
  it('emit where a particle dies, a step further on', () => near(fed(13, { type: 'Death' }, s => { s.main.startLifetime = constant(0.2); }, () => {}).p.flat(), [0, 0, 0.41667]));
  it('emit nothing of their own', () => expect(fed(5, { type: 'Death' }, () => {}, s => { s.emission.rateOverTime = constant(50); }).p).toEqual([]));
  it('time bursts from the birth of each particle, after the delay', () => {
    const r = fed(24, {}, () => {}, s => { s.main.startDelay = constant(0.1); s.main.duration = 0.4; s.emission.bursts = [{ ...defaultBurst(), time: 0.05, count: constant(1), cycleCount: 3, repeatInterval: 0.13 }]; });
    near(r.p.map(p => p[2]), [0.55, 0.66667]);
  });
  it('face where the particle goes', () => {
    const at = (velocity: [number, number, number], rotation: number[], scale: number[]) => {
      const r = fed(1, {}, s => {
        s.main.startSpeed = constant(0); s.main.scalingMode = 'Hierarchy';
        Object.assign(s.velocityOverLifetime, { enabled: true, space: 'World', x: constant(velocity[0]), y: constant(velocity[1]), z: constant(velocity[2]) });
        Object.assign(s.transform, { rotation: { x: rotation[0], y: rotation[1], z: rotation[2] }, scale: { x: 1.5, y: 0.7, z: 1.2 } });
      }, s => {
        Object.assign(s.main, { simulationSpace: 'World', scalingMode: 'Hierarchy' }); Object.assign(s.shape, { enabled: true, shapeType: 'SingleSidedEdge', radius: 1, radiusMode: 'BurstSpread' });
        s.emission.bursts[0].count = constant(2);
        Object.assign(s.transform, { rotation: { x: 20, y: 30, z: 40 }, scale: { x: scale[0], y: scale[1], z: scale[2] } });
      });
      return [...r.v[0], ...r.p[0].map((x, k) => Math.abs(r.p[1][k] - x) / 2)];
    };
    near(at([1, 1, 1], [0, 0, 0], [1, 1, 1]), [-0.11399, 0.16773, 0.97439, 0.59169, 1.01167, 0.24337]);
    near(at([0, 0, 0], [0, 0, 0], [1, 1, 1]), [-0.42366, 0.71644, 0.5457, 0.92568, 0.72301, 0.23058]);
    near(at([1, 0, 1], [20, 90, 50], [1, 2, 0.5]), [1.88456, 0.20072, -0.6086, 0.00144, 1.13808, 0.3709]);
  });
  it('take after the particle as asked', () => {
    const r = fed(6, { inheritSize: true, inheritLifetime: true }, s => { s.main.startSize = constant(3); s.main.startLifetime = constant(0.5); }, s => { s.main.startSize = constant(0.5); s.main.startLifetime = constant(2); });
    const b = makeBuffers(1); r.sims[1].write(b, { x: 0, y: 0, z: -10 });
    expect(b.misc[0]).toBeCloseTo(1.5);
  });
});

describe('what vertex streams get to know', () => {
  const noisy: Edit = s => { s.main.startSpeed = constant(0); s.main.startLifetime = constant(5); Object.assign(s.noise, { enabled: true, strength: constant(1), frequency: 0.5, positionAmount: constant(0) }); };
  const look = (steps: number, edit: Edit) => { const { sim, n } = run(steps, s => { noisy(s); edit(s); }), out = new Float32Array(n * RECORD); sim.records(out, false); return Array.from({ length: n }, (_, i) => ({ age: out[i * RECORD + 22] * 5, sum: out[i * RECORD + 8], push: out[i * RECORD + 12] })); };
  it('starts to sum up the noise after the step that brought the first particles', () => {
    expect(look(1, () => {})[0]).toMatchObject({ sum: 0, push: 0 });
    const [p] = look(3, () => {});
    expect(p.push).not.toBe(0); expect(p.sum).toBeCloseTo(p.push / 30, 5);
  });
  it('counts the part of a step that later ones have lived', () => {
    const [first, second] = look(3, s => { s.emission.bursts = []; s.emission.rateOverTime = constant(50); });
    expect(first.age).toBeCloseTo(0.03, 5); expect(first.sum).toBeCloseTo(first.push / 60, 5);
    expect(second.age).toBeCloseTo(0.01, 5); expect(second.sum).toBeCloseTo(second.push * 0.01, 5);
  });
});

describe('dead particles whose trails live on', () => {
  const tail: Edit = s => { s.main.startLifetime = constant(0.2); Object.assign(s.trails, { enabled: true, dieWithParticles: false, lifetime: constant(1), minVertexDistance: 0.1 }); };
  it('counts them, standing still and not drawn, until the trail is gone', () => {
    const at = (steps: number) => { const r = run(steps, tail); r.sim.write({ ...makeBuffers(4), bytes: true }, { x: 0, y: 0, z: -10 }); return { n: r.n, drawn: r.sim.drawn, speed: Math.hypot(...r.v) }; };
    expect(at(10)).toMatchObject({ n: 1, drawn: 1 }); expect(at(10).speed).toBeCloseTo(2, 4);
    expect(at(16)).toEqual({ n: 1, drawn: 0, speed: 0 });
    expect(at(60).n).toBe(0);
  });
  it('gives them a place among Max Particles', () => {
    const count = (die: boolean) => run(20, s => { tail(s); s.trails.dieWithParticles = die; s.main.maxParticles = 1; s.emission.bursts.push({ ...defaultBurst(), time: 0.25, count: constant(1) }); }).v;
    expect(Math.hypot(...count(true))).toBeCloseTo(2, 4); expect(Math.hypot(...count(false))).toBe(0);
  });
});
