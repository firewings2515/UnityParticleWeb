import { afterEach, describe, expect, it } from 'vitest';
import { constant, curve, defaultCollider, defaultField, defaultSystem, linearKeys, parseEffect } from '../src/core/defaults';
import { push } from '../src/core/forceField';
import { images, pixelAt } from '../src/core/images';
import { getMesh, meshSize, parseObj } from '../src/core/meshes';
import { Rng } from '../src/core/rng';
import { sampleShape } from '../src/core/shape';
import { touches } from '../src/core/trigger';
import type { ForceField, ParticleSystemConfig, TriggerCollider, Vec3 } from '../src/core/types';

const xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const near = (a: Vec3, b: number[], digits = 4) => [a.x, a.y, a.z].forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
const obj = (text: string) => `data:model/obj;name=T%20x;base64,${btoa(text)}`;

// Numbers measured in Unity 6000.3: what a sphere field of radius 1 at the origin adds to a velocity in 1/60 s.
describe('Force fields', () => {
  const A = xyz(0.5, 0, 0), B = xyz(0.3, 0.4, 0.2), up = xyz(0.5, 1, 2);
  const change = (o: Partial<ForceField>, p: Vec3, v = xyz(0, 0, 0), power = 1, dt = 1 / 60) => {
    const w = push({ ...defaultField(), position: xyz(0, 0, 0), endRange: 1, gravity: constant(0), ...o }, p, v, 1, power, dt, null, () => 0.5);
    return xyz(w.x - v.x, w.y - v.y, w.z - v.z);
  };
  const turn = { rotationSpeed: constant(2), rotationAttraction: constant(0.5) };
  it('pulls by the direction alone, not by the distance', () => { near(change({ gravity: constant(1) }, A), [-0.5, 0, 0]); near(change({ gravity: constant(1) }, B), [-0.27854, -0.37139, -0.1857]); });
  it('reads curves by how far out the particle is', () => near(change({ directionX: curve(linearKeys(0, 1), 1), startRange: 0.3, endRange: 1.5 }, B), [0.00331, 0, 0]));
  it('pushes away inside the focus', () => near(change({ gravity: constant(1), gravityFocus: 0.8 }, A), [0.5, 0, 0]));
  it('turns', () => { near(change(turn, B, up), [0.15235, -0.25, -0.91603]); near(change(turn, A, up, 2), [-0.25, -0.5, -3]); });
  it('drags by the area and the square of the speed', () => near(change({ drag: constant(0.5) }, A, up), [-0.0075, -0.015, -0.02999]));
  it('applies direction, gravity, rotation and drag one after the other', () => {
    near(change({ directionX: constant(10), ...turn }, A, up), [0, -0.25, -1]);
    near(change({ ...turn, drag: constant(5), multiplyDragByParticleSize: false, multiplyDragByParticleVelocity: false }, A, up), [-0.14895, -0.29789, -1.06386]);
  });
  it('ends at the edge of its shape', () => {
    for (const [shape, p, inside] of [['Sphere', xyz(0, 0.9, 0), true], ['Hemisphere', xyz(0, -0.1, 0), false], ['Cylinder', xyz(0, 0.6, 0), false], ['Box', xyz(0.9, 0.9, 0.9), true]] as const) expect(change({ shape, directionX: constant(1) }, p).x > 0).toBe(inside);
  });
});

describe('Triggers', () => {
  const hit = (c: Partial<TriggerCollider>, a: Vec3, b = a, r = 0.1) => touches({ ...defaultCollider(), position: xyz(0, 0, 0), ...c }, a, b, r);
  it('rounds the corners of a box', () => {
    expect(hit({ shape: 'Box' }, xyz(0.5, 0.57, 0.57))).toBe(true); expect(hit({ shape: 'Box' }, xyz(0.5, 0.59, 0.59))).toBe(false);
    expect(hit({ shape: 'Box', rotation: xyz(0, 45, 0) }, xyz(0.8, 0, 0))).toBe(true); expect(hit({ shape: 'Box', rotation: xyz(0, 45, 0) }, xyz(0.85, 0, 0))).toBe(false);
  });
  it('gives a sphere its largest scale', () => { expect(hit({ scale: xyz(1, 2, 1) }, xyz(1.05, 0, 0))).toBe(true); expect(hit({ scale: xyz(1, 2, 1) }, xyz(1.15, 0, 0))).toBe(false); });
  it('notices what flies through in one step', () => { expect(hit({}, xyz(-5, 0.55, 0), xyz(9, 0.55, 0))).toBe(true); expect(hit({}, xyz(-5, 0.65, 0), xyz(9, 0.65, 0))).toBe(false); });
});

