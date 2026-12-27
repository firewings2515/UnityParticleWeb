const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });

/** Lossless, unlike a canvas, which drops the colour of transparent pixels. Rows run from the top. */
export async function encodePNG(w: number, h: number, rgba: ArrayLike<number>): Promise<Uint8Array<ArrayBuffer>> {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let i = 0, o = y * (w * 4 + 1) + 1; i < w * 4; i++) raw[o + i] = rgba[y * w * 4 + i];
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const head = new Uint8Array(13), view = new DataView(head.buffer);
  view.setUint32(0, w); view.setUint32(4, h); head.set([8, 6], 8);
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(data.length + 12), v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    let c = 0xffffffff;
    for (let i = 4; i < data.length + 8; i++) c = TABLE[(c ^ out[i]) & 255] ^ (c >>> 8);
    v.setUint32(data.length + 8, ~c >>> 0);
    return out;
  };
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))];
  return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
