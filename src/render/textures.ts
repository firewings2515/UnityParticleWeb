import * as THREE from 'three';
import { images } from '../core/images';
import { lookOf, type TextureLook } from '../core/textureRef';
import { loadSheet } from '../pixelfx/library';

interface Pixels { size: number; data: Uint8ClampedArray<ArrayBuffer> }

// Procedural stand-ins, authored for this project (no Unity assets are bundled).
const HASH = new Uint8Array(65536);
{ let s = 1234567; for (let i = 0; i < HASH.length; i++) { s = Math.imul(s, 1103515245) + 12345 | 0; HASH[i] = s >>> 16; } }
const h3 = (x: number, y: number, z: number) => HASH[(x * 73 + y * 9151 + z * 31337) & 65535] / 255;
const sm = (t: number) => t * t * (3 - 2 * t);
const step = (a: number, b: number, x: number) => sm(Math.min(1, Math.max(0, (x - a) / (b - a))));

function noise(x: number, y: number, z: number): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const u = sm(x - X), v = sm(y - Y), w = sm(z - Z);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (k: number) => l(l(h3(X, Y, k), h3(X + 1, Y, k), u), l(h3(X, Y + 1, k), h3(X + 1, Y + 1, k), u), v);
  return l(plane(Z), plane(Z + 1), w);
}
const fbm = (x: number, y: number, z: number) =>
  noise(x, y, z) * 0.52 + noise(x * 2.1, y * 2.1, z * 1.5) * 0.27 + noise(x * 4.3, y * 4.3, z * 2) * 0.14 + noise(x * 8.7, y * 8.7, z * 3) * 0.07;

/** fn receives centred coordinates (-1..1, y up) and returns [grey, alpha]. */
function paint(size: number, tiles: number, fn: (x: number, y: number, frame: number) => [number, number]): Pixels {
  const data = new Uint8ClampedArray(size * size * 4), cell = size / tiles;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = ((px % cell) + 0.5) / cell * 2 - 1, y = 1 - ((py % cell) + 0.5) / cell * 2;
    const [g, a] = fn(x, y, Math.floor(py / cell) * tiles + Math.floor(px / cell));
    const o = (py * size + px) * 4;
    data[o] = data[o + 1] = data[o + 2] = g * 255; data[o + 3] = a * 255;
  }
  return { size, data };
}

const PAINTERS: Record<string, () => Pixels> = {
  'Default-Particle': () => paint(128, 1, (x, y) => {
    const d = Math.max(0, 1 - Math.hypot(x, y));
    return [1, d * d * (3 - 2 * d) * (0.4 + 0.6 * d)];
  }),
  'Smoke 4x4': () => paint(512, 4, (x, y, f) => {
    const t = f / 15, r = Math.hypot(x, y);
    const n = fbm(x * 1.9 + 20, y * 1.9 + 20, 5 + t * 1.6);
    const body = step(0.92, 0.25, r + (n - 0.5) * 1.15);
    const wisps = step(0.12 + t * 0.32, 0.55 + t * 0.2, n);
    const light = 0.72 + 0.28 * step(-0.9, 0.9, y + (n - 0.5) * 2.4);
    return [light, body * wisps * step(1, 0.82, r)];
  }),
  'Flame 4x4': () => paint(512, 4, (x, y, f) => {
    const t = f / 15;
    const n = fbm(x * 2.2 + 40, y * 1.5 + 40 - t * 2.2, 9 + t * 1.5);
    const width = 0.62 * (1 - step(-0.5, 1.05, y) * 0.85);
    const d = Math.abs(x + (n - 0.5) * 0.7 * (y + 1)) / Math.max(0.05, width);
    const body = step(1.15, 0.2, d) * step(-0.95, -0.45, y) * step(1, 0.35, y + (n - 0.5));
    const a = body * step(0.18 + t * 0.25, 0.6 + t * 0.1, n + 0.12);
    return [0.75 + 0.25 * a, a * step(1, 0.85, Math.abs(x)) * step(1, 0.85, Math.abs(y))];
  }),
  Ring: () => paint(128, 1, (x, y) => {
    const r = Math.hypot(x, y);
    return [1, step(0.55, 0.82, r) * step(0.96, 0.84, r)];
  }),
  Spark: () => paint(128, 1, (x, y) => {
    const s = Math.exp(-Math.abs(x) * 26 - Math.abs(y) * 3) + Math.exp(-Math.abs(y) * 26 - Math.abs(x) * 3) + Math.exp(-(x * x + y * y) * 40);
    return [1, Math.min(1, s) * step(1, 0.7, Math.max(Math.abs(x), Math.abs(y)))];
  }),
};
export const BUILTIN_TEXTURES = Object.keys(PAINTERS);

