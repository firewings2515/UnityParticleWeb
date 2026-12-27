// Fetches the PixelFX package from external/ (development server only) and turns effects into particle systems.
import { maxOf } from '../core/curve';
import { constant, curve, defaultBurst, defaultSystem, linearKeys, rgba } from '../core/defaults';
import type { ParticleSystemConfig } from '../core/types';
import { decodePNG, layoutSheet, packSheet, type SheetLayout } from './sheet';
import { parseFxAsset, type FxAsset } from './unityAsset';

export interface Entry { id: string; name: string; category: string; pages: { file: string }[] }
export interface Index { effects: Entry[]; categories: { id: string; name: string }[] }

export const BASE = '/external/pixelfx-unity/Effects/';
export async function get(url: string) {
  const r = await fetch(url);
  if (!r.ok || r.headers.get('content-type')?.includes('text/html')) throw new Error(`讀不到 ${url}`);
  return r;
}

let index: Promise<Index> | undefined;
export const loadIndex = () => index ??= get(`${BASE}index.json`).then(r => r.json() as Promise<Index>)
  .catch(() => { index = undefined; throw new Error('找不到 PixelFX 資料，取得方式見 docs/PIXELFX.md'); });

export async function loadEffect(id: string) {
  const entry = (await loadIndex()).effects.find(e => e.id === id);
  if (!entry) throw new Error(`找不到 PixelFX 特效 ${id}`);
  const dir = `${BASE}${entry.category}/`, pages = entry.pages.map(p => p.file);
  const [asset, metas] = await Promise.all([
    get(`${BASE}${id}.asset`).then(r => r.text()),
    Promise.all(pages.map(async page => ({ page, text: await (await get(`${dir}${page}.meta`)).text() }))),
  ]);
  const fx = parseFxAsset(asset, metas);
  return { fx, layout: layoutSheet(fx), dir };
}

export async function loadSheet(id: string) {
  const { fx, layout, dir } = await loadEffect(id);
  const pages = new Map(await Promise.all(fx.pages.map(async p => [p, await decodePNG(await (await get(dir + p)).arrayBuffer())] as const)));
  return packSheet(fx, layout, pages);
}

/** Puts the effect on a system as its particle texture; emission, shape and motion stay as they are. */
export function applyEffect(s: ParticleSystemConfig, fx: FxAsset, layout: SheetLayout) {
  Object.assign(s.textureSheetAnimation, {
    enabled: true, numTilesX: layout.cols, numTilesY: layout.rows, animation: 'WholeSheet', timeMode: 'Lifetime',
    frameOverTime: curve(linearKeys(0, 1)), startFrame: constant(0),
    cycleCount: fx.loop ? Math.max(1, Math.round(maxOf(s.main.startLifetime) / layout.seconds)) : 1,
  });
  Object.assign(s.renderer.material, {
    shader: 'PixelFX/Sprite', baseMap: `pixelfx:${fx.id}`, baseColor: rgba(1, 1, 1), hueShift: 0, intensity: 1,
  });
}

/** One still particle that lives as long as the effect: the effect as it was made, standing on the ground. */
export function effectSystem(fx: FxAsset, layout: SheetLayout): ParticleSystemConfig {
  const s = defaultSystem(fx.displayName);
  s.transform = { position: { ...layout.center, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } };
  Object.assign(s.main, {
    duration: layout.seconds + (fx.loop ? 0 : 0.5), startLifetime: constant(layout.seconds), startSpeed: constant(0),
    startSize: constant(layout.size), maxParticles: 100,
  });
  s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [{ ...defaultBurst(), count: constant(1) }] };
  s.shape.enabled = false;
  s.renderer.maxParticleSize = 10;
  applyEffect(s, fx, layout);
  return s;
}
