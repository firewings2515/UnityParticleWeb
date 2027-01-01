// The shaders of the effect that is open, by name. Materials refer to them by that name, as in Unity.
import type { MaterialConfig, MaterialProperty, ShaderFile } from '../core/types';
import { SHADERS } from '../core/types';
import { BLAMES, keywordsOf, parseShader, ShaderError, type Blame, type ShaderProp, type ShaderSource } from './shaderlab';
import { translate, type Lost, type Translation } from './translate';

export type Loaded = { source: string; shader: ShaderSource; error?: undefined } | { source: string; error: string; blame: Blame; shader?: undefined };
let files: readonly ShaderFile[] = [];
let known = new Map<string, Loaded>();
let includes = new Map<string, string>();
let lost: Lost = new Map();
let results = new Map<string, Result>();
export type Result = { ok: Translation; error?: undefined } | { ok?: undefined; error: string; blame: Blame };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const blameOf = (e: unknown): Blame => (e instanceof ShaderError ? e.blame : 'web');
export const isInclude = (f: { name: string }) => /\.(?:hlsl|cginc|glslinc|cg|hlslinc|inc)$/i.test(f.name);
const NONE = { graph: '這是 Shader Graph，設定檔裡沒有 Unity 為它產生的程式碼；請更新匯出工具後重新匯出', none: '這個 shader 是 Unity 內建或已編譯的，匯出時拿不到原始碼' };
/** Why a shader cannot be used, with whose limit that is. */
export const reason = (r: { error: string; blame: Blame }) => `【${BLAMES[r.blame]}】${r.error}`;

/** Takes the place of all those from before. What did not change is not read again. */
export function setShaders(list: readonly ShaderFile[]) {
  if (list.length === files.length && list.every((f, i) => f.name === files[i].name && f.source === files[i].source && f.kind === files[i].kind && JSON.stringify(f.lost) === JSON.stringify(files[i].lost))) return;
  const next = new Map<string, Loaded>();
  for (const f of list) {
    if (isInclude(f)) continue;
    if (f.kind) { next.set(f.name, { source: f.source, error: NONE[f.kind], blame: f.kind === 'graph' ? 'file' : 'web' }); continue; }
    const old = known.get(f.name);
    if (old?.source === f.source && f.source) { next.set(f.name, old); continue; }
    try { next.set(f.name, { source: f.source, shader: parseShader(f.source) }); } catch (e) { next.set(f.name, { source: f.source, error: message(e), blame: blameOf(e) }); }
  }
  files = list.map(f => ({ ...f })); known = next; results = new Map();
  includes = new Map(list.filter(isInclude).map(f => [f.name, f.source]));
  lost = new Map(list.map(f => [f.name, f.lost]));
}
export const shaderNames = () => [...known.keys()];
export const loaded = (name: string): Loaded | undefined => known.get(name);
export const isCustom = (m: MaterialConfig) => !(SHADERS as readonly string[]).includes(m.shader);

/** What a new material of the shader starts with. */
export function propertyDefault(p: ShaderProp): MaterialProperty {
  return { name: p.name, value: isTexture(p) ? [1, 1, 0, 0] : Array.isArray(p.value) ? [...p.value] : [typeof p.value === 'number' ? p.value : 0], texture: '', linear: p.attributes.includes('Normal') || p.value === 'bump' };
}
/**
 * A Shader Graph whose material may choose its surface keeps the choice and what follows from it side by side. Unity works out the latter whenever a material changes;
 * here that is done for one that says nothing of its blending, such as a new one. Null for all others.
 */