const pixels = new Map<string, Pixels>();
export function builtin(name: string): Pixels | undefined {
  let p = pixels.get(name);
  if (!p && Object.hasOwn(PAINTERS, name)) pixels.set(name, p = PAINTERS[name]());
  return p;
}

const cache = new Map<string, THREE.Texture>();
const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.colorSpace = THREE.SRGBColorSpace;
white.needsUpdate = true;

const PIXELFX = 'pixelfx:';
let onError = (message: string) => console.error(message);
export const setTextureErrorHandler = (fn: (message: string) => void) => { onError = fn; };

/** Invisible until its sheet has been fetched and repacked. */
function pixelfx(ref: string): THREE.Texture {
  const pending = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  pending.needsUpdate = true;
  cache.set(ref, pending);
  loadSheet(ref.slice(PIXELFX.length)).then(({ w, h, data }) => {
    if (cache.get(ref) !== pending) return; // dropped meanwhile
    const flipped = new Uint8Array(data.length), row = w * 4;
    for (let y = 0; y < h; y++) flipped.set(data.subarray(y * row, (y + 1) * row), (h - 1 - y) * row);
    // Point filtering and no mipmaps, like the package's import settings.
    const tex = new THREE.DataTexture(flipped, w, h);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    cache.set(ref, tex);
    pending.dispose();
  }).catch(e => onError(`貼圖載入失敗：${e.message}`));
  return pending;
}

/** PixelFX sheets take up to 64 MB each, so only those in use are kept. */
export function keepTextures(used: Set<string>) {
  for (const [ref, tex] of cache) if (ref.startsWith(PIXELFX) && !used.has(ref)) { tex.dispose(); cache.delete(ref); }
}

interface Shown { complete?: boolean; width?: number }
/** The sides of a cube from the picture that holds them in a row. Until that is read there are none, which shows as black. */
function cubeOf(ref: string): THREE.CubeTexture {
  const tex = new THREE.CubeTexture();
  const own = lookOf(ref).mips && hasMips(ref);
  fetch(ref).then(r => r.arrayBuffer()).then(async bytes => {
    const how = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const, read = (part: ArrayBuffer) => createImageBitmap(new Blob([part]), how), all = await read(bytes), n = all.height;
    if (all.width !== n * 6) throw new Error(`Cubemap 要六個面橫排成一張（寬是高的 6 倍），這張是 ${all.width} × ${n}`);
    const sides = (from: ImageBitmap, x: number, size: number) => Promise.all([0, 1, 2, 3, 4, 5].map(i => createImageBitmap(from, x + i * size, 0, size, size, how)));
    if (own) {
      const rest = await read(inner(bytes)), levels: { image: ImageBitmap[] }[] = [];
      for (let k = 1, x = 0; x < rest.width; k++) { const size = Math.max(1, n >> k); levels.push({ image: await sides(rest, x, size) }); x += size * 6; }
      tex.mipmaps = levels as unknown as THREE.CubeTexture['mipmaps'];
    }
    tex.image = await sides(all, 0, n);
    tex.needsUpdate = true;
  }).catch(e => { tex.image = Array.from({ length: 6 }, () => new ImageData(1, 1)); tex.needsUpdate = true; onError(`貼圖載入失敗：${e.message}`); });
  return tex;
}

