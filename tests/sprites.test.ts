import { describe, expect, it } from 'vitest';
import { constant, defaultBurst, defaultSprite, defaultSystem, emptyNode, parseEffect, sheetOf } from '../src/core/defaults';
import { PRESETS } from '../src/core/presets';
import { makeBuffers, ParticleSim } from '../src/core/simulation';
import { packPictures, sliceGrid, sliceIslands } from '../src/core/spriteSheet';
import type { ParticleSystemConfig, SourceConfig } from '../src/core/types';
import { comparePlaces, Kind, maskFinder, type Place } from '../src/render/spriteMasks';
import { spriteTable } from '../src/render/spriteTable';

/** '#' is opaque; the first line is the top one. */
const picture = (...lines: string[]) => ({ width: lines[0].length, height: lines.length, data: Uint8Array.from(lines.join('').split('').flatMap((c, i) => [i, 0, 0, c === '#' ? 255 : 0])) });
const rects = (list: { x: number; y: number; width: number; height: number }[]) => list.map(r => [r.x, r.y, r.width, r.height]);

describe('cutting a sheet into sprites', () => {
  it('goes by a grid from the top left and leaves out what is empty', () => {
    expect(rects(sliceGrid(picture('##..', '##..', '..##', '#...'), 2, 2))).toEqual([[0, 2, 2, 2], [0, 0, 2, 2], [2, 0, 2, 2]]);
    expect(sliceGrid(picture('#'), 2, 1)).toEqual([]);
  });
  it('finds what hangs together, corners included, in reading order', () => {
    expect(rects(sliceIslands(picture('...##.', '#..##.', '.#....', '......', '###..#'), 1))).toEqual([[0, 2, 2, 2], [3, 3, 2, 2], [0, 0, 3, 1], [5, 0, 1, 1]]);
    expect(rects(sliceIslands(picture('#..##', '...##'), 2))).toEqual([[3, 0, 2, 2]]);
  });
  it('puts pictures on one without changing them', () => {
    const parts = [picture('##', '#.'), picture('#'), picture('###')], { picture: p, sprites } = packPictures(parts, 1);
    sprites.forEach((s, i) => {
      for (let y = 0; y < s.height; y++) {
        const at = ((p.height - s.y - s.height + y) * p.width + s.x) * 4;
        expect([...p.data.subarray(at, at + s.width * 4)]).toEqual([...parts[i].data.subarray(y * s.width * 4, (y + 1) * s.width * 4)]);
      }
      for (const o of sprites) if (o !== s) expect(s.x + s.width < o.x || o.x + o.width < s.x || s.y + s.height < o.y || o.y + o.height < s.y).toBe(true);
    });
  });
});

describe('sprites measured in Unity', () => {
  const sheet = (edit: (t: ParticleSystemConfig['textureSheetAnimation']) => void = () => {}) => {
    const s = defaultSystem(), t = s.textureSheetAnimation;
    Object.assign(t, { enabled: true, sheetMode: 'Sprites', spriteSheet: 'x', sprites: [{ ...defaultSprite(), width: 40, height: 20 }, { ...defaultSprite(), x: 40, width: 20, height: 60, pivot: { x: 0, y: 1 } }] });
    edit(t);
    return s;
  };
  it('are as large as their share of the width of the first', () => {
    const t = spriteTable(sheet().textureSheetAnimation, [80, 80])!.image.data as Float32Array;
    expect([...t]).toEqual([0, 0, 0.5, 0.25, 0.5, 0, 0.25, 0.75, 1, 0.5, 0, 0, 0.5, 1.5, 0.5, -0.5]);
    expect(spriteTable(sheet(x => { x.sheetMode = 'Grid'; }).textureSheetAnimation, [80, 80])).toBeNull();
  });
  it('blend from the last one to the first, unlike tiles', () => {
    const last = (mode: 'Grid' | 'Sprites') => {
      const s = sheet(t => { t.sheetMode = mode; t.numTilesX = 2; t.numTilesY = 1; });
      s.main.startLifetime = constant(2); s.emission.rateOverTime = constant(0); s.emission.bursts = [{ ...defaultBurst(), count: constant(1) }];
      const sim = new ParticleSim(s, 1), out = makeBuffers(4);
      for (let i = 0; i < 110; i++) sim.step();
      sim.write(out, { x: 0, y: 0, z: -10 });
      return [out.misc[2], out.misc[3]];
    };
    expect(last('Sprites')).toEqual([1, 0]);
    expect(last('Grid')).toEqual([1, 1]);
  });
  it('are kept in the file within limits', () => {
    const e = PRESETS['Particle System（預設）']();
    e.systems = [sheet(t => { Object.assign(t.sprites[0], { x: -5, width: 0, height: 9.6 }); })];
    const back = parseEffect(JSON.stringify(e)).systems[0].textureSheetAnimation;
    expect(back.sprites[0]).toMatchObject({ x: 0, width: 1, height: 9.6 });
    expect(back.sprites[1].pivot).toEqual({ x: 0, y: 1 });
    expect(sheetOf(back)).toEqual(['x'].filter(r => back.spriteSheet === r));
  });
});

describe('Sprite Masks measured in Unity', () => {
  const LAYERS = ['Behind', 'Default', 'Front'];
  const counts = (at: Partial<Place>, edit: Partial<SourceConfig> = {}, far = 10, active = true) => {
    const cfg = emptyNode('Mask');
    cfg.active = active;
    Object.assign(cfg.source, { kind: 'SpriteMask', sprite: 'x' }, edit);
    return maskFinder([{ cfg, sim: new ParticleSim(cfg, 1) }], n => LAYERS.indexOf(n), () => far)({ layer: 1, order: 0, queue: 0, far: 10, kind: Kind.Particles, index: 5, ...at }).length === 1;
  };
  const range = { customRange: true, backOrder: -2, frontOrder: 2 };
  it('count everywhere without a Custom Range, as long as they are on', () => {
    expect(counts({ order: 99 })).toBe(true);
    expect(counts({}, { visible: false })).toBe(false);
    expect(counts({}, {}, 10, false)).toBe(false);
  });
  it('count after their back and up to their front', () => {
    expect([-3, -2, 0, 2, 3].map(order => counts({ order }, range))).toEqual([false, false, true, true, false]);
    expect(counts({ layer: 2 }, range)).toBe(false);
    expect(counts({}, { ...range, backOrder: 2, frontOrder: -2 })).toBe(false);
  });
  it('start and end by distance among what has the same order', () => {
    expect([counts({ order: -2 }, range, 11), counts({ order: 2 }, range, 11)]).toEqual([true, false]);
    expect([counts({ order: -2, queue: 1 }, range, 9), counts({ order: 2, queue: 1 }, range, 9)]).toEqual([true, false]);
  });
  it('come last among equals, and Sprite Renderers first', () => {
    const p = (kind: number, index: number): Place => ({ layer: 0, order: 0, queue: 0, far: 0, kind, index });
    expect([p(Kind.Mask, 0), p(Kind.Particles, 1), p(Kind.Sprite, 2), p(Kind.Particles, 0)].sort(comparePlaces).map(x => [x.kind, x.index])).toEqual([[0, 2], [1, 0], [1, 1], [2, 0]]);
  });
});