function surfaceOf(m: MaterialConfig): { values: Record<string, number>; keywords: string[] } | null {
  const props = known.get(m.shader)?.shader?.props;
  if (!props || !['_Surface', '_SrcBlend', '_QueueControl'].every(n => props.some(p => p.name === n)) || m.properties.some(p => p.name === '_SrcBlend')) return null;
  const at = (name: string) => m.properties.find(p => p.name === name)?.value[0] ?? Number(props.find(p => p.name === name)?.value ?? 0);
  // Alpha, Premultiply, Additive, Multiply: factors by number, of the colour and of alpha.
  const see = at('_Surface') > 0.5, kind = at('_Blend'), clip = at('_AlphaClip') >= 0.5, write = at('_ZWriteControl'), f = !see ? [1, 0, 1, 0] : [[5, 10, 1, 10], [1, 10, 1, 10], [5, 1, 1, 1], [2, 0, 0, 1]][kind] ?? [5, 10, 1, 10];
  const keep = see && at('_BlendModePreserveSpecular') > 0 && kind !== 1 && kind !== 3;
  return {
    values: { _SrcBlend: keep ? 1 : f[0], _DstBlend: f[1], _SrcBlendAlpha: f[2], _DstBlendAlpha: f[3], _ZWrite: +(write === 1 || (write !== 2 && !see)), _AlphaToMask: +(clip && !see) },
    keywords: [see && '_SURFACE_TYPE_TRANSPARENT', clip && '_ALPHATEST_ON', keep && '_ALPHAPREMULTIPLY_ON', see && kind === 3 && '_ALPHAMODULATE_ON'].filter(k => k !== false),
  };
}
const SETTLED = new Set(['_SrcBlend', '_DstBlend', '_SrcBlendAlpha', '_DstBlendAlpha', '_ZWrite', '_AlphaToMask']);
export function propertyOf(m: MaterialConfig, p: ShaderProp): MaterialProperty {
  const own = m.properties.find(x => x.name === p.name), first = propertyDefault(p);
  if (!own && SETTLED.has(p.name)) { const v = surfaceOf(m)?.values[p.name]; if (v !== undefined) first.value = [v]; }
  // A place for a normal map never takes colours.
  return !own ? first : first.linear && !own.linear ? { ...own, linear: true } : own;
}
export const isTexture = (p: ShaderProp) => p.kind === '2D' || p.kind === 'Cube';

/** The properties of a material whose shader is the effect's own, with everything filled in. */
export function propertiesOf(m: MaterialConfig): { prop: ShaderProp; at: MaterialProperty }[] {
  return isCustom(m) ? known.get(m.shader)?.shader?.props.map(prop => ({ prop, at: propertyOf(m, prop) })) ?? [] : [];
}
export function keywords(m: MaterialConfig): string[] {
  const s = known.get(m.shader)?.shader;
  return s ? [...new Set([...keywordsOf(s.props, p => propertyOf(m, p).value[0]), ...surfaceOf(m)?.keywords ?? [], ...m.keywords])] : [];
}
export function shaderResult(m: MaterialConfig): Result {
  const l = known.get(m.shader);
  if (!l) return { error: `特效裡沒有 shader「${m.shader}」`, blame: 'file' };
  if (l.error !== undefined) return { error: l.error, blame: l.blame };
  const on = keywords(m), key = `${m.shader}\n${on.join(' ')}`;
  let r = results.get(key);
  if (!r) { try { r = { ok: translate(l.shader!, on, includes, lost) }; } catch (e) { r = { error: message(e), blame: blameOf(e) }; } results.set(key, r); }
  return r;
}
/** A translation that the graphics card refused: its materials turn magenta, as in Unity. True if one of the shaders here was it. */
export function refuse(fragment: string, why: string): boolean {
  let found = false;
  for (const [key, r] of results) if (r.ok?.passes.some(p => fragment.includes(p.fragment.trim()))) { results.set(key, { error: `轉換後無法編譯：${why}`, blame: 'web' }); found = true; }
  return found;
}
export const renderQueue = (m: MaterialConfig) => (isCustom(m) ? Math.min(5000, Math.max(0, (known.get(m.shader)?.shader?.queue ?? 3000) + m.queueOffset)) : 3000 + Math.min(50, Math.max(-50, m.queueOffset)));