const behindHeader = (ref: string) => ref.startsWith('data:image/png') ? atob(ref.slice(ref.indexOf(',') + 1).slice(0, 56)).slice(37) : '';
/** Where the exporter of Unity keeps the smaller sizes of a PNG: another PNG in the chunk behind the header, all of them side by side. */
export const hasMips = (ref: string) => behindHeader(ref).startsWith('miPs');
/** In the same place, the blocks of a packed texture as Unity has them: what comes out of them depends on the graphics card, so it should do that by itself. */
const PACKINGS: Record<number, { format: THREE.CompressedPixelFormat; size: number; needs: string[] }> = {
  1: { format: THREE.RGBA_S3TC_DXT1_Format, size: 8, needs: ['WEBGL_compressed_texture_s3tc', 'WEBGL_compressed_texture_s3tc_srgb'] }, 3: { format: THREE.RGBA_S3TC_DXT5_Format, size: 16, needs: ['WEBGL_compressed_texture_s3tc', 'WEBGL_compressed_texture_s3tc_srgb'] },
  4: { format: THREE.RED_RGTC1_Format, size: 8, needs: ['EXT_texture_compression_rgtc'] }, 5: { format: THREE.RED_GREEN_RGTC2_Format, size: 16, needs: ['EXT_texture_compression_rgtc'] },
  6: { format: THREE.RGB_BPTC_UNSIGNED_Format, size: 16, needs: ['EXT_texture_compression_bptc'] }, 7: { format: THREE.RGBA_BPTC_Format, size: 16, needs: ['EXT_texture_compression_bptc'] },
};
let extensions: string[] | undefined;
/** Whether the blocks are there and this computer can read them. Otherwise the PNG does. */
export function hasBlocks(ref: string): boolean {
  const head = behindHeader(ref), packing = head.startsWith('bcTx') ? PACKINGS[head.charCodeAt(4)] : undefined;
  if (!packing) return false;
  if (!extensions) { const gl = new OffscreenCanvas(1, 1).getContext('webgl2'); extensions = gl?.getSupportedExtensions() ?? []; gl?.getExtension('WEBGL_lose_context')?.loseContext(); }
  return packing.needs.every(n => extensions!.includes(n));
}
interface Level { data: Uint8Array; width: number; height: number }
/** Every level of every side. Unity keeps the rows in the order of GL. */
export function levelsOf(all: Uint8Array, width: number, height: number, size: number, sides: number, count: number): Level[][] {
  let from = 0;
  const out = Array.from({ length: sides }, () => Array.from({ length: count }, (_, k): Level => {
    const w = Math.max(1, width >> k), h = Math.max(1, height >> k), n = Math.ceil(w / 4) * Math.ceil(h / 4) * size;
    return { data: all.subarray(from, from += n), width: w, height: h };
  }));
  if (from !== all.length) throw new Error('壓縮貼圖的長度不對');
  return out;
}
function blocksOf(ref: string): THREE.Texture {
  const cube = lookOf(ref).cube, packing = PACKINGS[behindHeader(ref).charCodeAt(4)], none = { width: 0, height: 0 };
  const tex = cube ? new THREE.CompressedCubeTexture([none as unknown as THREE.CompressedTexture], packing.format) : new THREE.CompressedTexture([], 0, 0, packing.format);
  tex.image = (cube ? [] : none) as typeof tex.image;
  fetch(ref).then(r => r.arrayBuffer()).then(async bytes => {
    const part = inner(bytes), [, sides, count] = new Uint8Array(part), view = new DataView(bytes), height = view.getUint32(20), width = cube ? height : view.getUint32(16);
    const all = new Uint8Array(await new Response(new Blob([part.slice(3)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    const levels = levelsOf(all, width, height, packing.size, sides, count);
    if (cube) tex.image = levels.map(mipmaps => ({ width, height, mipmaps })) as unknown as typeof tex.image;
    else { tex.mipmaps = levels[0] as unknown as typeof tex.mipmaps; tex.image = { width, height } as typeof tex.image; }
    tex.needsUpdate = true;
  }).catch(e => onError(`貼圖載入失敗：${e.message}`));
  return tex;
}

/** The smaller sizes of plain numbers as Unity makes them: each from what the one before it was ahead of rounding, and halves go up (measured). Only where every size halves without a rest. */
export function halved(data: Uint8Array, width: number, height: number): Level[] {
  const out: Level[] = [{ data, width, height }];
  let from: ArrayLike<number> = data, w = width, h = height;
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), dx = w > 1 ? 4 : 0, dy = h > 1 ? w * 4 : 0, sx = w > 1 ? 2 : 1, sy = h > 1 ? 2 : 1, to = new Float64Array(nw * nh * 4), rounded = new Uint8Array(to.length);
    for (let y = 0, o = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let k = 0; k < 4; k++, o++) {
      const at = (y * sy * w + x * sx) * 4 + k, v = (from[at] + from[at + dx] + from[at + dy] + from[at + dx + dy]) / 4;
      to[o] = v; rounded[o] = Math.floor(v + 0.5);
    }
    out.push({ data: rounded, width: nw, height: nh }); from = to; w = nw; h = nh;
  }
  return out;
}
const whole = (n: number) => n > 0 && (n & (n - 1)) === 0;
/** A picture that holds numbers, such as a normal map: what is mirrored goes far astray for the least that is wrong in them. */
function numbersOf(ref: string): THREE.Texture {
  const tex = new THREE.DataTexture(null, 0, 0);
  fetch(ref).then(r => r.blob()).then(async blob => {
    const { data, width, height } = await (async () => { const i = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' }); return { data: unpack(i), width: i.width, height: i.height }; })();
    if (whole(width) && whole(height)) tex.mipmaps = halved(data, width, height) as unknown as typeof tex.mipmaps; else tex.generateMipmaps = true;
    tex.image = { data, width, height }; tex.needsUpdate = true;
  }).catch(e => onError(`貼圖載入失敗：${e.message}`));
  return tex;
}
const inner = (bytes: ArrayBuffer) => bytes.slice(41, 41 + new DataView(bytes).getUint32(33));
/** A texture with its own smaller sizes. Until they are read there is none. */
function chainOf(ref: string): THREE.Texture {
  const tex = new THREE.Texture();
  tex.flipY = false;
  fetch(ref).then(r => r.arrayBuffer()).then(async bytes => {
    const how = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const, up = { ...how, imageOrientation: 'flipY' } as const;
    const [first, rest] = await Promise.all([createImageBitmap(new Blob([bytes], { type: 'image/png' }), up), createImageBitmap(new Blob([inner(bytes)], { type: 'image/png' }), how)]);
    const sizes: Promise<ImageBitmap>[] = [];
    for (let k = 1, x = 0; x < rest.width; k++) { const w = Math.max(1, first.width >> k), h = Math.max(1, first.height >> k); sizes.push(createImageBitmap(rest, x, 0, w, h, up)); x += w; }
    tex.mipmaps = [first, ...await Promise.all(sizes)] as unknown as THREE.Texture['mipmaps'];
    tex.image = first;
    tex.needsUpdate = true;
  }).catch(e => onError(`貼圖載入失敗：${e.message}`));
  return tex;
}

/** Resolves once every texture has its pixels. */
export async function texturesReady(refs: string[], data: string[] = []) {
  const ready = (t: THREE.Texture) => { const all = t.image as Shown | Shown[] | null, i = Array.isArray(all) ? all[0] : all; return !!i && i.complete !== false && !!i.width; };
  const done = (ref: string, asData = false) => { const t = getTexture(ref, asData); return ready(t) && (!ref.startsWith(PIXELFX) || (t.image as { width: number }).width > 1); };
  for (let i = 0; !(refs.every(k => done(k)) && data.every(k => done(k, true))); i++) {
    if (i > 600) throw new Error('貼圖載入逾時');
    await new Promise(r => setTimeout(r, 50));
  }
}

/** By way of WebGL: a 2D canvas multiplies by alpha, which loses the colour where it is low. */
function unpack(image: ImageBitmap): Uint8Array {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  if (!gl) throw new Error('無法讀取圖片');
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
  const data = new Uint8Array(image.width * image.height * 4);
  gl.readPixels(0, 0, image.width, image.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return data;
}

/** Decodes textures for the simulation to read. True if there was any that it did not have yet. */
export async function readPixels(refs: string[]): Promise<boolean> {
  const missing = refs.filter(r => r && !images.has(r));
  await Promise.all(missing.map(async ref => {
    if (ref.startsWith('builtin:')) { const p = builtin(ref.slice(8)); if (p) images.set(ref, { width: p.size, height: p.size, data: p.data }); return; }
    if (ref.startsWith(PIXELFX)) { const { w, h, data } = await loadSheet(ref.slice(PIXELFX.length)); images.set(ref, { width: w, height: h, data }); return; }
    const image = await createImageBitmap(await (await fetch(ref)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    images.set(ref, { width: image.width, height: image.height, data: unpack(image) });
  }));
  return missing.length > 0;
}

/** WebGL has nothing for Mirror Once, which differs from Clamp only between -1 and 0. */
const WRAPS: Record<TextureLook['wrapU'], THREE.Wrapping> = { Repeat: THREE.RepeatWrapping, Clamp: THREE.ClampToEdgeWrapping, Mirror: THREE.MirroredRepeatWrapping, MirrorOnce: THREE.ClampToEdgeWrapping };

/** `data`: its numbers are not colours. */
export function getTexture(ref: string, data = false): THREE.Texture {
  if (!ref) return white;
  const key = data ? `data|${ref}` : ref, hit = cache.get(key);
  if (hit) return hit;
  if (ref.startsWith(PIXELFX)) return pixelfx(ref);
  let tex: THREE.Texture, own = false;
  if (hasBlocks(ref)) { tex = blocksOf(ref); own = true; }
  else if (lookOf(ref).cube) { tex = cubeOf(ref); own = hasMips(ref); }
  else if (lookOf(ref).mips && lookOf(ref).filter !== 'Point' && hasMips(ref)) { tex = chainOf(ref); own = true; }
  else if (ref.startsWith('builtin:')) {
    const p = builtin(ref.slice(8));
    if (!p) return white;
    // Bottom row first, as GL expects.
    const flipped = new Uint8Array(p.data.length), row = p.size * 4;
    for (let y = 0; y < p.size; y++) flipped.set(p.data.subarray(y * row, (y + 1) * row), (p.size - 1 - y) * row);
    tex = new THREE.DataTexture(flipped, p.size, p.size);
    tex.needsUpdate = true;
  } else if (data && lookOf(ref).mips) { tex = numbersOf(ref); own = true; }
  else tex = new THREE.TextureLoader().load(ref);
  tex.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  // Repeat, which is Unity's default, shows as the opposite edge bleeding in along the border.
  const look = lookOf(ref), point = look.filter === 'Point';
  tex.minFilter = look.mips ? point ? THREE.NearestMipmapNearestFilter : look.filter === 'Trilinear' ? THREE.LinearMipmapLinearFilter : THREE.LinearMipmapNearestFilter : point ? THREE.NearestFilter : THREE.LinearFilter;
  tex.magFilter = point ? THREE.NearestFilter : THREE.LinearFilter;
  // Going along the longer side also mixes the mipmaps, whatever the filter says.
  if (look.aniso > 1 && !point) { tex.anisotropy = look.aniso; tex.minFilter = THREE.LinearMipmapLinearFilter; }
  tex.generateMipmaps = look.mips && !own;
  tex.wrapS = WRAPS[look.wrapU]; tex.wrapT = WRAPS[look.wrapV];
  cache.set(key, tex);
  return tex;
}

const urls = new Map<string, string>();
export function thumbnail(ref: string): string {
  if (ref.startsWith(PIXELFX)) return '';
  if (!ref.startsWith('builtin:')) return ref;
  let url = urls.get(ref);
  const p = url ? undefined : builtin(ref.slice(8));
  if (p) {
    const c = document.createElement('canvas');
    c.width = c.height = p.size;
    c.getContext('2d')!.putImageData(new ImageData(p.data, p.size, p.size), 0, 0);
    urls.set(ref, url = c.toDataURL());
  }
  return url ?? '';
}
