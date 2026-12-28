import * as THREE from 'three';
import { images } from '../core/images';
import type { ParticleSystemConfig } from '../core/types';
import { getTexture } from './textures';

type Sheet = ParticleSystemConfig['textureSheetAnimation'];
/** Width and height of a picture, or null as long as it is not there. */
export function sheetSize(ref: string): [number, number] | null {
  if (!ref) return null;
  const p = images.get(ref) ?? (getTexture(ref).image as { width?: number; height?: number } | undefined);
  return p?.width && p.height && !(ref.startsWith('pixelfx:') && p.width === 1) ? [p.width, p.height] : null;
}

const NOTHING = new THREE.DataTexture(new Float32Array([0, 0, 0, 0, 1, 1, 0, 0]), 1, 2, THREE.RGBAFormat, THREE.FloatType);
NOTHING.needsUpdate = true;
const tables = new Map<string, THREE.DataTexture>();
/** For the shader: two rows with a texel for each sprite. Null if the system does not go by sprites. */
export function spriteTable(t: Sheet, size: [number, number] | null): THREE.DataTexture | null {
  if (!t.enabled || t.sheetMode !== 'Sprites') return null;
  // Measured: without any sprites every corner has the same place on the texture.
  if (!t.sprites.length || !size) return NOTHING;
  const [w, h] = size, key = [w, h, ...t.sprites.flatMap(s => [s.x, s.y, s.width, s.height, s.pivot.x, s.pivot.y])].join();
  let made = tables.get(key);
  if (made) return made;
  // What reaches over the edge is cut off, as the importer does.
  const list = t.sprites.map(s => ({ ...s, width: Math.max(1, Math.min(s.width, w - s.x)), height: Math.max(1, Math.min(s.height, h - s.y)) }));
  const n = list.length, data = new Float32Array(n * 8), full = list[0].width;
  list.forEach((s, i) => {
    data.set([s.x / w, s.y / h, s.width / w, s.height / h], i * 4);
    data.set([s.width / full, s.height / full, 0.5 - s.pivot.x, 0.5 - s.pivot.y], (n + i) * 4);
  });
  made = new THREE.DataTexture(data, n, 2, THREE.RGBAFormat, THREE.FloatType);
  made.needsUpdate = true;
  // Dragging a number makes many of these.
  if (tables.size > 64) { for (const x of tables.values()) x.dispose(); tables.clear(); }
  tables.set(key, made);
  return made;
}
