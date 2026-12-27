import { describe, expect, it } from 'vitest';
import { parseEffect } from '../src/core/defaults';
import { encodePNG } from '../src/core/png';
import { PRESETS } from '../src/core/presets';
import { exportUnity } from '../src/unity/exportUnity';

describe('export to Unity', () => {
  it('packs each texture once, and the editor can open the file again', async () => {
    const effect = PRESETS['火焰 Fire'](), text = await exportUnity(effect), file = JSON.parse(text);
    expect(file.textures.map((t: { ref: string }) => t.ref).sort()).toEqual(['builtin:Default-Particle', 'builtin:Flame 4x4']);
    expect(parseEffect(text)).toEqual(effect);
  });
  it('leaves uploaded PNGs where they are', async () => {
    const effect = PRESETS['Particle System（預設）'](), mat = effect.systems[0].renderer.material;
    mat.baseMap = 'data:image/png;base64,AAAA'; mat.emissionMap = '';
    const file = JSON.parse(await exportUnity(effect));
    expect(file.textures).toEqual([]);
    expect(file.systems[0].renderer.material.baseMap).toBe(mat.baseMap);
  });
  it('keeps the colour of transparent pixels in a PNG', async () => {
    const png = await encodePNG(2, 1, [10, 20, 30, 0, 40, 50, 60, 255]), view = new DataView(png.buffer);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([2, 1]);
    // The pixels follow the 33 bytes of signature and header, after a length and a type of 4 bytes each.
    const data = new Blob([png.slice(41, 41 + view.getUint32(33))]).stream().pipeThrough(new DecompressionStream('deflate'));
    expect([...new Uint8Array(await new Response(data).arrayBuffer())]).toEqual([0, 10, 20, 30, 0, 40, 50, 60, 255]);
  });
});
