import { describe, expect, it } from 'vitest';
import { PixelFxPlayer } from '../src/pixelfx/player';
import { defaultSystem, makeEffect, parseEffect } from '../src/core/defaults';
import { makeBuffers, ParticleSim } from '../src/core/simulation';
import { applyEffect, effectSystem } from '../src/pixelfx/library';
import { layoutSheet, packSheet } from '../src/pixelfx/sheet';
import { parseTextureMeta, spritePlacement, type FxAsset, type Hit, type PlayerSettings } from '../src/pixelfx/unityAsset';

const settings = (o: Partial<PlayerSettings> = {}): PlayerSettings => ({
  playOnEnable: true, loopMode: 'Auto', speed: 1, repeatDelay: 0, whenFinished: 'Hide', hitStop: false,
  hueShift: 0, intensity: 1, color: [1, 1, 1, 1], flipX: false, flipY: false, ...o,
});
const hit = (time: number, freeze = 0): Hit => ({ time, freeze, shake: 0, amplitude: 0, push: 0 });
const make = (loop: boolean, o: Partial<PlayerSettings> = {}, hits: Hit[] = [], seen: number[] = []) => {
  const p = new PixelFxPlayer({ frames: { length: 10 }, frameRate: 10, loop, hits }, settings(o), h => seen.push(h.time));
  p.play();
  return p;
};

describe('PixelFxPlayer', () => {
  it('ends a one-shot on its last frame and hides it', () => {
    const p = make(false);
    p.tick(0.55);
    expect(p.frame).toBe(5);
    p.tick(0.5);
    expect([p.frame, p.playing, p.visible]).toEqual([9, false, false]);
  });
  it('wraps a loop and raises its hits again', () => {
    const seen: number[] = [], p = make(true, {}, [hit(0.1)], seen);
    p.tick(1.25);
    expect(p.frame).toBe(2);
    expect(seen).toEqual([0.1, 0.1]);
  });
  it('holds still for the freeze of a hit, then carries the rest over', () => {
    const p = make(false, { hitStop: true }, [hit(0.3, 0.2)]);
    p.tick(0.35);
    expect([p.frame, p.frozen]).toEqual([3, true]);
    p.tick(0.1);
    expect(p.frame).toBe(3);
    p.tick(0.25);
    expect([p.frame, p.frozen]).toEqual([4, false]);
  });
  it('rests between plays of a repeated one-shot', () => {
    const p = make(false, { loopMode: 'Loop', repeatDelay: 0.5 });
    p.tick(1);
    expect(p.frame).toBe(-1);
    p.tick(0.65);
    expect(p.frame).toBe(1);
  });
  it('applies speed and pause only through update', () => {
    const p = make(true, { speed: 2 });
    p.update(0.15);
    expect(p.frame).toBe(3);
    p.paused = true;
    p.update(1);
    expect(p.frame).toBe(3);
  });
});

it('keeps 64-bit sprite IDs exact and places a sprite from its pivot', () => {
  const meta = `guid: abc\n  spritePixelsToUnits: 16\n  spriteSheet:\n    sprites:\n    - serializedVersion: 2\n      name: a\n      rect:\n        serializedVersion: 2\n        x: 211\n        y: 45\n        width: 28\n        height: 28\n      pivot: {x: 0.5, y: -0.35714287}\n      internalID: 3642838971640089648\n    nameFileIdTable:\n      a: 1\n`;
  const s = parseTextureMeta(meta, 'p.png').sprites.get('3642838971640089648')!;
  const at = spritePlacement({ origin: [144, 150] }, s);
  expect([at.x, Math.round(at.y)]).toEqual([130, 112]);
});

describe('PixelFX as a particle system', () => {
  const asset = (n: number, w = 10, loop = true): FxAsset => ({
    id: 'fire/x', displayName: 'X', description: '', pages: ['p'], frameRate: 30, loop, size: [64, 64], origin: [32, 60], previewFrame: 0, pixelsPerUnit: 16, hits: [],
    // Frame i is a w x 2 block whose bottom-left pixel sits on the origin.
    frames: Array.from({ length: n }, (_, i) => ({ page: 'p', x: 0, y: i * 2, w, h: 2, pivotX: 0, pivotY: 0 })),
  });

  it('repacks frames into a full grid at the right spot', () => {
    const fx = asset(6), l = layoutSheet(fx), data = new Uint8Array(10 * 12 * 4);
    for (let i = 0; i < 6; i++) data.fill(i + 1, (10 - i * 2) * 40, (12 - i * 2) * 40);
    const sheet = packSheet(fx, l, new Map([['p', { w: 10, h: 12, data }]]));
    expect([l.cols * l.rows, l.cell, l.frames]).toEqual([6, 12, [0, 1, 2, 3, 4, 5]]);
    l.frames.forEach((f, i) => {
      const x = (i % l.cols) * l.cell + 32 - l.left, y = Math.floor(i / l.cols) * l.cell + 58 - l.top;
      expect(sheet.data[(y * sheet.w + x) * 4]).toBe(f + 1);
      expect(sheet.data[(y * sheet.w + x - 1) * 4]).toBe(0);
    });
    expect(l.center).toEqual({ x: 5 / 16, y: 1 / 16 });
  });
  it('drops frames only when they cannot fit', () => {
    expect(layoutSheet(asset(103, 100)).frames.length).toBeGreaterThanOrEqual(103);
    const big = layoutSheet(asset(300, 400));
    expect([big.cols, big.rows, big.frames.length]).toEqual([10, 10, 100]);
    expect(big.seconds).toBe(10);
  });
  it('plays a loop with exactly one particle and every frame in order', () => {
    const fx = asset(36), s = effectSystem(fx, layoutSheet(fx)), sim = new ParticleSim(s, 1);
    const b = makeBuffers(100);
    const wrong: number[] = [];
    for (let i = 1; i <= 60 * 12; i++) {
      sim.step();
      const n = sim.write(b, { x: 0, y: 0, z: -10 }), want = (i / 2) % 36, off = Math.abs(b.misc[2] - Math.floor(want));
      if (n !== 1 || Math.min(off, 36 - off) > 1) wrong.push(i);
    }
    expect(wrong).toEqual([]);
  });
  it('survives saving and rejects other image paths', () => {
    const fx = asset(4), s = effectSystem(fx, layoutSheet(fx)), file = JSON.stringify(makeEffect('t', [s]));
    expect(parseEffect(file).systems[0]).toEqual(s);
    const bad = parseEffect(file.replace('pixelfx:fire/x', 'pixelfx:../../x')).systems[0];
    expect(bad.renderer.material.baseMap).toBe('builtin:Default-Particle');
  });
  it('repeats a looping effect over a long lifetime and leaves emission alone', () => {
    const s = defaultSystem(), fx = asset(30);
    applyEffect(s, fx, layoutSheet(fx));
    expect([s.textureSheetAnimation.cycleCount, s.emission.rateOverTime.constantMax, s.main.startLifetime.constantMax]).toEqual([5, 10, 5]);
  });
});
