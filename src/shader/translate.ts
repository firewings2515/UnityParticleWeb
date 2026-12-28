import { glslType, HELPERS, mangle, Module, Writer, zero, type Field, type Type } from './hlsl';
import { DEFINES, LIBRARY } from './library';
import { Preprocessor } from './preprocess';
import { drawnPasses, ShaderError, type ShaderPass, type ShaderSource } from './shaderlab';

export interface Uniform { name: string; /** As the GLSL calls it. */ glsl: string; kind: 'float' | 'int' | 'bool' | 'vector' | 'matrix' | 'texture'; n: number }
export interface Translated {
  pass: ShaderPass;
  /** Declarations and functions, ending in `hz_run()`, which reads hz_position, hz_normal, hz_tangent, hz_color and hz_uv[4] and sets hz_clip4. */
  vertex: string;
  /** The whole fragment shader. */
  fragment: string;
  uniforms: Uniform[];
  /** Coordinates that the vertex function reads: one past the last. */
  coordinates: number;
  needsScene: boolean;
  /** What differs from Unity, for people. */
  notes: string[];
}

/** URP's own files, which library.ts stands in for. */
const KNOWN = /^Packages\/com\.unity\.(?:render-pipelines\.(?:core|universal)|shadergraph)\/|^(?:UnityCG|UnityShaderVariables|UnityInstancing|HLSLSupport|Lighting|AutoLight|UnityUI)\.cginc$/;
let library: Module | null = null, defined: Preprocessor | null = null;
function base(): { module: Module; defines: Preprocessor } {
  if (!library || !defined) {
    defined = new Preprocessor();
    for (const d of DEFINES) defined.define(d);
    library = new Module();
    library.add(defined.run(LIBRARY));
  }
  return { module: library, defines: defined };
}
/** Names the library sets itself. */
export const BUILTINS = new Set(LIBRARY.split('\n').filter(l => /^(?:float|sampler2D)[\dx]*\s[^(]*;$/.test(l)).flatMap(l => l.replace(/^\w+\s/, '').replace(';', '').split(',').map(s => s.trim())));

/** Which keywords are on, given those the material asks for. */
export function variant(code: string, wanted: readonly string[]): string[] {
  const on = new Set<string>();
  for (const m of code.matchAll(/^[ \t]*#[ \t]*pragma[ \t]+(multi_compile|shader_feature)(?:_local)?(?:_vertex|_fragment)?[ \t]+([^\n]+)$/gm)) {
    const names = m[2].trim().split(/\s+/), pick = names.find(n => wanted.includes(n));
    if (pick) on.add(pick);
    // Without a blank one, the first counts when none is asked for.
    else if (!names.some(n => /^_+$/.test(n)) && (names.length > 1 || m[1] === 'multi_compile')) on.add(names[0]);
  }
  return [...on];
}

const key = (s: string) => { const k = s.toUpperCase(); return /^(?:TEXCOORD|COLOR|SV_TARGET)$/.test(k) ? `${k}0` : k; };
interface Slot { semantic: string; type: Type; path: string; flat: boolean }

export function translate(shader: ShaderSource, keywords: readonly string[], files = new Map<string, string>()): Translated {
  const passes = drawnPasses(shader), pass = passes.find(p => /^UniversalForward/.test(p.lightMode)) ?? passes[0], notes: string[] = [];
  if (!pass) throw new ShaderError('沒有 URP 會畫出來的 Pass');
  if (passes.length > 1) notes.push(`有 ${passes.length} 個會畫出來的 Pass，目前只畫「${pass.name || '第一個'}」`);
  const { module: lib, defines } = base(), pre = new Preprocessor(files, path => KNOWN.test(path));
  for (const [k, v] of defines.macros) pre.macros.set(k, v);
  for (const k of variant(pass.code, keywords)) pre.define(`${k} 1`);
  const text = pre.run(pass.code);
  if (pre.missing.size) throw new ShaderError(`缺少引用的檔案：${[...pre.missing].join('、')}`);
  const module = new Module();
  for (const [k, v] of lib.structs) module.structs.set(k, v);
  for (const [k, v] of lib.types) module.types.set(k, v);
  for (const [k, v] of lib.globals) module.globals.set(k, v);
  for (const [k, v] of lib.functions) module.functions.set(k, v);
  module.add(text);
  const entry = (kind: string) => {
    const name = pre.pragmas.map(p => /^(\w+)\s+(\w+)/.exec(p)).find(m => m?.[1] === kind)?.[2];
    if (!name) throw new ShaderError(`沒有 #pragma ${kind}`);
    const fn = module.functions.get(name)?.[0];
    if (!fn) throw new ShaderError(`找不到函式 ${name}`);
    return fn;
  };
  if (pre.pragmas.some(p => /^(?:geometry|hull|domain)\b/.test(p))) throw new ShaderError('不支援 Geometry Shader 與 Tessellation');
  if (pre.pragmas.some(p => /^surface\b/.test(p))) throw new ShaderError('不支援 Surface Shader（URP 也不支援）');

  /** Everything with a semantic in a value, however deep. */
  const slots = (type: Type, path: string, semantic: string, flat = false): Slot[] => {
    if (type.k !== 'struct') return [{ semantic: key(semantic), type, path, flat }];
    return module.structs.get(type.name)!.flatMap((f: Field) => slots(f.type, `${path}.${mangle(f.name)}`, f.semantic, f.flat));
  };
  const whole = (t: Type) => t.k === 'num' && t.base !== 'float';
  const declare = (t: Type, name: string) => `${glslType(t)} ${name}`;

  // Vertex: from what a particle offers.
  const vs = new Writer(module, false), vertexFn = entry('vertex'), id = vs.use(vertexFn), lines: string[] = [], args: string[] = [], out: Slot[] = [];
  let coordinates = 0;
  const offered = (s: string): [string, Type] | null => {
    const m = /^TEXCOORD(\d+)$/.exec(s), four: Type = { k: 'num', base: 'float', n: 4 };
    if (m) { if (+m[1] < 4) { coordinates = Math.max(coordinates, +m[1] + 1); return [`hz_uv[${m[1]}]`, four]; } return ['vec4(0.0)', four]; }
    if (s === 'POSITION' || s === 'SV_POSITION') return ['hz_position', four];
    if (s === 'NORMAL') return ['vec4(hz_normal, 0.0)', four];
    if (s === 'TANGENT') return ['hz_tangent', four];
    if (s === 'COLOR0') return ['hz_color', four];
    if (s === 'SV_VERTEXID') return ['uint(gl_VertexID)', { k: 'num', base: 'uint', n: 1 }];
    if (s === 'SV_INSTANCEID') return ['0u', { k: 'num', base: 'uint', n: 1 }];
    return null;
  };
  vertexFn.params.filter(p => p.type.k !== 'sampler').forEach((p, i) => {
    const name = `a${i}`;
    lines.push(`${declare(p.type, name)} = ${zero(p.type, module.structs)};`);
    args.push(name);
    const all = slots(p.type, name, p.semantic, p.flat);
    if (p.way !== 'in') { out.push(...all); if (p.way === 'out') return; }
    for (const s of all) {
      const from = offered(s.semantic);
      if (from) lines.push(`${s.path} = ${vs.to({ s: from[0], t: from[1] }, s.type)};`);
      else if (s.semantic) notes.push(`頂點輸入 ${s.semantic} 粒子沒有提供，當成 0`);
    }
  });
  if (vertexFn.type.k === 'void') lines.push(`${id}(${args.join(', ')});`);
  else { lines.push(`${declare(vertexFn.type, 'r')} = ${id}(${args.join(', ')});`); out.push(...slots(vertexFn.type, 'r', vertexFn.semantic)); }
  const at = out.find(s => s.semantic === 'SV_POSITION' || s.semantic === 'POSITION');
  if (!at) throw new ShaderError('頂點函式沒有輸出 SV_POSITION');
  lines.push(`hz_clip4 = ${at.path};`);
  const passed = new Map(out.filter(s => s !== at && s.semantic).map(s => [s.semantic, s]));

  // Fragment.
  const fs = new Writer(module, true), pixelFn = entry('fragment'), pid = fs.use(pixelFn), body: string[] = [], pargs: string[] = [], colors: Slot[] = [], used = new Map<string, Slot>();
  pixelFn.params.filter(p => p.type.k !== 'sampler').forEach((p, i) => {
    const name = `a${i}`;
    body.push(`${declare(p.type, name)} = ${zero(p.type, module.structs)};`);
    pargs.push(name);
    const all = slots(p.type, name, p.semantic, p.flat);
    if (p.way === 'out') { colors.push(...all); return; }
    for (const s of all) {
      let from: { s: string; t: Type } | null = null;
      if (s.semantic === 'SV_POSITION' || s.semantic === 'VPOS') from = { s: 'vec4(gl_FragCoord.xy, 1.0 - gl_FragCoord.z, 1.0 / gl_FragCoord.w)', t: { k: 'num', base: 'float', n: 4 } };
      else if (s.semantic === 'SV_ISFRONTFACE' || s.semantic === 'FRONT_FACE_SEMANTIC') from = { s: 'gl_FrontFacing', t: { k: 'num', base: 'bool', n: 1 } };
      else if (s.semantic === 'VFACE') from = { s: '(gl_FrontFacing ? 1.0 : -1.0)', t: { k: 'num', base: 'float', n: 1 } };
      else {
        const v = passed.get(s.semantic);
        if (!v) { if (s.semantic) notes.push(`像素函式讀的 ${s.semantic} 頂點函式沒有輸出，當成 0`); continue; }
        if (v.type.k !== 'num' || v.type.rows) throw new ShaderError(`${s.semantic} 不能在頂點與像素之間傳遞`);
        used.set(s.semantic, v);
        // Fewer numbers than the reader asks for: the rest is 0.
        const need = s.type.k === 'num' ? s.type.n : 1;
        from = need > v.type.n && v.type.n > 1 ? { s: `vec${need}(v_${s.semantic}, ${Array(need - v.type.n).fill('0.0').join(', ')})`, t: { k: 'num', base: 'float', n: need } } : { s: `v_${s.semantic}`, t: v.type };
      }
      body.push(`${s.path} = ${fs.to(from, s.type)};`);
    }
  });
  if (pixelFn.type.k === 'void') body.push(`${pid}(${pargs.join(', ')});`);
  else { body.push(`${declare(pixelFn.type, 'r')} = ${pid}(${pargs.join(', ')});`); colors.push(...slots(pixelFn.type, 'r', pixelFn.semantic || (pixelFn.type.k === 'struct' ? '' : 'SV_Target'))); }
  const color = colors.find(c => c.semantic === 'SV_TARGET0' || c.semantic === 'COLOR0');
  if (!color || color.type.k !== 'num') throw new ShaderError('像素函式沒有輸出 SV_Target');
  if (colors.some(c => c.semantic === 'SV_DEPTH')) notes.push('SV_Depth 沒有作用');
  body.push(`hz_out = ${color.type.n < 4 && color.type.n > 1 ? `vec4(${color.path}, ${Array(4 - color.type.n).fill('1.0').join(', ')})` : fs.to({ s: color.path, t: color.type }, { k: 'num', base: 'float', n: 4 })};`);

  const varyings = (way: 'in' | 'out') => [...(way === 'out' ? passed : used)].filter(([k]) => used.has(k)).map(([k, s]) => `${s.flat || whole(s.type) ? 'flat ' : ''}${way} ${glslType(s.type)} v_${k};`).join('\n');
  for (const [k, s] of used) if (s.type.k === 'num' && s.type.base !== 'bool') lines.push(`v_${k} = ${s.path};`);
  const all = new Map([...vs.uniforms, ...fs.uniforms]), uniforms: Uniform[] = [];
  for (const { name, type } of all.values()) {
    if (type.k === 'tex') uniforms.push({ name, glsl: mangle(name), kind: 'texture', n: 0 });
    else if (type.k === 'num') uniforms.push({ name, glsl: mangle(name), kind: type.rows ? 'matrix' : type.n > 1 ? 'vector' : type.base === 'float' ? 'float' : type.base === 'bool' ? 'bool' : 'int', n: type.n });
    else throw new ShaderError(`不支援的全域變數 ${name}`);
  }
  notes.push(...vs.notes, ...fs.notes);
  return {
    pass, uniforms, coordinates, notes: [...new Set(notes)], needsScene: all.has('_CameraDepthTexture') || all.has('_CameraOpaqueTexture'),
    vertex: `${HELPERS(false)}\nvec4 hz_position, hz_tangent, hz_color, hz_uv[4], hz_clip4;\nvec3 hz_normal;\n${varyings('out')}\n${vs.code()}\nvoid hz_run() {\n${lines.join('\n')}\n}\n`,
    fragment: `${HELPERS(true)}\nout vec4 hz_out;\n${varyings('in')}\n${fs.code()}\nvoid main() {\n${body.join('\n')}\n}\n`,
  };
}
