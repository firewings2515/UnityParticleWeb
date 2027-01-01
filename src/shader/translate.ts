import type { ShaderFile } from '../core/types';
import { glslType, HELPERS, mangle, Module, Writer, zero, type Field, type Type } from './hlsl';
import { DEFINES, LATE, INSTANCED, LIBRARY } from './library';
import { Preprocessor } from './preprocess';
import { BUILTIN_FILES, isPartly } from './builtin';
import { GRAPH_DEFINES, GRAPH_FILES, GRAPH_LIBRARY } from './graph';
import { drawnPasses, legacyPass, ShaderError, stripComments, type ShaderPass, type ShaderSource } from './shaderlab';

export interface Uniform { name: string; /** As the GLSL calls it. */ glsl: string; kind: 'float' | 'int' | 'bool' | 'vector' | 'matrix' | 'texture' | 'cube'; n: number }
/** All that is drawn of a shader, in order. */
export interface Translation { passes: Translated[]; /** Coordinates that any of them reads. */ coordinates: number; notes: string[] }
export interface Translated {
  pass: ShaderPass;
  /** Declarations and functions, ending in `hz_run()`, which reads hz_position, hz_normal, hz_tangent, hz_color and hz_uv[8] and sets hz_clip4. */
  vertex: string;
  /** The whole fragment shader. */
  fragment: string;
  uniforms: Uniform[];
  /** Coordinates that the vertex function reads: one past the last. */
  coordinates: number;
  /** Reads hz_object, the way from the space of the particle to the world, and hz_unobject, the way back. */
  instanced: boolean;
  needsScene: boolean;
  /** What differs from Unity, for people. */
  notes: string[];
}

/** URP's own files, which library.ts stands in for. */
const KNOWN = /^Packages\/com\.unity\.(?:render-pipelines\.(?:core|universal)|shadergraph)\/|^(?:UnityShaderVariables|UnityInstancing|HLSLSupport)\.cginc$/;
interface Base { module: Module; defines: Preprocessor }
const bases: Base[] = [];
function base(instanced: boolean): Base {
  return bases[+instanced] ??= (() => {
    const defines = new Preprocessor(), module = new Module();
    for (const d of instanced ? [...DEFINES, ...GRAPH_DEFINES, ...INSTANCED] : [...DEFINES, ...GRAPH_DEFINES]) defines.define(d);
    module.add(defines.run(LIBRARY + GRAPH_LIBRARY));
    return { module, defines };
  })();
}
/** Whether Unity draws its meshes with GPU instancing, where the space of the object is that of the single particle. */
const INSTANCING = /^[ \t]*#[ \t]*pragma[ \t]+instancing_options[ \t][^\n]*\bprocedural[ \t]*:/m;
/** Given by the vertex shader, not by the material. */
const OBJECT = ['unity_ObjectToWorld', 'unity_WorldToObject'];