describe('Shape from a mesh or texture', () => {
  afterEach(() => images.clear());
  const shape = (o: Partial<ParticleSystemConfig['shape']>) => ({ ...defaultSystem().shape, ...o });
  // Mirrored in x on the way in, so the corners are given the other way round.
  const TRI = obj('v 0 0 0\nv -2 0 0\nv 0 2 0\nvn -0.6 0.8 0\nf 1//1 2//1 3//1');
  it('takes the vertices in turn, and turns the direction with the scale', () => {
    const s = shape({ shapeType: 'Mesh', mesh: TRI, meshSpawnMode: 'PingPong', normalOffset: 1, scale: xyz(2, 3, 4) }), at = (vertex: number) => sampleShape(s, new Rng(1), { index: 0, of: 1, arc: 0, radius: 0, vertex })!;
    expect([0, 1, 2, 3, 4, 5, 6].map((k) => Math.round(at(k).pos.x * 10) / 10)).toEqual([1.2, 5.2, 1.2, 1.2, 5.2, 1.2, 1.2]);
    near(at(1).pos, [5.2, 2.4, 0]); near(at(1).dir, [0.44721, 0.89443, 0]);
  });
  it('stays on the triangle', () => {
    const s = shape({ shapeType: 'Mesh', mesh: TRI, meshShapeType: 'Triangle' }), rng = new Rng(3);
    for (let i = 0; i < 200; i++) { const { pos: p } = sampleShape(s, rng)!; expect(p.x >= 0 && p.y >= 0 && p.x + p.y <= 2.00001 && p.z === 0).toBe(true); }
  });
  it('reads the texture from the bottom left and clips', () => {
    // Top: red, green. Bottom: blue, clear.
    images.set('t', { width: 2, height: 2, data: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0]) });
    expect(pixelAt(images.get('t')!, 0.1, 0.1, false)).toEqual([0, 0, 1, 1]);
    expect(pixelAt(images.get('t')!, 0.5, 0.75, true)[0]).toBeCloseTo(0.5);
    const s = shape({ shapeType: 'Rectangle', texture: 't', textureClipThreshold: 0.5 }), rng = new Rng(4);
    let clipped = 0;
    for (let i = 0; i < 400; i++) {
      const p = sampleShape(s, rng);
      if (!p) clipped++; else expect(p.color).toEqual(p.pos.y > 0 ? (p.pos.x > 0 ? [0, 1, 0, 1] : [1, 0, 0, 1]) : [0, 0, 1, 1]);
    }
    expect(clipped).toBeGreaterThan(70); expect(clipped).toBeLessThan(130);
  });
});

describe('OBJ files', () => {
  it('reads faces of any size, negative numbers and missing normals', () => {
    const m = parseObj('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf -4 -3 -2 -1\n', 'x');
    expect(m.triangles.length).toBe(6); expect(meshSize(m).areas.at(-1)).toBeCloseTo(1); expect(m.normals.slice(0, 3).map(Math.abs)).toEqual([0, 0, 1]);
  });
  it('says what is wrong', () => { for (const t of ['', 'v 0 0', 'v 0 0 0\nf 1 2 3', 'v a b c']) expect(() => parseObj(t, 'x')).toThrow(); });
  it('keeps a mesh in the file, and nothing that is not one', () => {
    const file = (mesh: string) => { const s = defaultSystem(); s.renderer.mesh = mesh; return parseEffect(JSON.stringify({ format: 'unity-particle-web', version: 1, name: 'x', systems: [s] })).systems[0].renderer.mesh; };
    const ref = obj('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3');
    expect(getMesh(ref).triangles.length).toBe(3);
    expect(file(ref)).toBe(ref); expect(file('https://example.com/a.obj')).toBe('builtin:Cube'); expect(file('builtin:Nope')).toBe('builtin:Cube');
  });
  it('keeps the shapes of fields and colliders apart', () => {
    const s = parseEffect(JSON.stringify({ format: 'unity-particle-web', version: 1, systems: [{ externalForces: { fields: [{ shape: 'Cylinder' }, { shape: 'Capsule' }] }, trigger: { colliders: [{ shape: 'Capsule' }, { shape: 'Cylinder' }] } }] })).systems[0];
    expect(s.externalForces.fields.map((f) => f.shape)).toEqual(['Cylinder', 'Sphere']); expect(s.trigger.colliders.map((c) => c.shape)).toEqual(['Capsule', 'Sphere']);
  });
});
