import { models, parseModel, type ModelData } from '../core/model';
import type { EffectFile } from '../core/types';
import { loadModel } from './modelLoader';

// An effect only names its models by a hash of their file. The browser keeps the models themselves; a saved file carries them along.

const MAX_FILE = 64 * 1024 * 1024;
const own = (ref: string) => ref.startsWith('model:');
export const modelRefs = (effect: EffectFile): string[] => [...new Set(effect.systems.filter(s => !s.particles && s.source.kind === 'SkinnedMeshRenderer').map(s => s.source.model).filter(own))];

function open(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const r = indexedDB.open('unity-particle-web', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('models');
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, what: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((done, fail) => {
      const t = db.transaction('models', mode), r = what(t.objectStore('models'));
      t.oncomplete = () => done(r.result);
      t.onerror = t.onabort = () => fail(t.error ?? r.error);
    });
  } finally { db.close(); }
}

/** Makes a model available now and after a reload. False if the browser could not keep it. */
export async function keepModel(ref: string, m: ModelData): Promise<boolean> {
  models.set(ref, m);
  try { await run('readwrite', s => s.put(m, ref)); return true; } catch { return false; }
}

/** Reads an FBX or GLB that the user picked and gives back its reference. */
export async function addModel(file: File): Promise<{ ref: string; kept: boolean }> {
  if (!/\.(fbx|glb)$/i.test(file.name)) throw new Error('只能讀取 FBX 或 GLB');
  if (file.size > MAX_FILE) throw new Error('模型超過 64 MB，請先簡化');
  const bytes = await file.arrayBuffer(), hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const ref = `model:${Array.from(hash.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('')}`;
  return { ref, kept: await keepModel(ref, models.get(ref) ?? await loadModel(bytes, file.name)) };
}

/** Fetches what the effect needs and is not at hand. Tells which came and which this browser does not have. */
export async function fetchModels(effect: EffectFile): Promise<{ came: string[]; lost: string[] }> {
  const came: string[] = [], lost: string[] = [];
  for (const ref of modelRefs(effect)) {
    if (models.has(ref)) continue;
    const m = parseModel(await run('readonly', s => s.get(ref)).catch(() => undefined));
    if (m) { models.set(ref, m); came.push(ref); } else lost.push(ref);
  }
  return { came, lost };
}

/** Drops kept models that the effect does not use. */
export async function tidyModels(effect: EffectFile) {
  const used = new Set(modelRefs(effect));
  try { for (const k of await run('readonly', s => s.getAllKeys())) if (!used.has(String(k)) && !models.has(String(k))) await run('readwrite', s => s.delete(k)); } catch { /* They only take space. */ }
}

/** The effect as a file, with its models. */
export function writeFile(effect: EffectFile): string {
  const text = JSON.stringify(effect, null, 2), list = modelRefs(effect).filter(r => models.has(r));
  // Numbers by the thousand do not get a line each.
  return list.length ? `${text.slice(0, text.lastIndexOf('}')).trimEnd()},\n  "savedModels": {${list.map(r => `\n    ${JSON.stringify(r)}: ${JSON.stringify(models.get(r))}`).join(',')}\n  }\n}` : text;
}
/** Takes the models out of a file that `writeFile` made. */
export async function readModels(json: string): Promise<boolean> {
  const all = (JSON.parse(json) as { savedModels?: Record<string, unknown> } | null)?.savedModels;
  let kept = true;
  for (const [ref, raw] of Object.entries(all && typeof all === 'object' ? all : {})) {
    const m = own(ref) ? parseModel(raw) : undefined;
    if (m) kept = await keepModel(ref, m) && kept;
  }
  return kept;
}
