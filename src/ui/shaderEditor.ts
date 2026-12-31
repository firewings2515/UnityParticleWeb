// The Inspector's part for shaders of the effect's own: choosing them, their properties, what the particles hand them.
import { DEFAULT_STREAMS, SHADERS, TRAIL_STREAMS, VERTEX_STREAMS } from '../core/types';
import type { CustomDataStream, EffectFile, MaterialConfig, MaterialProperty, ParticleSystemConfig, VertexStream } from '../core/types';
import { MAX_SHADERS, useEffect } from '../core/defaults';
import { withLook } from '../core/textureRef';
import { layout } from '../render/customMaterial';
import { isInclude, isTexture, loaded, propertyDefault, propertyOf, reason, renderQueue, shaderResult } from '../shader/registry';
import { choices, parseShader, switches, type ShaderProp, type ShaderSource } from '../shader/shaderlab';
import { h } from './dom';
import { check, minMax, minMaxGradient, num, numberInput, row, select, slider, toHex, type Ctx } from './fields';

const MAX_SOURCE = 4 * 1024 * 1024;
type Rows = (HTMLElement | null)[];
export interface Host { ctx: Ctx; effect: () => EffectFile; notify: (msg: string) => void; texture: (label: string, o: MaterialProperty, none: string) => HTMLElement }

const short = (name: string) => name.replace('Universal Render Pipeline/Particles/', 'URP / Particles / ');
const hint = (text: string, bad = false) => h('p', { className: bad ? 'hint inset bad' : 'hint inset' }, text);

/** Reads .shader files and what they include into the effect. The name of the last shader among them, if any. */
export async function addShaders(files: Iterable<File>, effect: EffectFile): Promise<string> {
  const fresh: { name: string; source: string }[] = [];
  let last = '';
  for (const f of files) {
    if (f.size > MAX_SOURCE) throw new Error(`${f.name} 超過 4 MB`);
    const source = await f.text();
    if (isInclude(f)) { fresh.push({ name: f.name, source }); continue; }
    let name: string;
    try { name = parseShader(source).name; } catch (e) { throw new Error(`${f.name}：${(e as Error).message}`); }
    if (!name.trim() || name.length > 200) throw new Error(`${f.name}：shader 沒有可用的名稱`);
    if ((SHADERS as readonly string[]).includes(name)) throw new Error(`「${name}」和內建的 shader 同名`);
    fresh.push({ name, source }); last = name;
  }
  const next = [...effect.shaders.filter(s => !fresh.some(x => x.name === s.name)), ...fresh];
  if (next.length > MAX_SHADERS) throw new Error(`最多 ${MAX_SHADERS} 個 shader 檔`);
  effect.shaders = next;
  useEffect(effect);
  return last;
}

