import { describe, expect, it } from 'vitest';
import { defaultSystem, emptyNode, makeEffect, parseEffect } from '../src/core/defaults';
import { moveNode, parentOf, placeAll, spaceOf, subtreeEnd } from '../src/core/hierarchy';
import { apply, mul, quatEuler, toEuler } from '../src/core/math';
import type { ParticleSystemConfig, Vec3 } from '../src/core/types';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const node = (name: string, depth: number, position = v(0, 0, 0), rotation = v(0, 0, 0), scale = v(1, 1, 1)): ParticleSystemConfig => {
  const n = emptyNode(name); n.depth = depth; n.transform = { position, rotation, scale }; return n;
};
const near = (a: Vec3, b: Vec3, digits = 3) => { for (const k of ['x', 'y', 'z'] as const) expect(a[k]).toBeCloseTo(b[k], digits); };
const outline = (n: ParticleSystemConfig[]) => n.map(x => '-'.repeat(x.depth) + x.name).join(' ');
const tree = () => [node('a', 0), node('b', 1), node('c', 2), node('d', 1), node('e', 0)];

describe('hierarchy', () => {
  it('finds parents and descendants', () => {
    const n = tree();
    expect(n.map((_, i) => parentOf(n, i))).toEqual([-1, 0, 1, 0, -1]);
    expect(n.map((_, i) => subtreeEnd(n, i))).toEqual([4, 3, 3, 4, 5]);
  });
  it('scales by each mode as measured in Unity', () => {
    // Parent scaled (2, 1, 0.5), child turned 40 degrees about y.
    const n = [node('p', 0, v(1, 0, 0), v(0, 0, 0), v(2, 1, 0.5)), node('c', 1, v(0, 1, 0), v(0, 40, 0))], at = v(1, 1.366, 4);
    const world = (mode: 'Hierarchy' | 'Local' | 'Shape') => { const c = defaultSystem(); c.transform = n[1].transform; c.main.scalingMode = mode; const p = placeAll(n)[1], s = spaceOf(c, p), w = apply(s.matrix, at); return { w: v(w.x + s.position.x, w.y + s.position.y, w.z + s.position.z), s }; };
    near(world('Hierarchy').w, v(7.674, 2.366, 1.211)); near(world('Hierarchy').s.size, v(1.38, 1, 1.12), 2);
    near(world('Local').w, v(4.337, 2.366, 2.421));
    near(world('Shape').s.shape, v(1.38, 1, 1.12), 2);
  });
  it('switches children off with their parent', () => {
    const n = tree(); n[1].active = false;
    expect(placeAll(n).map(p => p.active)).toEqual([true, false, false, true, true]);
  });
  it('moves a node with all below it', () => {
    const go = (from: number, to: number, depth: number) => { const n = tree(), at = moveNode(n, from, to, depth); return outline(n) + ' @' + at; };
    expect(go(1, 5, 1)).toBe('a -d e -b --c @3');
    expect(go(4, 0, 0)).toBe('e a -b --c -d @0');
    expect(go(1, 4, 0)).toBe('a -d b -c e @2');
    expect(go(3, 3, 2)).toBe('a -b --c --d e @3');
    expect(go(0, 2, 1)).toBe('a -b --c -d e @0'); // not into itself
  });
  it('keeps the place in the world when the parent changes', () => {
    const n = [node('p', 0, v(1, 2, 3), v(20, 50, -10), v(2, 2, 2)), node('c', 1, v(1, 0, -1), v(-30, 15, 70), v(1, 2, 3)), node('q', 0, v(-4, 0, 1), v(0, 90, 0), v(0.5, 0.5, 0.5))];
    const before = placeAll(n)[1], at = moveNode(n, 1, 3, 1), after = placeAll(n)[at];
    near(after.position, before.position); near(after.scale, before.scale);
    for (let i = 0; i < 9; i++) expect(after.matrix[i]).toBeCloseTo(before.matrix[i], 3);
  });
  it('turns a rotation back into angles', () => {
    for (const e of [v(10, 20, 30), v(-80, 170, -120), v(90, 35, 0), v(-90, 0, 0), v(0, 180, 0)]) {
      const q = quatEuler(e), r = quatEuler(toEuler(q));
      expect(Math.abs(mul([-q[0], -q[1], -q[2], q[3]], r)[3])).toBeCloseTo(1, 6);
    }
  });
  it('repairs what a file says about levels and layers, and reads files from before', () => {
    const e = makeEffect('x', tree()); e.systems[0].depth = 3; e.systems[1].depth = 9; e.sortingLayers = ['Far', 'Far', '', 'Default'];
    const back = parseEffect(JSON.stringify(e));
    expect(back.systems.map(s => s.depth)).toEqual([0, 1, 2, 1, 0]);
    expect(back.sortingLayers).toEqual(['Far', 'Default']);
    const old = JSON.parse(JSON.stringify(makeEffect('y', [defaultSystem()]))); old.version = 1; delete old.sortingLayers; delete old.systems[0].depth; delete old.systems[0].particles; delete old.systems[0].transform.scale;
    expect(parseEffect(JSON.stringify(old))).toEqual(makeEffect('y', [defaultSystem()]));
  });
});
