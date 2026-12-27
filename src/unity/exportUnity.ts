import { materialMaps, meshes } from '../core/defaults';
import { getMesh, tangents, type MeshData } from '../core/meshes';
import { encodePNG, toBase64 } from '../core/png';
import type { EffectFile, ParticleSystemConfig } from '../core/types';
import { loadSheet } from '../pixelfx/library';
import { builtin } from '../render/textures';

/** `ref` is the material's baseMap or emissionMap as written in `systems`. */
interface PackedTexture { ref: string; name: string; point: boolean; png: string }

async function pack(ref: string): Promise<PackedTexture | null> {
  if (ref.startsWith('builtin:')) {
    const p = builtin(ref.slice(8));
    if (!p) throw new Error(`找不到內建貼圖 ${ref.slice(8)}`);
    return { ref, name: ref.slice(8), point: false, png: toBase64(await encodePNG(p.size, p.size, p.data)) };
  }
  if (ref.startsWith('pixelfx:')) {
    const { w, h, data } = await loadSheet(ref.slice(8));
    return { ref, name: ref.slice(8).replace('/', ' '), point: true, png: toBase64(await encodePNG(w, h, data)) };
  }
  if (!ref.startsWith('data:image/webp')) return null; // PNG and JPEG go as they are
  const image = await createImageBitmap(await (await fetch(ref)).blob(), { premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
  c.drawImage(image, 0, 0);
  return { ref, name: 'Texture', point: false, png: toBase64(await encodePNG(image.width, image.height, c.getImageData(0, 0, image.width, image.height).data)) };
}

/** Meshes that Unity does not have itself. */
export const packMeshes = (systems: ParticleSystemConfig[]): ({ ref: string; tangents: number[] } & MeshData)[] =>
  [...new Set(systems.filter(s => s.particles).flatMap(meshes))].filter(ref => !ref.startsWith('builtin:')).map(ref => ({ ref, ...getMesh(ref), tangents: tangents(getMesh(ref)) }));

/** The effect with every texture packed in, for the tool in unity-package/. The editor can open the file too. */
export async function exportUnity(effect: EffectFile): Promise<string> {
  const refs = new Set(effect.systems.flatMap(materialMaps).filter(Boolean));
  const textures = (await Promise.all([...refs].map(pack))).filter(t => t !== null);
  return JSON.stringify({ ...effect, textures, meshes: packMeshes(effect.systems) });
}
