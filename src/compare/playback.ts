import { FIXED_STEP, ParticleSim } from '../core/simulation';
import type { Vec3 } from '../core/types';
import type { Lighting } from '../render/scenePass';

export interface Layer { name: string; seed: number; shown: boolean; /** '' unless it draws meshes. */ mesh: string; meshCenter: Vec3; meshSize: Vec3 }
/** What the recorder of unity-package says of a recording. */
export interface Notes {
  unity: string; mode: 'play' | 'edit'; /** What shaders read as _Time in the first frame; -1 if that is not known. */ time: number;
  orthographic: boolean; near: number; far: number; /** '' unless one colour. */ background: string;
  light: Lighting & { /** Whether that is all the light there was. */ simple: boolean };
  layers: Layer[]; /** Frame by frame. */ cameras: { position: Vec3; rotation: Vec3; size: number; fov: number }[]; /** Frame by frame, one for every layer. */ counts: number[];
}
const HEX = /^#[\da-f]{6}$/i;
function readNotes(text: string, frames: number): Notes {
  let n: Notes;
  try { n = JSON.parse(text); } catch { throw Error('錄製資訊不是有效的 JSON'); }
  const num = (...v: unknown[]) => v.every(x => typeof x === 'number' && Number.isFinite(x)), vec = (v?: Vec3) => !!v && num(v.x, v.y, v.z), list = Array.isArray;
  if (!n || !list(n.layers) || !list(n.cameras) || !list(n.counts) || n.cameras.length !== frames || n.counts.length !== frames * n.layers.length || !num(n.time, n.near, n.far, ...n.counts.slice(0, 1e6)) || !(n.near < n.far) ||
    !n.layers.every(l => l && typeof l.name === 'string' && num(l.seed) && vec(l.meshCenter) && vec(l.meshSize)) || !n.cameras.every(c => c && vec(c.position) && vec(c.rotation) && num(c.size, c.fov)) ||
    !(n.background === '' || HEX.test(n.background)) || !n.light || !HEX.test(n.light.color) || !HEX.test(n.light.ambient) || !vec(n.light.rotation as Vec3) || !num(n.light.intensity)) throw Error('錄製資訊不完整');
  return n;
}

export function parseCapture(data: ArrayBuffer) {
  const view = new DataView(data);
  const read = (offset: number) => view.getUint32(offset, true);
  const told = data.byteLength >= 20 && read(0) === 0x32524655;
  if (data.byteLength < 20 || (read(0) !== 0x31524655 && !told)) throw Error('請選擇 UFR1 或 UFR2 影格序列');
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
    const png = told && size >= 57 && pos + size <= data.byteLength && view.getUint32(pos) === 0x89504e47 && view.getUint32(pos + size - 4) === 0xae426082;
    if (!png && (size < 4 || pos + size > data.byteLength || view.getUint16(pos) !== 0xffd8 || view.getUint16(pos + size - 2) !== 0xffd9))
      throw Error('影格損毀 #' + i);
    frames.push(file.slice(pos, pos + size, png ? 'image/png' : 'image/jpeg'));
    pos += size;
  }
  let notes: Notes | undefined;
  if (told) {
    if (pos + 4 > data.byteLength || pos + 4 + read(pos) > data.byteLength) throw Error('缺少錄製資訊');
    notes = readNotes(new TextDecoder().decode(new Uint8Array(data, pos + 4, read(pos))), count);
    pos += 4 + read(pos);
  }
  if (pos !== data.byteLength) throw Error('序列尾端有多餘資料');
  return { fps, width, height, frames, notes };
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
