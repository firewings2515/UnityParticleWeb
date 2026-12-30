import { FIXED_STEP, ParticleSim } from '../core/simulation';

export function parseCapture(data: ArrayBuffer) {
  const view = new DataView(data);
  const read = (offset: number) => view.getUint32(offset, true);
  if (data.byteLength < 20 || read(0) !== 0x31524655) throw Error('請選擇 UFR1 影格序列');
  const fps = read(4), count = read(8), width = read(12), height = read(16);
  if (!fps || fps > 240 || count < 2 || count > 60000 || count - 1 > fps * 600 ||
      !width || !height || width > 8192 || height > 8192 || width * height > 16777216)
    throw Error('影格規格超出範圍');
  const frames: Blob[] = [], file = new Blob([data]);
  let pos = 20;
  for (let i = 0; i < count; i++) {
    if (pos + 4 > data.byteLength) throw Error('缺少影格長度');
    const size = read(pos);
    pos += 4;
    if (size < 4 || pos + size > data.byteLength || view.getUint16(pos) !== 0xffd8 || view.getUint16(pos + size - 2) !== 0xffd9)
      throw Error('JPEG 影格損毀 #' + i);
    frames.push(file.slice(pos, pos + size, 'image/jpeg'));
    pos += size;
  }
  if (pos !== data.byteLength) throw Error('序列尾端有多餘資料');
  return { fps, width, height, frames };
}

export class Reference {
  private cache = new Map<number, Promise<ImageBitmap>>();
  constructor(readonly clip: ReturnType<typeof parseCapture>) {}

  private decode(i: number) {
    const { width, height, frames } = this.clip;
    const p = createImageBitmap(frames[i]).then(image => {
      if (image.width === width && image.height === height) return image;
      image.close();
      throw Error('影格尺寸不一致 #' + i);
    });
    // Speculative decodes may fail before the frame is requested.
    p.catch(() => {});
    return p;
  }

  get(frame: number) {
    const { width, height, frames } = this.clip;
    const end = Math.min(frames.length, frame + Math.max(1, Math.min(8, Math.floor(16777216 / (width * height)))));
    for (const i of this.cache.keys()) if (i < frame || i >= end) this.drop(i);
    for (let i = frame; i < end; i++) if (!this.cache.has(i)) this.cache.set(i, this.decode(i));
    return this.cache.get(frame)!;
  }

  private drop(i: number) {
    this.cache.get(i)?.then(image => image.close(), () => {});
    this.cache.delete(i);
  }

  dispose() { for (const i of this.cache.keys()) this.drop(i); }
}

/** Seek by absolute frame to avoid rounding drift at non-native capture rates. */
export class Playback {
  private tick = -1;
  constructor(readonly sims: ParticleSim[]) {}

  show(frame: number, fps: number) {
    const next = Math.round(frame / fps / FIXED_STEP);
    if (this.tick < 0 || next < this.tick) ParticleSim.seek(this.sims, next * FIXED_STEP);
    else for (let i = this.tick; i < next; i++) for (const sim of this.sims) sim.step();
    this.tick = next;
  }
}
