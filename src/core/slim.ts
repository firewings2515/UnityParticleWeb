import { defaultBurst, defaultCollider, defaultField, defaultPlane, defaultSprite, defaultState, defaultSubEmitter, defaultSystem, parseEffect } from './defaults';
import type { EffectFile } from './types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** What the entries of these lists start with. */
export const ENTRIES: Record<string, () => unknown> = { bursts: defaultBurst, planes: defaultPlane, colliders: defaultCollider, fields: defaultField, items: defaultSubEmitter, sprites: () => defaultSprite(), states: () => defaultState() };
/** The order of the fields says nothing. */
const same = (a: unknown, b: unknown): boolean => {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return Object.is(a, b);
  const x = Object.keys(a), y = Object.keys(b);
  return Array.isArray(a) === Array.isArray(b) && x.length === y.length && x.every(k => k in b && same((a as Obj)[k], (b as Obj)[k]));
};

function differs(v: unknown, plain: unknown): unknown {
  // A gradient is read as a whole.
  if (!isObj(v) || !isObj(plain) || 'colorKeys' in v) return v;
  const out: Obj = {};
  for (const [k, now] of Object.entries(v)) {
    if (same(now, plain[k])) continue;
    out[k] = Array.isArray(now) && ENTRIES[k] ? now.map(e => { const d = differs(e, ENTRIES[k]()); /* One without a name is named by its place. */ return isObj(d) && isObj(e) && 'name' in e ? { name: e.name, ...d } : d; }) : differs(now, plain[k]);
  }
  // Without its mode a value is read as a constant, whatever the default is.
  if ('mode' in v) return { mode: v.mode, ...out, ...(v.mode === 'TwoConstants' ? { constantMin: v.constantMin, constantMax: v.constantMax } : {}) };
  return out;
}

/** The effect with only what differs from a new particle system: short enough to read and to write by hand, and the same effect when it is loaded. */
export function slim(e: EffectFile): Obj {
  const plain = defaultSystem(), out: Obj = { format: e.format, version: e.version, name: e.name };
  if (!same(e.sortingLayers, ['Default'])) out.sortingLayers = e.sortingLayers;
  out.systems = e.systems.map(s => ({ name: s.name, ...differs(s, plain) as Obj }));
  if (e.shaders.length) out.shaders = e.shaders;
  // Anything lost here would be lost without a word.
  if (!same(parseEffect(JSON.stringify(out)), parseEffect(JSON.stringify(e)))) throw new Error('精簡後的特效和原本不同');
  return out;
}
