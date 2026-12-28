import { materialMaps, meshes, shapeMap } from '../core/defaults';
import { getMesh, tangents, type MeshData } from '../core/meshes';
import { images } from '../core/images';
import { getModel, pickClip, type ModelData } from '../core/model';
import { outlineOf } from '../core/outline';
import { rootBox } from '../core/surface';
import { encodePNG, toBase64 } from '../core/png';
import type { EffectFile, ParticleSystemConfig } from '../core/types';
import { loadSheet } from '../pixelfx/library';
import { builtin, readPixels } from '../render/textures';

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
  [...new Set(systems.flatMap(meshes))].filter(ref => !ref.startsWith('builtin:')).map(ref => ({ ref, ...getMesh(ref), tangents: tangents(getMesh(ref)) }));

/** What Unity needs of the models: everything, but only the clips that play. */
export const packModels = (systems: ParticleSystemConfig[], whole: boolean) => {
  const used = systems.filter(s => !s.particles && s.source.kind === 'SkinnedMeshRenderer'), out: { ref: string; name: string; whole: boolean; nodes: ModelData['nodes']; meshes: unknown[]; clips: ModelData['clips'] }[] = [];
  for (const ref of new Set(used.map(s => s.source.model))) {
    const m = getModel(ref);
    if (!m) continue;
    const clips = new Set(used.filter(s => s.source.model === ref).flatMap(({ source: s }) => (s.playback === 'Animator' && s.states.length ? s.states.flatMap(x => (x.motion === 'BlendTree' && x.motions.length ? x.motions.map(y => y.clip) : [x.clip])) : [s.clip]).map(name => pickClip(m, name))));
    const all = whole || ref.startsWith('builtin:');
    // Unity keeps what belongs to a model under its name, so two of them must not share one.
    let name = m.name;
    for (let i = 2; all && out.some(o => o.name === name); i++) name = `${m.name} ${i}`;
    out.push({ ref, name, whole: all, nodes: all ? m.nodes : [], clips: all ? m.clips.filter(c => clips.has(c)) : [],
      meshes: all ? m.meshes.map(p => ({ ...p, mesh: { ref: '', ...p.mesh, tangents: [] }, box: p.skin && rootBox(m, p) })) : m.meshes.map(p => ({ name: p.name, skin: p.skin && { bones: [] } })) });
  }
  return out;
};

/** The geometry of Tight sprites: Unity would draw an outline of its own. */
export const packOutlines = (systems: ParticleSystemConfig[]) => [...new Set(systems.flatMap(({ particles, source: o, shape: s }) => (particles ? (s.enabled && s.shapeType === 'Sprite' && s.spriteMeshType === 'Tight' ? [s.sprite] : []) : o.kind === 'SpriteRenderer' && o.meshType === 'Tight' ? [o.sprite] : [])))]
  .flatMap(ref => { const p = images.get(ref); return p ? [{ ref, ...outlineOf(p) }] : []; });

/** The effect with every texture packed in, for the tool in unity-package/. The editor can open the file too. */
export async function exportUnity(effect: EffectFile, withModels = false): Promise<string> {
  await readPixels(effect.systems.flatMap(shapeMap));
  const packed = packModels(effect.systems, withModels), refs = new Set([...effect.systems.flatMap(materialMaps)].filter(Boolean));
  const textures = (await Promise.all([...refs].map(pack))).filter(t => t !== null);
  return JSON.stringify({ ...effect, textures, meshes: packMeshes(effect.systems), models: packed, outlines: packOutlines(effect.systems) });
}
