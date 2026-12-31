import { describe, expect, it } from 'vitest';
import { defaultSystem, parseEffect } from '../src/core/defaults';
import { placeAll, turnOf } from '../src/core/hierarchy';
import { rotate } from '../src/core/math';
import { meshIndex } from '../src/core/rng';
import { ParticleSim } from '../src/core/simulation';
import { spriteTable } from '../src/render/spriteTable';
import { images } from '../src/core/images';
import { constant, defaultSprite } from '../src/core/defaults';

const file = (s: ReturnType<typeof defaultSystem>) => JSON.stringify({ format: 'unity-particle-web', version: 9, name: 'x', systems: [s] });

describe('several meshes', () => {
  // Read from Unity 6000.3.31f1: seeds of particles, and Particle.GetMeshIndex.
  const seeds = [2352140035, 2245457621, 2137035225, 2033764668, 2173565068, 1687329054, 2426442471, 3802273460];
  it('gives every particle the one that Unity gives it', () => {
    const of = (n: number, w: number[] | null) => seeds.map(s => meshIndex(s, n, w)).join('');
    expect(of(2, null)).toBe('01010010'); expect(of(3, null)).toBe('01120100'); expect(of(4, null)).toBe('03030010');
    expect(of(3, [1, 1, 1])).toBe('20020120'); expect(of(4, [0.3, 1.3, 2.3, 3.3])).toBe('32231232');
    expect(of(1, null)).toBe('00000000');
  });
  it('are kept in the file, at most four of them', () => {
    const s = defaultSystem();
    Object.assign(s.renderer, { renderMode: 'Mesh', moreMeshes: ['builtin:Sphere', 'builtin:Quad', 'builtin:Cube', 'builtin:Plane'], meshDistribution: 'NonUniformRandom', meshWeightings: [2, -1, 0.5, 1] });
    const r = parseEffect(file(s)).systems[0].renderer;
    expect(r.moreMeshes).toEqual(['builtin:Sphere', 'builtin:Quad', 'builtin:Cube']);
    expect(r.meshWeightings).toEqual([2, 0, 0.5, 1]);
    expect(r.meshDistribution).toBe('NonUniformRandom');
    const old = JSON.parse(file(s)); for (const k of ['moreMeshes', 'meshDistribution', 'meshWeightings']) delete old.systems[0].renderer[k];
    expect(parseEffect(JSON.stringify(old)).systems[0].renderer).toMatchObject({ moreMeshes: [], meshDistribution: 'UniformRandom' });
  });
});

describe('the rotation as Unity keeps it', () => {
  const of = { x: 89.98021698, y: 0, z: 0 }, turn = { x: 0.7071068, y: 0, z: 0, w: 0.7071067 };
  const system = () => { const s = defaultSystem(); s.transform = { ...s.transform, rotation: { ...of }, exact: { of: { ...of }, turn: { ...turn } } }; return s; };
  it('wins over the angles, which are 0.02 degrees off next to 90', () => {
    const s = parseEffect(file(system())).systems[0];
    expect(Math.abs(rotate(placeAll([s])[0].rotation, { x: 0, y: 0, z: 200 }).z)).toBeLessThan(1e-3);
    delete s.transform.exact;
    expect(rotate(placeAll([s])[0].rotation, { x: 0, y: 0, z: 200 }).z).toBeCloseTo(0.069, 3);
  });
  it('no longer holds once somebody turns it', () => {
    const s = system(); s.transform.rotation.x = 90.001;
    expect(turnOf(s.transform)[0]).toBeCloseTo(Math.sin(45.0005 * Math.PI / 180), 9);
  });
  it('is left out where a file has none, or an empty one', () => {
    const s = system(); s.transform.exact!.turn = { x: 0, y: 0, z: 0, w: 0 };
    expect(parseEffect(file(s)).systems[0].transform.exact).toBeUndefined();
    expect(parseEffect(file(defaultSystem())).systems[0].transform.exact).toBeUndefined();
  });
});

describe('the axis that a mesh turns around', () => {
  const axes = (edit: (s: ReturnType<typeof defaultSystem>) => void) => {
    const s = defaultSystem(); s.renderer.renderMode = 'Mesh'; s.main.startSpeed = constant(1); s.emission.rateOverTime = constant(2000);
    Object.assign(s.shape, { shapeType: 'Cone', angle: 25, radius: 0.0001, radiusThickness: 1 }); edit(s);
    const sim = new ParticleSim(s, 7); sim.step();
    const d = sim['data'] as Float32Array, n = sim.count;
    return Array.from({ length: n }, (_, i) => { const o = i * (d.length / sim['seeds'].length), v = [d[o + 3], d[o + 4], d[o + 5]], l = Math.hypot(...v); return { ahead: Math.hypot(v[0], v[1]) / l, x: d[o + 29], y: d[o + 30], z: d[o + 31] }; });
  };
  it('goes across its way from a tenth on, and up below that', () => {
    const all = axes(() => {}), up = all.filter(a => a.x === 0 && a.y === 1);
    expect(up.length).toBeGreaterThan(0); expect(up.length).toBeLessThan(all.length);
    expect(Math.max(...up.map(a => a.ahead))).toBeLessThan(0.1001);
    expect(Math.min(...all.filter(a => !up.includes(a)).map(a => a.ahead))).toBeGreaterThan(0.0999);
  });
  it('goes by the place where the way is no help, and never by either from a rectangle', () => {
    expect(axes(s => { s.shape.radius = 4; s.shape.radiusThickness = 0.5; s.shape.angle = 1; }).some(a => a.x === 0 && a.y === 1)).toBe(false);
    expect(axes(s => { s.shape.shapeType = 'Rectangle'; }).every(a => a.x === 0 && a.y === 0 && a.z === 1)).toBe(true);
  });
});

it('a sprite with a tight outline shows the rectangle around it, down to parts of a pixel', () => {
  images.set('tight', { width: 256, height: 128, data: new Uint8ClampedArray(4) } as never);
  const t = defaultSystem().textureSheetAnimation;
  Object.assign(t, { enabled: true, sheetMode: 'Sprites', spriteSheet: 'tight', sprites: [{ ...defaultSprite(), x: 19.03, y: 39.03, width: 62.95, height: 62.95, pivot: { x: 0.2, y: 0.7 } }, { ...defaultSprite(), x: 149.08, y: 19.08, width: 92.85, height: 64.88 }] });
  const d = spriteTable(t, [256, 128])!.image.data as Float32Array;
  expect([...d.slice(0, 4)].map(v => +v.toFixed(5))).toEqual([19.03 / 256, 39.03 / 128, 62.95 / 256, 62.95 / 128].map(v => +v.toFixed(5)));
  // Measured on what Unity makes of these two: 1.475 × 1.0306 for the second.
  expect(d[12]).toBeCloseTo(1.475, 3); expect(d[13]).toBeCloseTo(1.0306, 3); expect(d[10]).toBeCloseTo(0.3, 5);
  images.delete('tight');
});
