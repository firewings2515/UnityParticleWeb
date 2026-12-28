import { models } from '../core/model';
import { loadModel } from '../render/modelLoader';

/** KayKit's skeleton (CC0, not part of the repository; docs/BENCH.md tells where it is from), read from both kinds of file. */
export const CHARACTERS = [['fbx', 'model:00000000000000f1', 'external/models/kaykit/Skeleton_Minion.fbx'], ['glb', 'model:00000000000000b1', 'external/models/kaykit/Skeleton_Minion.glb']] as const;

/** Reads those that are there. Without their pictures: Unity would get them scaled down by other means. */
export async function loadCharacters(read: (path: string) => Promise<ArrayBuffer | null>) {
  await Promise.all(CHARACTERS.map(async ([, ref, path]) => {
    const file = models.has(ref) ? null : await read(path);
    if (!file) return;
    const m = await loadModel(file, path.split('/').pop()!);
    for (const p of m.meshes) for (const l of p.looks) { l.map = ''; l.color = { r: 0.8, g: 0.7, b: 0.5, a: 1 }; }
    models.set(ref, m);
  }));
}
