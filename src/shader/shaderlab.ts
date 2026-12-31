// Reads the parts of a Unity .shader file: its properties, and the passes with their render state and HLSL.

/** Where the trouble is: Unity's URP cannot draw it either, a file is not there, or it is only this web version that cannot. */
export type Blame = 'unity' | 'file' | 'web';
export const BLAMES: Record<Blame, string> = { unity: 'Unity 的 URP 也不能用', file: '缺少檔案', web: '網頁還不支援' };
export class ShaderError extends Error { constructor(message: string, readonly blame: Blame = 'web') { super(message); } }

export interface ShaderProp {
  name: string; label: string;
  kind: 'Float' | 'Range' | 'Int' | 'Color' | 'Vector' | '2D' | 'Cube' | 'Other';
  min: number; max: number;
  /** A number, four numbers, or for a texture the name of the plain one it starts with. */
  value: number | number[] | string;
  /** As written between the square brackets. */
  attributes: string[];
}
export interface ShaderPass {
  name: string; lightMode: string;
  /** Render state by command, in lower case: "blend" -> "SrcAlpha One". */
  state: Record<string, string>;
  code: string;
  /** A GrabPass, which draws nothing in URP, or the name of a pass taken from another shader. */
  grab?: boolean; from?: string;
}
export interface ShaderSource { name: string; props: ShaderProp[]; queue: number; passes: ShaderPass[]; amplify: boolean }

/** Without comments; what is in quotes stays, and so do the line breaks. */
export function stripComments(s: string): string {
  return s.replace(/"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => (m[0] === '"' ? m : m.replace(/[^\n]+/g, ' ')));
}

const QUEUES: Record<string, number> = { background: 1000, geometry: 2000, alphatest: 2450, transparent: 3000, overlay: 4000 };
const STATES = new Set(['blend', 'blendop', 'zwrite', 'ztest', 'cull', 'colormask', 'offset', 'alphatomask', 'zclip', 'lighting', 'fog', 'lod', 'conservative']);

/** Walks through the file: words, quoted text and single signs. */
class Reader {
  at = 0;
  constructor(readonly s: string) {}
  space() { while (this.at < this.s.length && /\s/.test(this.s[this.at])) this.at++; }
  peek(): string {
    const at = this.at, t = this.next();
    this.at = at;
    return t;
  }
  next(): string {
    this.space();
    const m = /^(?:"[^"\n]*"|[A-Za-z_]\w*|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[\s\S])/.exec(this.s.slice(this.at, this.at + 4000));
    if (!m) return '';
    this.at += m[0].length;
    return m[0];
  }
  want(t: string) { const got = this.next(); if (got !== t) throw new ShaderError(`第 ${this.line()} 行應該是「${t}」，讀到「${got || '檔案結尾'}」`); }
  line() { return this.s.slice(0, this.at).split('\n').length; }
  text() { const t = this.next(); if (t[0] !== '"') throw new ShaderError(`第 ${this.line()} 行應該是引號裡的文字`); return t.slice(1, -1); }
  /** What belongs to a command of the render state. Several may share a line. */
  command() { const m = /^[^\n}]*?(?=[\n}]|$|\s(?:Blend|BlendOp|ZWrite|ZTest|Cull|ColorMask|Offset|AlphaToMask|ZClip|Lighting|Fog|LOD|Conservative|Tags|Name|Stencil|Pass|GrabPass|UsePass|SubShader|Category|HLSLPROGRAM|CGPROGRAM|HLSLINCLUDE|CGINCLUDE)\b)/i.exec(this.s.slice(this.at))![0]; this.at += m.length; return m.trim(); }
  until(end: RegExp) {
    const m = end.exec(this.s.slice(this.at));
    if (!m) throw new ShaderError(`第 ${this.line()} 行的 shader 程式沒有結尾`);
    const t = this.s.slice(this.at, this.at + m.index);
    this.at += m.index + m[0].length;
    return t;
  }
  /** Past a block that has just been opened. */
  skip() { for (let depth = 1; depth > 0;) { const t = this.next(); if (!t) throw new ShaderError('大括號沒有配對'); if (t === '{') depth++; else if (t === '}') depth--; } }
}

