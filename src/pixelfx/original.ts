// Plays a patch-gg/pixelfx effect frame by frame, the way its own exporter does (tools/lib/fxlib.mjs).

export interface Frame { w: number; h: number; color: Uint32Array; light: Uint32Array }
export interface Core {
  createFrame(w: number, h: number): Frame;
  createFx(mod: FxModule, o: object): { update(dt: number): void; draw(f: Frame): void };
  composite(f: Frame, out: Uint8ClampedArray, bg: number | null): Uint8ClampedArray;
}
export interface FxModule { meta: { size: [number, number]; origin: [number, number]; duration: number; fps?: number; loop?: boolean } }

/** Eases light out over the last 8 px. Adapted from pixelfx (MIT, Copyright (c) 2026 Patch). */
function edgeFade({ w, h, light }: Frame, E = 8) {
  for (let y = 0; y < h; y++) {
    const ey = Math.min(y, h - 1 - y);
    for (let x = 0; x < w; x++) {
      const e = Math.min(ey, x, w - 1 - x);
      if (e >= E) { x = w - 1 - E; continue; }
      const i = y * w + x, l = light[i];
      if (!(l & 0xffffff)) continue;
      const u = (e + 0.5) / E, k = u * u * (3 - 2 * u);
      light[i] = (l & 0xff000000) | Math.round((l & 255) * k) | (Math.round(((l >>> 8) & 255) * k) << 8) | (Math.round(((l >>> 16) & 255) * k) << 16);
    }
  }
}

export class OriginalClip {
  readonly w: number;
  readonly h: number;
  readonly fps: number;
  /** Slowest and total draw time so far, in ms. */
  worst = 0;
  spent = 0;
  private frames: Frame[] = [];
  private core: Core;
  private inst;
  private fade: boolean;

  constructor(core: Core, mod: FxModule) {
    this.core = core;
    const { size: [w, h], origin: [x, y], fps } = mod.meta;
    this.w = w; this.h = h; this.fps = fps ?? 30;
    this.inst = core.createFx(mod, { x, y });
    this.fade = !(w >= 320 && Math.abs(w / h - 16 / 9) < 0.05);
  }

  get rendered() { return this.frames.length; }

  /** Effects are simulations, so a later frame needs every earlier one; they are kept once drawn. */
  frame(i: number): Frame {
    while (this.frames.length <= i) {
      const t0 = performance.now();
      if (this.frames.length) this.inst.update(1 / this.fps);
      const f = this.core.createFrame(this.w, this.h);
      this.inst.draw(f);
      const ms = performance.now() - t0;
      this.spent += ms;
      this.worst = Math.max(this.worst, ms);
      if (this.fade) edgeFade(f);
      this.frames.push(f);
    }
    return this.frames[i];
  }
}

/** The bake formula from the Unity package: rgb = color.rgb * color.a + light.rgb, a = color.a. */
export function premultiplied({ color, light }: Frame) {
  const out = new Uint8Array(color.length * 4);
  for (let i = 0; i < color.length; i++) {
    const c = color[i], l = light[i], a = c >>> 24;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.min(255, Math.round((((c >>> (8 * k)) & 255) * a) / 255) + ((l >>> (8 * k)) & 255));
    out[i * 4 + 3] = a;
  }
  return out;
}
