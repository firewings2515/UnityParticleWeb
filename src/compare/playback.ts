import { FIXED_STEP, ParticleSim } from '../core/simulation';
import type { Processor } from '../core/reciprocal';
import { Tape } from './replay';
import type { Vec3 } from '../core/types';
import type { Global } from '../render/customMaterial';
import { cubeBytes, type Lighting, type Plain, type Surroundings } from '../render/scenePass';

/** Whether shaders could read the depth and the colours of the scene (SceneMaps.cs), and whether they got black instead: 1, 0, or -1 if that is not known. */
export interface SceneMaps { depth: number; opaque: number; depthBlack: number; opaqueBlack: number; copy: string; /** Missing in older recordings, as below. */ features?: string[]; asked: boolean; msaa: number; reversedZ: boolean }
export const plainOf = (m: SceneMaps | undefined, what: 'depth' | 'opaque'): Plain => (m?.[what] !== 0 ? '' : m[`${what}Black`] === 1 ? 'black' : 'grey');
export interface Layer { name: string; /** See ParticleSystemConfig; missing in older recordings. */ path?: string; seed: number; shown: boolean; /** '' unless it draws meshes. */ /** Places of the materials of its particles and of its trails where nothing else tells what is drawn first, -1 if not known; missing in older recordings. */ tie?: number; trailTie?: number; mesh: string; meshCenter: Vec3; meshSize: Vec3 }
/** What the recorder of unity-package says of a recording. */
export interface Notes {
  /** Version of what comes after these notes: all particles, see replay.ts. Missing or 0: nothing does. */ particles?: number;
  /** Make of the processor that Unity ran on; missing in older recordings, '' for another make. */ cpu?: Processor | '';
  unity: string; mode: 'play' | 'edit'; /** What shaders read as _Time in the first frame; -1 if that is not known. */ time: number;
  orthographic: boolean; near: number; far: number; /** '' unless one colour. */ background: string;
  light: Lighting & { /** Whether there was no other lamp; in recordings without `around` also whether the ambient light was one colour. */ simple: boolean; /** Whether some of the particles may cast or receive shadows. */ shadows?: boolean };
  /** Missing in older recordings. */
  maps?: SceneMaps;
  /** The light from everywhere; missing in older recordings. */ around?: Surroundings;
  /** What scripts have set for all shaders; missing in older recordings. */ globals?: Global[];
  layers: Layer[]; /** Frame by frame. */ cameras: { position: Vec3; rotation: Vec3; size: number; fov: number }[]; /** Frame by frame, one for every layer. */ counts: number[];
}
const HEX = /^#[\da-f]{6}$/i;
function whole(a: Surroundings): boolean {
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  return !!a && Array.isArray(a.sh) && a.sh.length === 28 && a.sh.every(num) && [a.sky, a.equator, a.ground, a.gloss, ...(a.sun !== undefined || a.sunAt !== undefined ? [a.sun, a.sunAt] : [])].every(c => c && [c.x, c.y, c.z, c.w].every(num)) && typeof a.cube === 'string'
    && (!a.cube || ([1, 2, 4, 8, 16, 32, 64, 128].includes(a.cubeSize) && a.cube.length === Math.ceil(cubeBytes(a.cubeSize) / 3) * 4 && /^[\w+/]+=*$/.test(a.cube)));
}
function readNotes(text: string, frames: number): Notes {
  let n: Notes;
  try { n = JSON.parse(text); } catch { throw Error('錄製資訊不是有效的 JSON'); }
  const num = (...v: unknown[]) => v.every(x => typeof x === 'number' && Number.isFinite(x)), vec = (v?: Vec3) => !!v && num(v.x, v.y, v.z), list = Array.isArray;
  if (!n || !list(n.layers) || !list(n.cameras) || !list(n.counts) || n.cameras.length !== frames || n.counts.length !== frames * n.layers.length || !num(n.time, n.near, n.far) || !n.counts.every(x => num(x)) || !(n.near < n.far) ||
    !n.layers.every(l => l && typeof l.name === 'string' && (l.path === undefined || typeof l.path === 'string') && num(l.seed) && vec(l.meshCenter) && vec(l.meshSize) && [l.tie, l.trailTie].every(t => t === undefined || Number.isInteger(t))) || !n.cameras.every(c => c && vec(c.position) && vec(c.rotation) && num(c.size, c.fov)) ||
    (n.maps !== undefined && !(n.maps && [n.maps.depth, n.maps.opaque, n.maps.depthBlack, n.maps.opaqueBlack].every(v => [-1, 0, 1].includes(v)) && typeof n.maps.copy === 'string' && (n.maps.features === undefined || (list(n.maps.features) && n.maps.features.every(f => typeof f === 'string'))))) || (n.around !== undefined && !whole(n.around)) || (n.globals !== undefined && !(list(n.globals) && n.globals.every(g => g && typeof g.name === 'string' && list(g.value) && num(...g.value)))) || ![undefined, '', 'intel', 'amd'].includes(n.cpu) || !(n.background === '' || HEX.test(n.background)) || !n.light || !HEX.test(n.light.color) || !HEX.test(n.light.ambient) || !vec(n.light.rotation as Vec3) || !num(n.light.intensity)) throw Error('錄製資訊不完整');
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
  let notes: Notes | undefined, tape: Tape | undefined;
  if (told) {
    if (pos + 4 > data.byteLength || pos + 4 + read(pos) > data.byteLength) throw Error('缺少錄製資訊');
    notes = readNotes(new TextDecoder().decode(new Uint8Array(data, pos + 4, read(pos))), count);
    pos += 4 + read(pos);
    if (notes.particles) {
      if (notes.particles !== 1) throw Error('這個錄製檔的粒子資料版本較新，請更新網頁');
      if (pos + 4 > data.byteLength || pos + 4 + read(pos) > data.byteLength || read(pos) % 4) throw Error('缺少粒子資料');
      if (60 % fps) throw Error('有粒子資料的錄製檔，每秒幀數要能整除 60');
      tape = new Tape(data.slice(pos + 4, pos + 4 + read(pos)), notes.layers.length, (count - 1) * 60 / fps + 1);
      pos += 4 + read(pos);
    }
  }
  if (pos !== data.byteLength) throw Error('序列尾端有多餘資料');
  return { fps, width, height, frames, notes, tape };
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

/** Numbers of particles over a whole recording. `first` is the first frame where they differ, -1 if none does, and `at` what they are there. */
export interface Tally { first: number; at: [web: number, unity: number]; web: number; unity: number; /** Frames where they differ, of how many. */ wrong: number; frames: number }

/** Runs `sims` through all frames of a recording and compares how many particles there are; stops after each frame, as it may take a while. */
export function* tally(sims: ParticleSim[], fps: number, notes: Notes, match: readonly number[]): Generator<void, (Tally | null)[]> {
  const clock = new Playback(sims), out = match.map((k): Tally | null => k < 0 ? null : { first: -1, at: [0, 0], web: 0, unity: 0, wrong: 0, frames: 0 }), width = notes.layers.length;
  for (let frame = 0; frame * width < notes.counts.length; frame++) {
    clock.show(frame, fps);
    out.forEach((t, i) => {
      if (!t) return;
      const web = sims[i].place.active ? sims[i].count : 0, unity = notes.counts[frame * width + match[i]];
      t.web += web; t.unity += unity; t.frames++;
      if (web !== unity) t.wrong++;
      if (web !== unity && t.first < 0) { t.first = frame; t.at = [web, unity]; }
    });
    yield;
  }
  return out;
}