function properties(r: Reader): ShaderProp[] {
  const out: ShaderProp[] = [];
  r.want('{');
  while (r.peek() !== '}') {
    const attributes: string[] = [];
    while (r.peek() === '[') { r.next(); const m = /^(?:[^\]"]|"[^"]*")*/.exec(r.s.slice(r.at))![0]; r.at += m.length; r.want(']'); attributes.push(m.trim()); }
    if (r.peek() === '}') break;
    const name = r.next();
    if (!/^\w+$/.test(name)) throw new ShaderError(`第 ${r.line()} 行的屬性名稱讀不懂：${name || '檔案結尾'}`);
    r.want('(');
    const label = r.text();
    r.want(',');
    const type = r.next().toLowerCase(), p: ShaderProp = { name, label, kind: 'Other', min: -Infinity, max: Infinity, value: 0, attributes };
    if (type === 'range') { p.kind = 'Range'; r.want('('); p.min = +r.next(); r.want(','); p.max = +r.next(); r.want(')'); }
    else if (type === '2') { const t = r.next(); p.kind = t.toLowerCase() === 'd' ? '2D' : 'Other'; }
    else if (type === 'float' || type === 'int' || type === 'integer') p.kind = type === 'float' ? 'Float' : 'Int';
    else if (type === 'cube') p.kind = 'Cube';
    else if (type === 'color') p.kind = 'Color';
    else if (type === 'vector') p.kind = 'Vector';
    while (r.peek() !== ')') r.next();
    r.want(')'); r.want('=');
    if (p.kind === 'Color' || p.kind === 'Vector') {
      const v: number[] = [];
      r.want('(');
      while (r.peek() !== ')') { const t = r.next(); if (!t) throw new ShaderError('屬性沒有寫完'); if (t !== ',') v.push(+t); }
      r.want(')');
      while (v.length < 4) v.push(p.kind === 'Color' ? 1 : 0);
      p.value = v.map(x => (Number.isFinite(x) ? x : 0)).slice(0, 4);
    } else if (p.kind === '2D' || p.kind === 'Cube' || p.kind === 'Other') {
      if (r.peek()[0] === '"') { p.value = r.text(); if (r.peek() === '{') { r.next(); r.skip(); } }
      else r.next();
    } else p.value = +r.next() || 0;
    out.push(p);
  }
  r.want('}');
  return out;
}

function tags(r: Reader): Record<string, string> {
  const out: Record<string, string> = {};
  r.want('{');
  while (r.peek() !== '}') { const k = r.text(); r.want('='); out[k.toLowerCase()] = r.text(); }
  r.want('}');
  return out;
}

interface SubShader { tags: Record<string, string>; passes: ShaderPass[]; common: string }
const START = /^(?:HLSL|CG)(PROGRAM|INCLUDE)$/, END = /\bEND(?:HLSL|CG)\b/;

/** A command of the render state, wherever it may stand. */
function stateful(r: Reader, word: string, state: Record<string, string>): boolean {
  const w = word.toLowerCase();
  if (w === 'stencil') { r.want('{'); r.skip(); state.stencil = 'on'; return true; }
  if (!STATES.has(w)) return false;
  // Fog { Mode Off }
  if (r.peek() === '{') { r.next(); r.skip(); return true; }
  state[w] = r.command();
  return true;
}
function readPass(r: Reader, common: string, state: Record<string, string>): ShaderPass {
  const pass: ShaderPass = { name: '', lightMode: '', state: { ...state }, code: '' };
  let own = '';
  r.want('{');
  for (;;) {
    const w = r.next(), l = w.toLowerCase();
    if (!w) throw new ShaderError('大括號沒有配對');
    if (w === '}') break;
    if (l === 'name') pass.name = r.text();
    else if (l === 'tags') pass.lightMode = tags(r).lightmode ?? '';
    else if (START.test(w)) own += r.until(END) + '\n';
    else if (!stateful(r, w, pass.state) && w === '{') r.skip();
  }
  pass.code = common + '\n' + own;
  return pass;
}
function readSub(r: Reader, shared: string, outer: Record<string, string>, given: Record<string, string>): SubShader {
  const sub: SubShader = { tags: { ...given }, passes: [], common: shared }, state = { ...outer };
  r.want('{');
  for (;;) {
    const w = r.next(), l = w.toLowerCase();
    if (!w) throw new ShaderError('大括號沒有配對');
    if (w === '}') {
      // What the passes do not say themselves they have from here.
      for (const p of sub.passes) if (!p.grab) p.lightMode ||= sub.tags.lightmode ?? '';
      return sub;
    }
    if (l === 'tags') Object.assign(sub.tags, tags(r));
    else if (START.test(w)) sub.common += r.until(END);
    else if (l === 'pass') sub.passes.push(readPass(r, sub.common, state));
    else if (l === 'grabpass') { r.want('{'); r.skip(); sub.passes.push({ name: 'GrabPass', lightMode: '', state: {}, code: '', grab: true }); }
    else if (l === 'usepass') { const from = r.text(); sub.passes.push({ name: from, lightMode: 'UsePass', state: {}, code: '', from }); }
    else if (!stateful(r, w, state) && w === '{') r.skip();
  }
}

export function parseShader(file: string): ShaderSource {
  const amplify = /ASEBEGIN|Made with Amplify Shader Editor/.test(file);
  const r = new Reader(stripComments(file.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')));
  if (r.next().toLowerCase() !== 'shader') throw new ShaderError('這不是 Unity 的 .shader 檔');
  const name = r.text(), subs: SubShader[] = [];
  let props: ShaderProp[] = [], shared = '';
  // A Category only hands its render state and tags to what is inside.
  const inside = (outer: Record<string, string>, given: Record<string, string>, depth: number) => {
    const state = { ...outer }, tag = { ...given };
    if (depth > 8) throw new ShaderError('Category 巢狀太深');
    r.want('{');
    for (;;) {
      const word = r.next(), low = word.toLowerCase();
      if (!word || word === '}') break;
      if (low === 'properties') props = properties(r);
      else if (START.test(word)) shared += r.until(END);
      else if (low === 'category') inside(state, tag, depth + 1);
      else if (low === 'tags') Object.assign(tag, tags(r));
      else if (low === 'subshader') subs.push(readSub(r, shared, state, tag));
      else if (!stateful(r, word, state) && word === '{') r.skip();
    }
  };
  inside({}, {}, 0);
  // The first one that does not ask for another pipeline; if all do, the first (measured, docs/BENCH.md).
  const sub = subs.find(s => !s.tags.renderpipeline || s.tags.renderpipeline === 'UniversalPipeline') ?? subs[0];
  if (sub && /#\s*pragma\s+surface\b/.test(sub.common)) throw new ShaderError('這是 Built-in 的 Surface Shader，URP 不支援（Unity 裡也是洋紅色）');
  if (!sub?.passes.length) throw new ShaderError('檔案裡沒有可以執行的 Pass');
  const q = /^\s*([A-Za-z]+)\s*([+-]\s*\d+)?/.exec(sub.tags.queue ?? '');
  return { name, props, queue: (QUEUES[q?.[1].toLowerCase() ?? ''] ?? 2000) + (q?.[2] ? +q[2].replace(/\s/g, '') : 0), passes: sub.passes, amplify };
}

/** What URP draws of a shader along with the scene: one pass at most for each of these, in this order (measured, docs/BENCH.md). */
const DRAWN: readonly (readonly string[])[] = [['', 'SRPDefaultUnlit'], ['UniversalForward'], ['UniversalForwardOnly']];
/** Passes of the Built-in Render Pipeline, over which URP paints its magenta. */
const LEGACY = ['Always', 'ForwardBase', 'PrepassBase', 'Vertex', 'VertexLMRGBM', 'VertexLM'];
export const drawnPasses = (s: ShaderSource): ShaderPass[] => DRAWN.flatMap(modes => s.passes.find(p => modes.includes(p.lightMode)) ?? []).filter(p => !p.grab);
export const legacyPass = (s: ShaderSource): ShaderPass | undefined => s.passes.find(p => LEGACY.includes(p.lightMode));

const upper = (s: string) => s.toUpperCase().replace(/\s/g, '_');
/** The keyword a switch in the material turns on, as Unity's own drawers do. */
export function keywordsOf(props: ShaderProp[], value: (p: ShaderProp) => number): string[] {
  const out: string[] = [];
  for (const p of props) for (const a of p.attributes) {
    const m = /^(\w+)\s*(?:\((.*)\))?$/.exec(a), args = (m?.[2] ?? '').split(',').map(x => x.trim()).filter(Boolean), on = value(p);
    if (m?.[1] === 'Toggle' || m?.[1] === 'MaterialToggle') { if (on !== 0) out.push(args[0] ?? `${p.name.toUpperCase()}_ON`); }
    else if (m?.[1] === 'ToggleOff') { if (on === 0) out.push(args[0] ?? `${p.name.toUpperCase()}_OFF`); }
    else if (m?.[1] === 'KeywordEnum') { const k = args[Math.round(on)]; if (k) out.push(`${p.name.toUpperCase()}_${upper(k)}`); }
  }
  return out;
}
/** Sets of keywords that no property switches: in Unity the shader's own inspector or a script does. */
export function switches(s: ShaderSource): { names: string[]; blank: boolean }[] {
  const bound = new Set(s.props.flatMap(p => p.attributes.flatMap(a => {
    const m = /^(\w+)\s*(?:\((.*)\))?$/.exec(a), args = (m?.[2] ?? '').split(',').map(x => x.trim()).filter(Boolean), up = p.name.toUpperCase();
    return m?.[1] === 'Toggle' || m?.[1] === 'MaterialToggle' ? [args[0] ?? `${up}_ON`] : m?.[1] === 'ToggleOff' ? [args[0] ?? `${up}_OFF`] : m?.[1] === 'KeywordEnum' ? args.map(x => `${up}_${upper(x)}`) : [];
  })));
  const out = new Map<string, { names: string[]; blank: boolean }>();
  for (const { code } of drawnPasses(s)) for (const m of code.matchAll(/^[ \t]*#[ \t]*pragma[ \t]+(?:shader_feature(?:_local)?|multi_compile_local)(?:_vertex|_fragment)?[ \t]+([^\n]+)$/gm)) {
    const all = m[1].trim().split(/\s+/), names = all.filter(n => /^\w*[A-Za-z]\w*$/.test(n));
    if (names.length && !names.some(n => bound.has(n))) out.set(names.join(' '), { names, blank: names.length < all.length || names.length === 1 });
  }
  return [...out.values()];
}
/** What a drop-down of the material offers, if it is one. */
export function choices(p: ShaderProp): { label: string; value: number }[] | null {
  for (const a of p.attributes) {
    const m = /^(\w+)\s*\((.*)\)$/.exec(a), args = (m?.[2] ?? '').split(',').map(x => x.trim());
    if (m?.[1] === 'KeywordEnum') return args.map((label, value) => ({ label, value }));
    if (m?.[1] !== 'Enum') continue;
    if (args.length === 1) return ENUMS[args[0].split('.').at(-1)!]?.map(([label, value]) => ({ label, value })) ?? null;
    return args.flatMap((label, i) => (i % 2 ? [] : [{ label, value: +args[i + 1] }]));
  }
  return null;
}
const ENUMS: Record<string, [string, number][]> = {
  CullMode: [['Off', 0], ['Front', 1], ['Back', 2]],
  CompareFunction: ['Disabled', 'Never', 'Less', 'Equal', 'LessEqual', 'Greater', 'NotEqual', 'GreaterEqual', 'Always'].map((n, i) => [n, i]),
  BlendMode: ['Zero', 'One', 'DstColor', 'SrcColor', 'OneMinusDstColor', 'SrcAlpha', 'OneMinusSrcColor', 'DstAlpha', 'OneMinusDstAlpha', 'SrcAlphaSaturate', 'OneMinusSrcAlpha'].map((n, i) => [n, i]),
  BlendOp: ['Add', 'Subtract', 'ReverseSubtract', 'Min', 'Max'].map((n, i) => [n, i]),
};

export interface RenderState { /** Four of Unity's BlendMode numbers, or null for no blending. */ blend: [number, number, number, number] | null; op: number; zWrite: boolean; zTest: number; cull: number; colorMask: boolean; offset: [number, number] }
/** The render state of a pass. It may name properties of the material: `Blend SrcAlpha [_Dst]`. */
export function renderState(pass: ShaderPass, value: (name: string) => number): RenderState {
  const parts = (key: string): string[] => (pass.state[key] ?? '').match(/\[\s*\w+\s*\]|[-+.\w]+|,/g) ?? [];
  const pick = (t: string | undefined, names: [string, number][], other: number) => {
    if (!t) return other;
    const ref = /^\[\s*(\w+)\s*\]$/.exec(t);
    if (ref) return Math.round(value(ref[1]));
    return names.find(([n]) => n.toLowerCase() === t.toLowerCase())?.[1] ?? (Number.isFinite(+t) ? +t : other);
  };
  const b: string[] = parts('blend'), cut = b.indexOf(','), all = b.filter(t => t !== ','), factors = all.map(t => pick(t, ENUMS.BlendMode, 1));
  const blend = !all.length || /^off$/i.test(all[0]) || (all.length > 1 && factors[0] === 1 && factors[1] === 0) ? null
    : (cut > 0 ? factors.slice(0, 4) : [factors[0], factors[1], factors[0], factors[1]]) as RenderState['blend'];
  const flag = [['Off', 0], ['On', 1]] as [string, number][];
  const offset = parts('offset').filter(t => t !== ',').map(t => { const ref = /^\[\s*(\w+)\s*\]$/.exec(t); return ref ? value(ref[1]) : +t || 0; });
  return {
    blend, op: pick(parts('blendop')[0], ENUMS.BlendOp, 0), zWrite: pick(parts('zwrite')[0], flag, 1) !== 0,
    zTest: pick(parts('ztest')[0], [...ENUMS.CompareFunction, ['LEqual', 4], ['GEqual', 7], ['Off', 0]], 4), cull: pick(parts('cull')[0], ENUMS.CullMode, 2),
    colorMask: parts('colormask')[0] !== '0', offset: [offset[0] ?? 0, offset[1] ?? 0],
  };
}