/** Which keywords are on, given those the material asks for. */
export function variant(code: string, wanted: readonly string[]): string[] {
  const on = new Set<string>();
  // Measured: with these Unity lets the light around in, though URP has no such pass.
  if (/^[ \t]*#[ \t]*pragma[ \t]+multi_compile_fwdbase(?:alpha)?\b/m.test(code)) { on.add('DIRECTIONAL'); on.add('LIGHTPROBE_SH'); }
  // The pass for further lights starts with a point light.
  if (/^[ \t]*#[ \t]*pragma[ \t]+multi_compile_fwdadd(?:_fullshadows)?\b/m.test(code)) on.add('POINT');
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

export function translate(shader: ShaderSource, keywords: readonly string[], files = new Map<string, string>(), lost: Lost = new Map()): Translation {
  const old = legacyPass(shader), notes: string[] = [];
  if (old) throw new ShaderError(`LightMode「${old.lightMode}」是 Built-in 管線的 Pass，URP 不支援（Unity 編輯器裡也是洋紅色）`, 'unity');
  const passes = drawnPasses(shader).map((p, i) => { try { return onePass(p, keywords, files, lost, shader.name); } catch (e) { throw e instanceof ShaderError && i ? new ShaderError(`Pass「${p.name || i + 1}」：${e.message}`, e.blame) : e; } });
  if (!passes.length) notes.push(shader.passes.some(p => p.grab) ? '有 GrabPass，URP 不支援：這個 shader 在 Unity 裡不會畫出來，還會讓後面的畫面變黑' : `沒有 URP 會畫出來的 Pass（LightMode：${[...new Set(shader.passes.map(p => p.lightMode || '未指定'))].join('、')}），在 Unity 裡也看不到，除非專案另外加了 Renderer Feature`);
  for (const p of shader.passes) if (p.from) notes.push(`UsePass「${p.from}」沒有畫：它在另一個 shader 裡`);
  if (passes.some(p => p.pass.state.stencil)) notes.push('Stencil 設定沒有作用');
  return { passes, notes: [...new Set([...notes, ...passes.flatMap(p => p.notes)])], coordinates: Math.max(0, ...passes.map(p => p.coordinates)) };
}

/** Which side is seen. For Cull Front three.js turns the winding order over, and defines FLIP_SIDED in that variant of the program: what it then calls the front is the back. */
const FRONT = `#ifdef FLIP_SIDED
#define hz_front (!gl_FrontFacing)
#else
#define hz_front gl_FrontFacing
#endif`;
const SURFACE = '這是 Built-in 管線的 Surface Shader，URP 不支援（Unity 裡也是洋紅色）';

/** What the exporter noted of each file, by its name; nothing for files that came another way. */
export type Lost = ReadonlyMap<string, ShaderFile['lost']>;
const last = (path: string) => path.split(/[\\/]/).at(-1)!;
/** Says what is missing, how deep it was asked for, and where on its way it was lost. Only names: folders are nobody's business. */
function absent(path: string, chain: readonly string[], noted: ShaderFile['lost']): string {
  const why = noted?.find(l => l.path === path)?.why, where = `缺少引用的檔案 ${last(path)}（第 ${chain.length + 1} 層：${['shader', ...chain, last(path)].join(' → ')}）`;
  return `${where}：${why === 'unity' || /^Packages\/com\.unity\./i.test(path) ? '這是 Unity 自己的檔案，網頁還沒有收錄' : why === 'missing' ? 'Unity 專案裡就找不到這個檔案' : why === 'unreadable' ? '匯出時檔案打不開'
    : noted ? '匯出時漏掉了，請用新版工具重新匯出' : '特效檔裡沒有它。請把它一起上傳，或用新版匯出工具重新匯出'}`;
}

function onePass(pass: ShaderPass, keywords: readonly string[], files: Map<string, string>, lost: Lost, shaderName: string): Translated {
  const instanced = INSTANCING.test(pass.code), pre = new Preprocessor(new Map([...BUILTIN_FILES, ...files]), path => KNOWN.test(path), GRAPH_FILES);
  try { return written(pass, keywords, lost, shaderName, instanced, pre); } catch (e) {
    const partly = [...pre.found].filter(n => isPartly(n) && !files.has(n));
    // What is unknown may come from a file of which only a part is here.
    throw e instanceof ShaderError && partly.length && /不認得|找不到|不支援函式/.test(e.message) ? new ShaderError(`${e.message}。這個 shader 引用的 Unity 檔案中，網頁只收錄了一部分的有 ${partly.join('、')}；缺的不一定就定義在這些檔案裡`, e.blame) : e;
  }
}

function written(pass: ShaderPass, keywords: readonly string[], lost: Lost, shaderName: string, instanced: boolean, pre: Preprocessor): Translated {
  const notes: string[] = [], { module: lib, defines } = base(instanced);
  for (const [k, v] of defines.macros) pre.macros.set(k, v);
  // 2.5 unless the shader says otherwise.
  const target = /^[ \t]*#[ \t]*pragma[ \t]+target[ \t]+(\d)\.(\d)/m.exec(pass.code);
  pre.define(`SHADER_TARGET ${target ? target[1] + target[2] : 25}`);
  for (const k of variant(pass.code, keywords)) pre.define(`${k} 1`);
  // Before what it includes: some of that may be missing, or stop with an #error of its own.
  if (/^[ \t]*#[ \t]*pragma[ \t]+surface\b/m.test(stripComments(pass.code))) throw new ShaderError(SURFACE, 'unity');
  const text = pre.run(pass.code);
  // Before anything is read closely: such code uses what is not there, and would fail for a reason that says little.
  if (pre.pragmas.some(p => /^surface\b/.test(p))) throw new ShaderError(SURFACE, 'unity');
  if (pre.pragmas.some(p => /^(?:geometry|hull|domain)\b/.test(p))) throw new ShaderError('不支援 Geometry Shader 與 Tessellation');
  if (pre.missing.size) throw new ShaderError([...pre.missing].map(([path, chain]) => absent(path, chain, lost.get(chain.at(-1) ?? shaderName))).join('；'), 'file');
  if (pre.macros.has('_CLEARCOAT') || pre.macros.has('_CLEARCOATMAP')) notes.push('Clear Coat 沒有作用');
  const module = new Module();
  for (const [k, v] of lib.structs) module.structs.set(k, v);
  for (const [k, v] of lib.types) module.types.set(k, v);
  for (const [k, v] of lib.globals) module.globals.set(k, v);
  for (const [k, v] of lib.functions) module.functions.set(k, v);
  module.add(pre.run(LATE));
  module.add(text);
  const entry = (kind: string) => {
    const name = pre.pragmas.map(p => /^(\w+)\s+(\w+)/.exec(p)).find(m => m?.[1] === kind)?.[2];
    if (!name) throw new ShaderError(`沒有 #pragma ${kind}`);
    const fn = module.functions.get(name)?.[0];
    if (!fn) { const from = pre.skipped.filter(p => !/\/ShaderLibrary\//.test(p)); throw new ShaderError(`找不到${kind === 'vertex' ? '頂點' : '像素'}函式 ${name}${from.length ? `。它可能在 Unity 自己的檔案裡（${from.map(p => p.split('/').at(-1)).join('、')}），網頁沒有收錄；URP 內建粒子 shader 請直接選用` : ''}`); }
    return fn;
  };

  /** Everything with a semantic in a value, however deep. */
  const slots = (type: Type, path: string, semantic: string, flat = false): Slot[] => {
    // It would translate, but brought the browser's graphics process down when it was tried.
    if (type.k === 'array' && semantic) throw new ShaderError(`不支援用陣列當輸入或輸出（${semantic}），請改成分開的欄位`);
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
    if (m) { if (+m[1] < 8) { coordinates = Math.max(coordinates, +m[1] + 1); return [`hz_uv[${m[1]}]`, four]; } return ['vec4(0.0)', four]; }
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
      else if (s.semantic === 'SV_ISFRONTFACE' || s.semantic === 'FRONT_FACE_SEMANTIC') from = { s: 'hz_front', t: { k: 'num', base: 'bool', n: 1 } };
      else if (s.semantic === 'VFACE') from = { s: '(hz_front ? 1.0 : -1.0)', t: { k: 'num', base: 'float', n: 1 } };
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
  lines.unshift(...vs.start()); body.unshift(...fs.start());
  const all = new Map([...vs.uniforms, ...fs.uniforms]), uniforms: Uniform[] = [], places = new Map([vs, fs].flatMap(w => [...w.uniforms.values()].map(g => [w.uniform(g.name), g] as const)));
  // They come along from the vertices, each row a column as all matrices do.
  let vertexCode = vs.code(), fragmentCode = fs.code();
  if (instanced) OBJECT.forEach((name, i) => {
    const line = `uniform mat4x4 ${mangle(name)};`, own = ['hz_object', 'hz_unobject'][i];
    vertexCode = vertexCode.replace(line, `#define ${mangle(name)} ${own}`);
    if (!fragmentCode.includes(line)) return;
    fragmentCode = fragmentCode.replace(line, `flat in mat4 v_${own};\n#define ${mangle(name)} v_${own}`);
    vertexCode = `flat out mat4 v_${own};\n${vertexCode}`; lines.push(`v_${own} = ${own};`);
  });
  for (const [glsl, { name, type }] of places) {
    if (instanced && OBJECT.includes(name) && glsl === mangle(name)) continue;
    if (glsl !== mangle(name) && (OBJECT.includes(name) || type.k === 'tex')) throw new ShaderError(`不支援改寫 ${name}`);
    if (type.k === 'tex') uniforms.push({ name, glsl, kind: type.cube ? 'cube' : 'texture', n: 0 });
    else if (type.k === 'num') uniforms.push({ name, glsl, kind: type.rows ? 'matrix' : type.n > 1 ? 'vector' : type.base === 'float' ? 'float' : type.base === 'bool' ? 'bool' : 'int', n: type.n });
    else throw new ShaderError(`不支援的全域變數 ${name}`);
  }
  notes.push(...vs.notes, ...fs.notes);
  return {
    pass, uniforms, coordinates, instanced, notes: [...new Set(notes)], needsScene: all.has('_CameraDepthTexture') || all.has('_CameraOpaqueTexture'),
    vertex: `${HELPERS(false)}\nvec4 hz_position, hz_tangent, hz_color, hz_uv[8], hz_clip4;\nvec3 hz_normal;\nmat4 hz_object, hz_unobject;\n${varyings('out')}\n${vertexCode}\nvoid hz_run() {\n${lines.join('\n')}\n}\n`,
    fragment: `${HELPERS(true)}\n${FRONT}\nout vec4 hz_out;\n${varyings('in')}\n${fragmentCode}\nvoid main() {\n${body.join('\n')}\n}\n`,
  };
}