export function shaderPicker(host: Host, m: MaterialConfig): HTMLElement {
  const { ctx, effect, notify } = host, own = effect().shaders.filter(s => !isInclude(s)).map(s => s.name);
  const pick = h('select', { ariaLabel: 'Shader' }, ...SHADERS.map(n => h('option', { value: n }, short(n))), ...own.map(n => h('option', { value: n }, n)), h('option', { value: '\n' }, '上傳 .shader…'));
  const file = h('input', { type: 'file', accept: '.shader,.hlsl,.cginc,.glslinc,.cg,.hlslinc,.inc', multiple: true, hidden: true });
  const set = (name: string) => { m.shader = name; ctx.change(); ctx.rebuild(); };
  pick.value = m.shader;
  pick.onchange = () => { if (pick.value !== '\n') return set(pick.value); pick.value = m.shader; file.click(); };
  file.onchange = async () => {
    if (!file.files?.length) return;
    const now = effect();
    try {
      const name = await addShaders(file.files, now);
      if (effect() !== now) return;
      if (name) m.shader = name;
      ctx.change(); ctx.rebuild();
      const r = shaderResult(m);
      if (name) notify(r.error !== undefined ? `已加入 ${name}，但無法使用：${reason(r)}` : `已加入 ${name}`);
    } catch (e) { notify((e as Error).message); }
  };
  const drop = own.includes(m.shader) && h('button', { className: 'narrow', title: '從特效移除這個 shader，用到它的材質改回 Unlit', ariaLabel: '移除 shader', onclick: () => {
    const e = effect(), gone = m.shader;
    e.shaders = e.shaders.filter(s => s.name !== gone);
    if (e.shaders.every(isInclude)) e.shaders = [];
    for (const { renderer: r } of e.systems) for (const k of [r.material, r.trailMaterial]) if (k.shader === gone) k.shader = SHADERS[0];
    useEffect(e); ctx.change(); ctx.rebuild();
  } }, '−');
  return row('Shader', h('div', { className: 'with-caret' }, pick, drop, file));
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** A colour, with its strength where it may go beyond 1. Unity keeps such ones linear. */
function colour(label: string, p: ShaderProp, now: () => number[], set: (v: number[]) => void): HTMLElement[] {
  const hdr = p.attributes.includes('HDR'), stops = () => { const m = Math.max(...now().slice(0, 3)); return hdr && m > 1 ? Math.log2(m) : 0; };
  const base = () => { const [r, g, b] = now().map(v => { const x = v / 2 ** stops(); return hdr ? toGamma(Math.max(0, x)) : x; }); return { r, g, b }; };
  const pick = h('input', { type: 'color', value: toHex(base()), ariaLabel: label });
  pick.oninput = () => {
    const n = parseInt(pick.value.slice(1), 16), k = 2 ** stops();
    set([...[n >> 16, (n >> 8) & 255, n & 255].map(v => (hdr ? toLinear(v / 255) * k : v / 255)), now()[3] ?? 1]);
  };
  const a = numberInput(() => now()[3] ?? 1, v => set([...now().slice(0, 3), v]), { min: 0, max: 1, step: 0.05, label: `${label} alpha` });
  const out = [row(label, h('div', { className: 'split color' }, pick, h('span', { className: 'axis' }, 'A'), a), p.name)];
  if (hdr) out.push(row('　Intensity', numberInput(stops, v => { const k = 2 ** (v - stops()); set([...now().slice(0, 3).map(x => x * k), now()[3] ?? 1]); pick.value = toHex(base()); }, { min: 0, max: 10, step: 0.1, label: `${label} Intensity` }), 'HDR 強度，每加 1 亮度加倍'));
  return out;
}

function property(host: Host, m: MaterialConfig, p: ShaderProp): Rows {
  const { ctx } = host, at = () => propertyOf(m, p), label = p.label || p.name;
  // What was never touched stays out of the material, so that it follows the shader's own start.
  const own = () => { let o = m.properties.find(x => x.name === p.name); if (!o) m.properties.push(o = propertyDefault(p)); return o; };
  const set = (v: number[]) => { own().value = v; ctx.change(); };
  const is = (name: string) => p.attributes.some(a => a === name || a.startsWith(`${name}(`));
  const title = p.attributes.map(a => /^Header\((.*)\)$/.exec(a)?.[1]).find(Boolean), head = title ? h('div', { className: 'sub-head' }, title) : null;
  if (p.kind === 'Other') return [head, row(label, h('span', { className: 'value' }, '不支援這種貼圖'), p.name)];
  if (isTexture(p)) {
    const first = typeof p.value === 'string' && p.value ? p.value : 'gray', forced = propertyDefault(p).linear;
    const holder = { get texture() { return at().texture; }, set texture(v: string) { own().texture = p.kind === 'Cube' ? withLook(v, { cube: true }) : v; } } as MaterialProperty;
    const pair = (name: string, i: number) => row(name, h('div', { className: 'split' }, ...[0, 1].map(k => numberInput(() => at().value[i + k] ?? (i ? 0 : 1), v => { const now = [1, 1, 0, 0].map((d, j) => at().value[j] ?? d); now[i + k] = v; set(now); }, { step: 0.05, label: `${label} ${name.trim()} ${'XY'[k]}` }))));
    const srgb = { get v() { return !at().linear; }, set v(on: boolean) { own().linear = !on; } };
    return [head, host.texture(label, holder, `None（${first}）`), p.kind === 'Cube' ? hint('Cubemap：一張圖橫排六個面，順序是 +X、-X、+Y、-Y、+Z、-Z') : null, ...(p.kind === 'Cube' || is('NoScaleOffset') ? [] : [pair('　Tiling', 0), pair('　Offset', 2)]),
      !forced && at().texture ? check(ctx, '　sRGB', srgb, 'v', '貼圖裡存的是顏色；遮罩、扭曲這類存數值的貼圖要關閉，和 Unity 的 sRGB (Color Texture) 相同') : null];
  }
  if (p.kind === 'Color') return [head, ...colour(label, p, () => at().value, set)];
  if (p.kind === 'Vector') return [head, row(label, h('div', { className: 'split' }, ...[0, 1, 2, 3].map(k => numberInput(() => at().value[k] ?? 0, v => { const now = [0, 1, 2, 3].map(j => at().value[j] ?? 0); now[k] = v; set(now); }, { label: `${label} ${'XYZW'[k]}` }))), p.name)];
  const list = choices(p), one = { get v() { return at().value[0]; }, set v(n: number) { own().value = [n]; } };
  if (list) {
    const pick = h('select', { ariaLabel: label }, ...list.map(o => h('option', { value: String(o.value) }, o.label)), list.some(o => o.value === one.v) ? '' : h('option', { value: String(one.v) }, String(one.v)));
    pick.value = String(one.v);
    pick.onchange = () => { set([+pick.value]); ctx.rebuild(); };
    return [head, row(label, pick, p.name)];
  }
  if (is('Toggle') || is('MaterialToggle') || is('ToggleOff') || is('ToggleUI')) return [head, check(ctx, label, { get v() { return one.v !== 0; }, set v(on: boolean) { one.v = on ? 1 : 0; } }, 'v', p.name, true)];
  const int = p.kind === 'Int' || is('IntRange');
  return [head, p.kind === 'Range' && !int ? slider(ctx, label, one, 'v', p.min, p.max, p.name) : num(ctx, label, one, 'v', { int, step: int ? undefined : 0.01, ...(p.kind === 'Range' ? { min: p.min, max: p.max } : {}) }, p.name)];
}

/** Keywords without a property. Unity shows them in the Debug view of a material, or behind the shader's own inspector. */
function keywordRows(ctx: Ctx, m: MaterialConfig, s: ShaderSource): Rows {
  const sets = switches(s);
  if (!sets.length) return [];
  return [h('div', { className: 'sub-head' }, 'Shader Keywords'), hint('這些開關沒有綁在屬性上，在 Unity 由 shader 自己的 Inspector 或程式切換'), ...sets.map(({ names, blank }) => {
    const now = names.find(n => m.keywords.includes(n)) ?? '';
    const set = (to: string) => { m.keywords = [...m.keywords.filter(k => !names.includes(k)), ...(to ? [to] : [])]; ctx.change(); ctx.rebuild(); };
    if (names.length === 1) return check(ctx, names[0], { get v() { return !!now; }, set v(on: boolean) { set(on ? names[0] : ''); } }, 'v');
    const pick = h('select', { ariaLabel: names[0] }, ...(blank ? [h('option', { value: '' }, '（關）')] : []), ...names.map(n => h('option', { value: n }, n)));
    pick.value = now || (blank ? '' : names[0]);
    pick.onchange = () => set(pick.value);
    return row(names[0].replace(/_[^_]*$/, '') || names[0], pick);
  })];
}

/** What a material shows below its shader. */
export function shaderRows(host: Host, m: MaterialConfig): Rows {
  const l = loaded(m.shader), r = shaderResult(m);
  return [
    r.error !== undefined ? hint(`無法使用這個 shader，畫面以洋紅色代替：${reason(r)}`, true) : null,
    ...(r.ok?.notes.map(n => hint(n)) ?? []),
    ...(l?.shader?.props.filter(p => !p.attributes.includes('HideInInspector')).flatMap(p => property(host, m, p)) ?? []),
    ...(l?.shader ? keywordRows(host.ctx, m, l.shader) : []),
    num(host.ctx, 'Render Queue 加減', m, 'queueOffset', { int: true, min: -5000, max: 5000 }, `加在 shader 自己的 Render Queue 上，現在是 ${renderQueue(m)}；要當半透明畫就要超過 2500。Order in Layer 相同時，數字大的畫在上面`),
  ];
}

export function customDataRows(ctx: Ctx, s: ParticleSystemConfig): Rows {
  const part = (name: string, d: CustomDataStream): Rows => [
    h('div', { className: 'sub-head' }, name),
    select(ctx, 'Mode', d, 'customMode', ['Disabled', 'Vector', 'Color'], {}, true),
    d.customMode === 'Vector' ? num(ctx, 'Number of Components', { get v() { return d.components; }, set v(n: number) { d.components = Math.min(4, Math.max(1, Math.round(n))); ctx.rebuild(); } }, 'v', { int: true, min: 1, max: 4 }) : null,
    ...(d.customMode === 'Vector' ? (['x', 'y', 'z', 'w'] as const).slice(0, d.components).map(k => minMax(ctx, k.toUpperCase(), d[k], { signed: true })) : []),
    d.customMode === 'Color' ? minMaxGradient(ctx, 'Color', d.color, false, 'shader 收到的是未轉換的數值，不像粒子顏色會轉成 linear') : null,
  ];
  return [...part('Custom1', s.customData.custom1), ...part('Custom2', s.customData.custom2),
    s.renderer.customStreams && s.renderer.vertexStreams.some(v => v.startsWith('Custom')) ? null : hint('要在 Renderer 開啟 Custom Vertex Streams 並加入 Custom1 或 Custom2，shader 才讀得到')];
}

const spaced = (v: string) => v.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/(Custom\d|Random|Size)([XYZW]+)$/, '$1.$2');
export function streamRows(ctx: Ctx, r: ParticleSystemConfig['renderer'], trail = false): Rows {
  const key = trail ? 'trailVertexStreams' : 'vertexStreams', on = trail ? 'customTrailStreams' : 'customStreams';
  const top = check(ctx, trail ? 'Custom Trail Vertex Streams' : 'Custom Vertex Streams', r, on, '決定 shader 的 TEXCOORD 收到哪些粒子資料；順序要和 shader 一致。只對自訂 shader 有作用', true);
  if (!r[on]) return [top];
  const list = r[key], places = layout(list), t = shaderResult(trail ? r.trailMaterial : r.material).ok, given = Math.ceil(list.reduce((n, v) => n + VERTEX_STREAMS[v], 0) / 4);
  const apply = (next: VertexStream[]) => { r[key] = next; ctx.change(); ctx.rebuild(); };
  const swap = (i: number, j: number) => { const next = [...list]; [next[i], next[j]] = [next[j], next[i]]; apply(next); };
  const add = h('select', { ariaLabel: '加入 Vertex Stream' }, h('option', { value: '' }, '＋ 加入…'), ...(Object.keys(VERTEX_STREAMS) as VertexStream[]).filter(v => !list.includes(v) && (trail || !TRAIL_STREAMS.includes(v))).map(v => h('option', { value: v }, spaced(v))));
  add.onchange = () => { if (add.value) apply([...list, add.value as VertexStream]); };
  const step = (text: string, name: string, off: boolean, go: () => void) => h('button', { className: 'caret', ariaLabel: name, title: name, disabled: off, onclick: go }, text);
  return [top, h('div', { className: 'burst' }, ...list.map((v, i) => h('div', { className: 'stream' }, h('span', {}, spaced(v)), h('code', {}, places[i]),
    step('▴', `${spaced(v)} 往上移`, !i, () => swap(i, i - 1)), step('▾', `${spaced(v)} 往下移`, i === list.length - 1, () => swap(i, i + 1)), step('−', `移除 ${spaced(v)}`, false, () => apply(list.filter(x => x !== v))))),
    h('div', { className: 'split' }, add, h('button', { onclick: () => apply([...DEFAULT_STREAMS]) }, '重設'))),
    t && t.coordinates > given ? hint(`shader 會讀到 TEXCOORD${t.coordinates - 1}，目前的資料只排到 ${given ? `TEXCOORD${given - 1}` : '沒有 TEXCOORD'}；讀不到的部分會重複前一組`) : null,
    t && !list.includes('Color') ? hint('沒有 Color，shader 會把粒子顏色當成白色') : null];
}
