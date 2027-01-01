// Turns HLSL into GLSL ES 3.00. Only what the two entry points reach is looked at, so that the rest of a file may hold anything.
// HLSL converts numbers on its own where GLSL does not, so every expression carries its type.
// A matrix is stored turned over: GLSL's columns hold HLSL's rows, so `m[1]` and the constructors mean the same in both.
import { ShaderError } from './shaderlab';

type Base = 'float' | 'int' | 'uint' | 'bool';
export type Type =
  | { k: 'num'; base: Base; n: number; /** Rows of a matrix. */ rows?: number }
  | { k: 'struct'; name: string } | { k: 'array'; of: Type; size: number } | { k: 'tex'; cube?: boolean } | { k: 'sampler' }
  /** UnityTexture2D and UnityTextureCube: a picture with its numbers, which GLSL cannot keep together; UnitySamplerState. */
  | { k: 'map'; cube?: boolean } | { k: 'state' } | { k: 'void' };
const num = (base: Base, n = 1): Type => ({ k: 'num', base, n });
const F = num('float'), F2 = num('float', 2), F3 = num('float', 3), F4 = num('float', 4), I = num('int'), B = num('bool'), VOID: Type = { k: 'void' };

interface Tok { t: 'id' | 'num' | 'op' | 'str' | 'end'; v: string; line: number }
const OPS = /^(?:<<=|>>=|\+\+|--|&&|\|\||<<|>>|[-+*/%&|^=!<>]=|::|[-+*/%&|^=!<>?:;,.(){}[\]~#@])/;
function lex(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0, line = 1;
  while (i < s.length) {
    const c = s[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    const rest = s.slice(i, i + 200);
    let m = /^[A-Za-z_]\w*/.exec(rest);
    if (m) { out.push({ t: 'id', v: m[0], line }); i += m[0].length; continue; }
    m = /^(?:0[xX][0-9a-fA-F]+[uU]?|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?[fFhHlLuU]*)/.exec(rest);
    if (m) { out.push({ t: 'num', v: m[0], line }); i += m[0].length; continue; }
    m = /^"[^"]*"/.exec(rest);
    if (m) { out.push({ t: 'str', v: m[0], line }); i += m[0].length; continue; }
    m = OPS.exec(rest);
    if (!m) throw new ShaderError(`讀不懂的符號「${c}」`);
    out.push({ t: 'op', v: m[0], line }); i += m[0].length;
  }
  out.push({ t: 'end', v: '', line });
  return out;
}

type Expr =
  | { k: 'num'; v: string } | { k: 'id'; v: string } | { k: 'call'; f: string; on?: Expr; args: Expr[]; line: number } | { k: 'new'; type: Type; args: Expr[] } | { k: 'cast'; type: Type; e: Expr }
  | { k: 'un'; op: string; e: Expr; post?: boolean } | { k: 'bin'; op: string; a: Expr; b: Expr } | { k: 'set'; op: string; a: Expr; b: Expr } | { k: 'if'; c: Expr; a: Expr; b: Expr }
  | { k: 'dot'; e: Expr; name: string } | { k: 'at'; e: Expr; i: Expr } | { k: 'list'; items: Expr[] };
interface Var { name: string; type: Type; init?: Expr }
type Stmt =
  | { k: 'vars'; vars: Var[] } | { k: 'expr'; e: Expr } | { k: 'block'; body: Stmt[] } | { k: 'if'; c: Expr; a: Stmt; b?: Stmt } | { k: 'for'; init?: Stmt; c?: Expr; step?: Expr; body: Stmt }
  | { k: 'while'; c: Expr; body: Stmt } | { k: 'do'; c: Expr; body: Stmt } | { k: 'return'; e?: Expr } | { k: 'word'; v: string } | { k: 'switch'; e: Expr; body: (Stmt | { k: 'case'; e?: Expr })[] };
export interface Param { name: string; type: Type; way: 'in' | 'out' | 'inout'; semantic: string; init?: Expr; flat?: boolean }
interface Fn { name: string; type: Type; params: Param[]; semantic: string; from: number; tokens: Tok[]; id: string; known: Map<string, Type> }
interface Global { name: string; type: Type; init?: Expr; constant: boolean; fixed: boolean }
export interface Field { name: string; type: Type; semantic: string; flat: boolean }

const QUALIFIERS = new Set(['const', 'static', 'uniform', 'extern', 'inline', 'precise', 'row_major', 'column_major', 'nointerpolation', 'linear', 'centroid', 'noperspective', 'sample', 'in', 'out', 'inout', 'volatile', 'shared', 'groupshared', 'unorm', 'snorm', 'globallycoherent', 'half_precision']);
const BASES: Record<string, Base> = { float: 'float', half: 'float', fixed: 'float', real: 'float', double: 'float', min16float: 'float', min10float: 'float', int: 'int', min16int: 'int', min12int: 'int', uint: 'uint', dword: 'uint', min16uint: 'uint', bool: 'bool' };
const CUBES = /^(?:samplerCUBE|TextureCube)(?:_float|_half)?$/;
const TEXTURES = /^(?:sampler2D(?:_float|_half)?|sampler|Texture2D(?:_float|_half)?)$/, STATES = /^(?:SamplerState|SamplerComparisonState|sampler_state)$/;
const UNSUPPORTED = /^(?:Texture(?:3D|1D|2DArray|2DMS|CubeArray)|sampler(?:3D|1D)|Texture2DArray|(?:RW)?(?:StructuredBuffer|Buffer|ByteAddressBuffer|Texture\w*)|AppendStructuredBuffer|InputPatch|OutputPatch|TriangleStream|LineStream|PointStream)$/;

const BUNDLES: Record<string, Type> = { UnityTexture2D: { k: 'map' }, UnityTextureCube: { k: 'map', cube: true }, UnitySamplerState: { k: 'state' }, UnityTexture3D: { k: 'struct', name: '!Texture3D' }, UnityTexture2DArray: { k: 'struct', name: '!Texture2DArray' } };

/** `float a[] = { 1, 2 }`: as many as are given. */
function sized(t: Type, init?: Expr): Type {
  if (t.k !== 'array' || t.size) return t;
  if (init?.k !== 'list') throw new ShaderError('陣列沒有寫大小');
  return { ...t, size: init.items.length };
}

class Parser {
  i = 0;
  constructor(private t: Tok[], private types: Map<string, Type>) {}
  get tok() { return this.t[this.i]; }
  /** What comes `n` further on. */
  ahead(n: number) { return this.t[this.i + n]?.v; }
  is(v: string) { return this.tok.v === v && this.tok.t !== 'str'; }
  take(v: string) { if (this.is(v)) { this.i++; return true; } return false; }
  want(v: string) { if (!this.take(v)) this.fail(`這裡應該是「${v}」，讀到「${this.tok.v || '結尾'}」`); }
  fail(why: string): never { const near = this.t.slice(Math.max(0, this.i - 6), this.i + 3).map(t => t.v).join(' '); throw new ShaderError(`${why}（在「${near}」附近）`); }
  id() { const t = this.tok; if (t.t !== 'id') this.fail('這裡應該是名稱'); this.i++; return t.v; }

  /** The type at this place, or null, without moving on. */
  typeAt(i = this.i): { type: Type; next: number } | null {
    const t = this.t[i];
    if (t.t !== 'id') return null;
    if (t.v === 'void') return { type: VOID, next: i + 1 };
    if (t.v === 'struct' && this.t[i + 1].t === 'id' && this.types.has(this.t[i + 1].v)) return { type: this.types.get(this.t[i + 1].v)!, next: i + 2 };
    if (t.v === 'unsigned') return { type: num('uint'), next: this.t[i + 1].v === 'int' ? i + 2 : i + 1 };
    const m = /^([a-z]+(?:\d\d(?:float|int|uint))?)([1-4])?(?:x([1-4]))?$/.exec(t.v), base = m && BASES[m[1]];
    if (base) return { type: m[3] ? { k: 'num', base, n: +m[3], rows: +m[2] } : num(base, m[2] ? +m[2] : 1), next: i + 1 };
    if (t.v === 'vector' || t.v === 'matrix') {
      if (this.t[i + 1].v !== '<') return { type: t.v === 'vector' ? F4 : { k: 'num', base: 'float', n: 4, rows: 4 }, next: i + 1 };
      const b = BASES[this.t[i + 2].v] ?? 'float', n = +this.t[i + 4].v;
      return t.v === 'vector' ? { type: num(b, n), next: i + 6 } : { type: { k: 'num', base: b, rows: n, n: +this.t[i + 6].v }, next: i + 8 };
    }
    if (CUBES.test(t.v)) return { type: { k: 'tex', cube: true }, next: this.t[i + 1].v === '<' ? i + 4 : i + 1 };
    if (TEXTURES.test(t.v)) return { type: { k: 'tex' }, next: this.t[i + 1].v === '<' ? i + 4 : i + 1 };
    if (STATES.test(t.v)) return { type: { k: 'sampler' }, next: i + 1 };
    if (UNSUPPORTED.test(t.v)) return { type: { k: 'struct', name: `!${t.v}` }, next: this.t[i + 1].v === '<' ? this.t.findIndex((x, k) => k > i && x.v === '>') + 1 : i + 1 };
    const own = this.types.get(t.v);
    if (own) return { type: own, next: i + 1 };
    const of = BUNDLES[t.v];
    return of ? { type: of, next: i + 1 } : null;
  }
  type(): Type { const f = this.typeAt(); if (!f) this.fail(`不認得的型別「${this.tok.v}」`); this.i = f.next; return f.type; }
  /** `[3]` after a name. */
  array(type: Type): Type {
    const sizes: number[] = [];
    while (this.take('[')) { const t = this.tok; if (this.take(']')) { sizes.push(0); continue; } if (t.t !== 'num') this.fail('陣列大小必須是數字'); sizes.push(parseInt(t.v)); this.i++; this.want(']'); }
    return sizes.reduceRight<Type>((of, size) => ({ k: 'array', of, size }), type);
  }
  semantic(): string {
    let out = '';
    while (this.take(':')) { const s = this.id(); if (this.take('(')) { while (!this.take(')')) this.i++; } else out = s; }
    return out;
  }

  expr(): Expr { const a = this.assign(); if (!this.is(',')) return a; let e = a; while (this.take(',')) e = { k: 'bin', op: ',', a: e, b: this.assign() }; return e; }
  assign(): Expr {
    if (this.is('{')) { this.i++; const items: Expr[] = []; while (!this.take('}')) { items.push(this.assign()); if (!this.is('}')) this.want(','); } return { k: 'list', items }; }
    const a = this.ternary(), op = this.tok.v;
    if (this.tok.t === 'op' && /^(?:[-+*/%&|^]|<<|>>)?=$/.test(op)) { this.i++; return { k: 'set', op, a, b: this.assign() }; }
    return a;
  }
  ternary(): Expr { const c = this.binary(0); if (!this.take('?')) return c; const a = this.assign(); this.want(':'); return { k: 'if', c, a, b: this.assign() }; }
  binary(least: number): Expr {
    const RANK: Record<string, number> = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
    let a = this.unary();
    while (this.tok.t === 'op' && RANK[this.tok.v] > least) { const op = this.tok.v; this.i++; a = { k: 'bin', op, a, b: this.binary(RANK[op]) }; }
    return a;
  }
  unary(): Expr {
    const t = this.tok;
    if (t.t === 'op' && ['-', '+', '!', '~', '++', '--'].includes(t.v)) { this.i++; return { k: 'un', op: t.v, e: this.unary() }; }
    if (t.v === '(' ) {
      let k = this.i + 1;
      while (this.t[k].v === 'const') k++;
      const f = this.typeAt(k);
      if (f && this.t[f.next].v === ')') { this.i = f.next + 1; return { k: 'cast', type: f.type, e: this.unary() }; }
      if (f && this.t[f.next].v === '[' && f.type.k !== 'void') { const keep = this.i; this.i = f.next; const type = this.array(f.type); if (this.take(')')) return { k: 'cast', type, e: this.unary() }; this.i = keep; }
    }
    return this.postfix();
  }
  args(): Expr[] { const out: Expr[] = []; while (!this.take(')')) { out.push(this.assign()); if (!this.is(')')) this.want(','); } return out; }
  postfix(): Expr {
    let e = this.primary();
    for (;;) {
      if (this.take('.')) { const name = this.id(), line = this.tok.line; e = this.take('(') ? { k: 'call', f: name, on: e, args: this.args(), line } : { k: 'dot', e, name }; }
      else if (this.take('[')) { const i = this.expr(); this.want(']'); e = { k: 'at', e, i }; }
      else if (this.is('++') || this.is('--')) { e = { k: 'un', op: this.tok.v, e, post: true }; this.i++; }
      else return e;
    }
  }
  primary(): Expr {
    const t = this.tok;
    if (t.t === 'num') { this.i++; return { k: 'num', v: t.v }; }
    if (this.take('(')) { const e = this.expr(); this.want(')'); return e; }
    if (t.t !== 'id') this.fail(`讀不懂「${t.v || '結尾'}」`);
    const f = this.typeAt();
    if (f && f.type.k === 'num' && this.t[f.next].v === '(') { this.i = f.next + 1; return { k: 'new', type: f.type, args: this.args() }; }
    this.i++;
    return this.take('(') ? { k: 'call', f: t.v, args: this.args(), line: t.line } : { k: 'id', v: t.v };
  }

  /** A declaration starts here. */
  declares(): boolean {
    let k = this.i;
    while (QUALIFIERS.has(this.t[k].v) && this.t[k].t === 'id') k++;
    const f = this.typeAt(k);
    return !!f && this.t[f.next].t === 'id';
  }
  vars(): Stmt {
    while (QUALIFIERS.has(this.tok.v)) this.i++;
    const type = this.type(), vars: Var[] = [];
    do { const name = this.id(), t = this.array(type), init = this.take('=') ? this.assign() : undefined; vars.push({ name, type: sized(t, init), init }); } while (this.take(','));
    this.want(';');
    return { k: 'vars', vars };
  }
  statement(): Stmt {
    // [branch], [unroll(4)]
    while (this.is('[')) { while (!this.take(']')) this.i++; }
    if (this.take('{')) { const body: Stmt[] = []; while (!this.take('}')) body.push(this.statement()); return { k: 'block', body }; }
    if (this.take(';')) return { k: 'block', body: [] };
    const w = this.tok.v;
    if (this.tok.t === 'id') {
      if (w === 'if') { this.i++; this.want('('); const c = this.expr(); this.want(')'); const a = this.statement(); return { k: 'if', c, a, b: this.take('else') ? this.statement() : undefined }; }
      if (w === 'for') {
        this.i++; this.want('(');
        const init = this.declares() ? this.vars() : this.take(';') ? undefined : (() => { const e = this.expr(); this.want(';'); return { k: 'expr', e } as Stmt; })();
        const c = this.is(';') ? undefined : this.expr(); this.want(';');
        const step = this.is(')') ? undefined : this.expr(); this.want(')');
        return { k: 'for', init, c, step, body: this.statement() };
      }
      if (w === 'while') { this.i++; this.want('('); const c = this.expr(); this.want(')'); return { k: 'while', c, body: this.statement() }; }
      if (w === 'do') { this.i++; const body = this.statement(); this.want('while'); this.want('('); const c = this.expr(); this.want(')'); this.want(';'); return { k: 'do', c, body }; }
      if (w === 'return') { this.i++; const e = this.is(';') ? undefined : this.expr(); this.want(';'); return { k: 'return', e }; }
      if (w === 'break' || w === 'continue' || w === 'discard') { this.i++; this.want(';'); return { k: 'word', v: w }; }
      if (w === 'switch') {
        this.i++; this.want('('); const e = this.expr(); this.want(')'); this.want('{');
        const body: (Stmt | { k: 'case'; e?: Expr })[] = [];
        while (!this.take('}')) {
          if (this.take('case')) { const c = this.ternary(); this.want(':'); body.push({ k: 'case', e: c }); }
          else if (this.take('default')) { this.want(':'); body.push({ k: 'case' }); }
          else body.push(this.statement());
        }
        return { k: 'switch', e, body };
      }
      if (this.declares()) return this.vars();
    }
    const e = this.expr(); this.want(';');
    return { k: 'expr', e };
  }
}

/** Names of one's own never meet those of GLSL or of three.js. */
export const mangle = (name: string) => `h${name}`.replace(/__/g, '_z_').replace(/__/g, '_z_');
export function glslType(t: Type): string {
  if (t.k === 'num') { if (t.rows) return `mat${t.rows}x${t.n}`; const b = t.base; return t.n === 1 ? b : (b === 'float' ? 'vec' : b === 'int' ? 'ivec' : b === 'uint' ? 'uvec' : 'bvec') + t.n; }
  if (t.k === 'array') return `${glslType(t.of)}[${t.size}]`;
  return t.k === 'struct' ? mangle(t.name) : t.k === 'tex' ? t.cube ? 'samplerCube' : 'sampler2D' : 'void';
}
export function zero(t: Type, structs: Map<string, Field[]>): string {
  if (t.k === 'num') return `${glslType(t)}(${t.base === 'bool' ? 'false' : t.base === 'uint' ? '0u' : t.base === 'int' ? '0' : '0.0'})`;
  if (t.k === 'array') return `${glslType(t)}(${Array.from({ length: t.size }, () => zero(t.of, structs)).join(', ')})`;
  if (t.k === 'struct') return `${mangle(t.name)}(${structs.get(t.name)!.map(f => zero(f.type, structs)).join(', ')})`;
  return '';
}

/** Everything a piece of HLSL declares at the top. */
export class Module {
  readonly structs = new Map<string, Field[]>();
  readonly globals = new Map<string, Global>();
  readonly functions = new Map<string, Fn[]>();
  readonly types = new Map<string, Type>();
  private count = 0;

  /** What is added later goes before what is there. */
  add(source: string) {
    const t = lex(source), p: Parser = new Parser(t, this.types), here = new Map<string, Fn[]>();
    const block = () => { for (let depth = 1; depth > 0; p.i++) { const v = p.tok; if (v.t === 'end') p.fail('大括號沒有配對'); if (v.v === '{') depth++; else if (v.v === '}') depth--; } };
    while (p.tok.t !== 'end') {
      if (p.take(';')) continue;
      if (p.is('[')) { while (!p.take(']')) p.i++; continue; }
      if (p.take('typedef')) { const type = p.type(); this.types.set(p.id(), p.array(type)); p.want(';'); continue; }
      if (p.is('cbuffer') || p.is('tbuffer')) { p.i += 2; p.semantic(); p.want('{'); while (!p.take('}')) if (!p.take(';') && !this.struct(p)) this.global(p); continue; }
      if (this.struct(p)) continue;
      const start = p.i;
      while (QUALIFIERS.has(p.tok.v)) p.i++;
      const f = p.typeAt();
      if (!f) p.fail(`不認得「${p.tok.v}」`);
      if (t[f.next].t === 'id' && t[f.next + 1].v === '(') {
        p.i = f.next;
        const name = p.id(), params: Param[] = [];
        p.want('(');
        while (!p.take(')')) {
          let way: Param['way'] = 'in', flat = false, into = false;
          while (QUALIFIERS.has(p.tok.v)) { const v = p.tok.v; if (v === 'in') into = true; if (v === 'out' || v === 'inout') way = v; flat ||= v === 'nointerpolation'; p.i++; }
          // in out is the same as inout.
          if (into && way === 'out') way = 'inout';
          const type = p.type();
          if (type.k === 'void') continue;
          const name = p.tok.t === 'id' ? p.id() : `unnamed${params.length}`, at = p.array(type);
          let semantic = p.semantic();
          const init = p.take('=') ? p.assign() : undefined;
          semantic ||= p.semantic();
          params.push({ name, type: at, way, semantic, init, flat });
          if (!p.is(')')) p.want(',');
        }
        const semantic = p.semantic();
        if (p.take(';')) continue;
        p.want('{');
        const from = p.i;
        block();
        const fn: Fn = { name, type: f.type, params, semantic, from, tokens: t, id: `${mangle(name)}_${this.count++}`, known: this.types };
        here.set(name, [...here.get(name) ?? [], fn]);
        continue;
      }
      p.i = start;
      this.global(p);
    }
    // One's own functions stand in for those of the library with the same name.
    for (const [name, list] of here) this.functions.set(name, list);
  }
  /** A struct, and what is declared with it at once. False if there is none here. */
  private struct(p: Parser): boolean {
    if (!p.is('struct') || p.ahead(2) !== '{') return false;
    p.i++;
    const name = p.id(), fields: Field[] = [];
    this.types.set(name, { k: 'struct', name });
    p.want('{');
    while (!p.take('}')) {
      if (p.take(';')) continue;
      let flat = false;
      while (QUALIFIERS.has(p.tok.v)) { flat ||= p.is('nointerpolation'); p.i++; }
      const type = p.type();
      do { const f = p.id(), at = p.array(type); fields.push({ name: f, type: at, semantic: p.semantic(), flat }); } while (p.take(','));
      p.want(';');
    }
    // GLSL has no empty ones.
    if (!fields.length) fields.push({ name: 'nothing', type: F, semantic: '', flat: false });
    this.structs.set(name, fields);
    if (!p.take(';')) this.declare(p, { k: 'struct', name }, false, false);
    return true;
  }
  private global(p: Parser) {
    let constant = false, fixed = false;
    while (QUALIFIERS.has(p.tok.v)) { constant ||= p.is('const'); fixed ||= p.is('static'); p.i++; }
    this.declare(p, p.type(), constant, fixed);
  }
  private declare(p: Parser, type: Type, constant: boolean, fixed: boolean) {
    do {
      const name = p.id(), at = p.array(type);
      p.semantic();
      const init = p.take('=') ? p.assign() : undefined;
      if (at.k === 'sampler' && p.is('{')) { while (!p.take('}')) p.i++; }
      this.globals.set(name, { name, type: sized(at, init), init, constant, fixed });
    } while (p.take(','));
    p.want(';');
  }
}

/** The parts of a `map`: the picture, the name of its sampler, and how large it is, where it lies and how bright, in GLSL. */
interface Bundle { tex: string; state: string; size: string; st: string; hdr: string }
interface Out { s: string; t: Type; map?: Bundle; /** A whole number written out, which may become any other kind. */ lit?: number }
const isNum = (t: Type): t is Extract<Type, { k: 'num' }> => t.k === 'num';
const same = (a: Type, b: Type): boolean => a.k === b.k && (a.k === 'tex' || a.k === 'map' ? !a.cube === !(b as typeof a).cube : a.k === 'num' ? a.base === (b as typeof a).base && a.n === (b as typeof a).n && a.rows === (b as typeof a).rows : a.k === 'struct' ? a.name === (b as typeof a).name : a.k === 'array' ? a.size === (b as typeof a).size && same(a.of, (b as typeof a).of) : true);
const RANKS: Base[] = ['bool', 'int', 'uint', 'float'];
const COMPONENTS = /^(?:[xyzw]{1,4}|[rgba]{1,4})$/;

/** Functions that work on every component alike: how many of the arguments, and what they are called in GLSL. */
const PLAIN: Record<string, [number, string]> = {
  sin: [1, 'sin'], cos: [1, 'cos'], tan: [1, 'tan'], asin: [1, 'asin'], acos: [1, 'acos'], atan: [1, 'atan'], sinh: [1, 'sinh'], cosh: [1, 'cosh'], tanh: [1, 'tanh'], exp: [1, 'exp'], exp2: [1, 'exp2'], log: [1, 'log'], log2: [1, 'log2'],
  sqrt: [1, 'sqrt'], rsqrt: [1, 'inversesqrt'], floor: [1, 'floor'], ceil: [1, 'ceil'], frac: [1, 'fract'], trunc: [1, 'trunc'], round: [1, 'roundEven'], degrees: [1, 'degrees'], radians: [1, 'radians'], sign: [1, 'sign'],
  ddx: [1, 'dFdx'], ddy: [1, 'dFdy'], ddx_fine: [1, 'dFdx'], ddy_fine: [1, 'dFdy'], ddx_coarse: [1, 'dFdx'], ddy_coarse: [1, 'dFdy'], fwidth: [1, 'fwidth'], normalize: [1, 'normalize'],
  pow: [2, 'pow'], atan2: [2, 'atan'], step: [2, 'step'], reflect: [2, 'reflect'], lerp: [3, 'mix'],
};

export interface Stage { code: string; uniforms: Global[] }

/** Writes out one entry point with all it needs. */
export class Writer {
  private done = new Map<string, string>();
  private order: string[] = [];
  private busy = new Set<string>();
  private kinds = 0;
  private structs: string[] = [];
  private seenStructs = new Set<string>();
  private constants: string[] = [];
  readonly uniforms = new Map<string, Global>();
  /** Uniforms that the code writes to, as HLSL lets it. They are copied first. */
  private written = new Set<string>();
  private scopes: Map<string, { type: Type; s: string; map?: Bundle }>[] = [];
  private result: Type = VOID;
  /** Samplers that ask for something else than repeating pictures. */
  readonly notes = new Set<string>();

  constructor(readonly m: Module, private fragment: boolean) {}

  code(): string { return [...this.structs, ...this.constants, ...[...this.uniforms.values()].flatMap(g => { const say = (name: string) => (g.type.k === 'array' ? `${glslType(g.type.of)} ${name}[${g.type.size}];` : `${glslType(g.type)} ${name};`); return [`uniform ${say(this.uniform(g.name))}`, ...(this.written.has(g.name) ? [say(mangle(g.name))] : [])]; }), ...this.order].join('\n'); }

  /** What a uniform is called in the GLSL. */
  uniform(name: string): string { return this.written.has(name) ? `w_${mangle(name)}` : mangle(name); }
  /** What has to run before the entry point. */
  start(): string[] { return [...this.written].map(name => `${mangle(name)} = ${this.uniform(name)};`); }
  private write(e: Expr): void {
    if (e.k === 'dot' || e.k === 'at') return this.write(e.e);
    if (e.k !== 'id' || this.scopes.some(s => s.has(e.v)) || !this.uniforms.has(e.v)) return;
    this.written.add(e.v);
  }

  useStruct(t: Type): void {
    if (t.k === 'array') return this.useStruct(t.of);
    if (t.k !== 'struct') return;
    if (t.name[0] === '!') throw new ShaderError(`不支援 ${t.name.slice(1)}`);
    if (this.seenStructs.has(t.name)) return;
    this.seenStructs.add(t.name);
    const fields = this.m.structs.get(t.name)!;
    fields.forEach(f => this.useStruct(f.type));
    this.structs.push(`struct ${mangle(t.name)} { ${fields.map(f => (f.type.k === 'array' ? `${glslType(f.type.of)} ${mangle(f.name)}[${f.type.size}]` : `${glslType(f.type)} ${mangle(f.name)}`)).join('; ')}; };`);
  }

  /** `given`: the names of the samplers that it is called with, by number of the parameter. Every set of them has a function of its own. */
  use(fn: Fn, given: readonly string[] = []): string {
    const names = given.join(' ').trim(), key = names ? `${fn.id} ${given.join(' ')}` : fn.id;
    const ready = this.done.get(key);
    if (ready) return ready;
    const id = names ? `${fn.id}_${++this.kinds}` : fn.id;
    if (this.busy.has(fn.id)) throw new ShaderError(`函式 ${fn.name} 會呼叫自己，GLSL 不允許`);
    this.busy.add(fn.id);
    const { scopes, result } = this;
    this.scopes = [new Map()]; this.result = fn.type;
    this.useStruct(fn.type);
    if (fn.type.k === 'map' || fn.type.k === 'state' || fn.params.some(p => p.way !== 'in' && (p.type.k === 'map' || p.type.k === 'state'))) throw new ShaderError(`函式 ${fn.name} 回傳貼圖，網頁不支援`);
    const params = fn.params.filter(p => p.type.k !== 'sampler' && p.type.k !== 'state').map(p => { if (p.type.k === 'map') return this.unpack(p, given[fn.params.indexOf(p)] ?? ''); this.useStruct(p.type); this.scopes[0].set(p.name, { type: p.type, s: mangle(p.name) }); return `${p.way === 'in' ? '' : `${p.way} `}${p.type.k === 'array' ? `${glslType(p.type.of)} ${mangle(p.name)}[${p.type.size}]` : `${glslType(p.type)} ${mangle(p.name)}`}`; });
    fn.params.forEach((p, i) => { if (p.type.k === 'sampler' || p.type.k === 'state') this.scopes[0].set(p.name, { type: p.type, s: given[i] ?? '' }); });
    const parser = new Parser(fn.tokens, fn.known);
    parser.i = fn.from;
    const body: Stmt[] = [];
    let text: string;
    try {
      while (!parser.take('}')) body.push(parser.statement());
      text = body.map(s => this.stmt(s)).join('\n');
    } catch (e) { throw e instanceof ShaderError && !e.message.startsWith('函式') ? new ShaderError(`函式 ${fn.name}：${e.message}`) : e; }
    // Every way out of a GLSL function has to give something back.
    this.order.push(`${glslType(fn.type)} ${id}(${params.join(', ')}) {\n${fn.params.filter(p => p.way === 'out').map(p => `${mangle(p.name)} = ${zero(p.type, this.m.structs)};\n`).join('')}${text}\n}`);
    this.scopes = scopes; this.result = result;
    this.busy.delete(fn.id);
    this.done.set(key, id);
    return id;
  }
  /** A picture with its numbers, as parameters of a function. */
  private unpack(p: Param, state: string): string {
    const s = mangle(p.name), map = { tex: s, state, size: `${s}_size`, st: `${s}_st`, hdr: `${s}_hdr` };
    this.scopes[0].set(p.name, { type: p.type, s, map });
    return `${p.type.k === 'map' && p.type.cube ? 'samplerCube' : 'sampler2D'} ${s}, vec4 ${map.size}, vec4 ${map.st}, vec4 ${map.hdr}`;
  }

  private inside<T>(f: () => T): T { this.scopes.push(new Map()); try { return f(); } finally { this.scopes.pop(); } }
  private stmt(s: Stmt): string {
    switch (s.k) {
      case 'vars': return s.vars.map(v => {
        if (v.type.k === 'map' || v.type.k === 'state') {
          const o = v.init && this.e(v.init);
          if (o && !same(o.t, v.type)) throw new ShaderError(`不能把 ${show(o.t)} 當成 ${show(v.type)}`);
          this.scopes.at(-1)!.set(v.name, { type: v.type, s: o?.s ?? '', map: o?.map });
          return '';
        }
        this.useStruct(v.type);
        const init = v.init ? this.init(v.init, v.type) : v.type.k === 'num' || v.type.k === 'struct' || v.type.k === 'array' ? zero(v.type, this.m.structs) : '';
        this.scopes.at(-1)!.set(v.name, { type: v.type, s: mangle(v.name) });
        return `${v.type.k === 'array' ? `${glslType(v.type.of)} ${mangle(v.name)}[${v.type.size}]` : `${glslType(v.type)} ${mangle(v.name)}`} = ${init};`;
      }).join('\n');
      case 'expr': return `${this.top(s.e)};`;
      case 'block': return this.inside(() => `{\n${s.body.map(x => this.stmt(x)).join('\n')}\n}`);
      case 'if': return `if (${this.truth(s.c)}) ${this.inner(s.a)}${s.b ? ` else ${this.inner(s.b)}` : ''}`;
      case 'for': return this.inside(() => `for (${s.init ? this.stmt(s.init) : ';'} ${s.c ? this.truth(s.c) : ''}; ${s.step ? this.top(s.step) : ''}) ${this.inner(s.body)}`);
      case 'while': return `while (${this.truth(s.c)}) ${this.inner(s.body)}`;
      case 'do': return `do ${this.inner(s.body)} while (${this.truth(s.c)});`;
      case 'return': return s.e ? `return ${this.to(this.e(s.e), this.result)};` : 'return;';
      case 'word': return `${s.v};`;
      case 'switch': {
        const on = this.e(s.e), t = on.t;
        return this.inside(() => `switch (${this.to(on, I)}) {\n${s.body.map(x => (x.k === 'case' ? (x.e ? `case ${this.to(this.e(x.e), I)}:` : 'default:') : this.stmt(x))).join('\n')}\n}${t.k === 'num' ? '' : ''}`);
      }
    }
  }
  private inner(s: Stmt): string { return s.k === 'block' ? this.stmt(s) : this.inside(() => `{ ${this.stmt(s)} }`); }
  private top(e: Expr): string { return e.k === 'bin' && e.op === ',' ? `${this.top(e.a)}, ${this.top(e.b)}` : this.e(e, true).s; }
  private truth(e: Expr): string { const c = this.e(e); return c.t.k === 'num' && c.t.n > 1 ? `any(${this.to(c, num('bool', c.t.n))})` : this.to(c, B); }
  private init(e: Expr, t: Type): string {
    if (e.k !== 'list') return this.to(this.e(e), t);
    if (t.k === 'array') return `${glslType(t)}(${e.items.map(x => this.init(x, t.of)).join(', ')})`;
    if (t.k === 'struct') return `${mangle(t.name)}(${this.m.structs.get(t.name)!.map((f, i) => (e.items[i] ? this.init(e.items[i], f.type) : zero(f.type, this.m.structs))).join(', ')})`;
    return this.make(t, e.items.map(x => this.e(x)));
  }

  /** The same value as another type. */
  to(o: Out, t: Type): string {
    if (same(o.t, t)) return o.s;
    if (!isNum(o.t) || !isNum(t)) {
      if (o.lit === 0) return zero(t, this.m.structs);
      if (isNum(o.t) && o.t.n === 1 && t.k === 'struct') return zero(t, this.m.structs);
      throw new ShaderError(`不能把 ${show(o.t)} 當成 ${show(t)}`);
    }
    const from = o.t;
    if (t.rows) {
      if (!from.rows) { if (from.n === 1) return `${glslType(t)}(${Array.from({ length: t.rows * t.n }, () => this.to(o, F)).join(', ')})`; throw new ShaderError(`不能把 ${show(from)} 當成 ${show(t)}`); }
      if (from.rows === t.rows && from.n === t.n) return o.s;
      if (from.rows < t.rows || from.n < t.n) throw new ShaderError(`不能把 ${show(from)} 當成 ${show(t)}`);
      return `${glslType(t)}(${o.s})`;
    }
    if (from.rows) throw new ShaderError(`不能把 ${show(from)} 當成 ${show(t)}`);
    if (from.n < t.n && from.n > 1) throw new ShaderError(`不能把 ${show(from)} 當成 ${show(t)}`);
    if (o.lit !== undefined && t.n === 1) return t.base === 'float' ? literal(o.lit) : t.base === 'int' ? String(o.lit) : t.base === 'uint' ? `${o.lit >>> 0}u` : String(o.lit !== 0);
    let s = o.s;
    if (from.n > t.n) s = `(${s}).${'xyzw'.slice(0, t.n)}`;
    return from.base === t.base && !(from.n === 1 && t.n > 1) ? s : `${glslType(t)}(${s})`;
  }

  private make(t: Type, args: Out[]): string {
    if (!isNum(t)) throw new ShaderError('不支援這種建構');
    if (args.length === 1) return this.to(args[0], t);
    const parts = args.map(a => { if (!isNum(a.t)) throw new ShaderError('建構的內容不是數字'); return a.t.rows ? a.s : this.to(a, num(t.rows ? 'float' : t.base, a.t.n)); });
    const have = args.reduce((n, a) => n + (isNum(a.t) ? a.t.n * (a.t.rows ?? 1) : 0), 0), need = t.n * (t.rows ?? 1);
    if (have !== need) throw new ShaderError(`${show(t)} 需要 ${need} 個數字，給了 ${have} 個`);
    return `${glslType(t)}(${parts.join(', ')})`;
  }

  private find(name: string): { type: Type; s: string; map?: Bundle } {
    for (let i = this.scopes.length - 1; i >= 0; i--) { const v = this.scopes[i].get(name); if (v) return v; }
    const g = this.m.globals.get(name);
    if (!g) throw new ShaderError(`不認得變數「${name}」`);
    this.useStruct(g.type);
    if (g.type.k === 'sampler') return { type: g.type, s: name };
    if (g.init && (g.constant || g.fixed)) {
      if (!this.done.has(`=${name}`)) {
        this.done.set(`=${name}`, name);
        const { scopes } = this;
        this.scopes = [];
        const init = this.init(g.init, g.type);
        this.scopes = scopes;
        this.constants.push(`${g.constant ? 'const ' : ''}${g.type.k === 'array' ? `${glslType(g.type.of)} ${mangle(name)}[${g.type.size}]` : `${glslType(g.type)} ${mangle(name)}`} = ${init};`);
      }
    } else if (g.fixed) { if (!this.done.has(`=${name}`)) { this.done.set(`=${name}`, name); this.constants.push(`${glslType(g.type)} ${mangle(name)};`); } }
    else this.uniforms.set(name, g);
    return { type: g.type, s: mangle(name) };
  }

  /** What two sides of an operator have in common. */
  private common(...all: Out[]): Extract<Type, { k: 'num' }> {
    let base: Base = 'bool', n = 0, matrix: Extract<Type, { k: 'num' }> | null = null;
    for (const o of all) {
      if (!isNum(o.t)) throw new ShaderError(`${show(o.t)} 不能拿來計算`);
      if (RANKS.indexOf(o.t.base) > RANKS.indexOf(base)) base = o.t.base;
      if (o.t.rows) matrix = o.t;
      else if (o.t.n > 1) n = n ? Math.min(n, o.t.n) : o.t.n;
    }
    return matrix ?? { k: 'num', base, n: n || 1 };
  }

  private e(e: Expr, alone = false): Out {
    switch (e.k) {
      case 'num': {
        const v = e.v, hex = /^0x/i.test(v), whole = hex || /^\d+[uUlL]*$/.test(v), n = whole ? parseInt(v) : parseFloat(v);
        if (whole) return { s: /u/i.test(v) ? `${n}u` : String(n), t: num(/u/i.test(v) ? 'uint' : 'int'), lit: n };
        return { s: literal(n), t: F, lit: undefined };
      }
      case 'id': {
        if (e.v === 'true' || e.v === 'false') return { s: e.v, t: B };
        const v = this.find(e.v);
        return { s: v.s, t: v.type, map: v.map };
      }
      case 'new': return { s: this.make(e.type, e.args.map(a => this.e(a))), t: e.type };
      case 'cast': { this.useStruct(e.type); return { s: this.to(this.e(e.e), e.type), t: e.type }; }
      case 'list': throw new ShaderError('這裡不能用大括號列出數值');
      case 'un': {
        const o = this.e(e.e);
        if (e.op === '++' || e.op === '--') this.write(e.e);
        if (e.op === '++' || e.op === '--') return { s: e.post ? `${o.s}${e.op}` : `${e.op}${o.s}`, t: o.t };
        if (!isNum(o.t)) throw new ShaderError(`${show(o.t)} 不能拿來計算`);
        if (e.op === '!') { const t = num('bool', o.t.n), s = this.to(o, t); return { s: o.t.n > 1 ? `not(${s})` : `!(${s})`, t }; }
        if (e.op === '+') return o;
        const t: Type = o.t.base === 'bool' ? num('int', o.t.n) : o.t;
        return e.op === '-' && o.lit !== undefined ? { s: `(-${o.lit})`, t: I, lit: -o.lit } : { s: `(${e.op}${this.to(o, t)})`, t };
      }
      case 'if': {
        const c = this.e(e.c), a = this.e(e.a), b = this.e(e.b);
        if (!isNum(a.t) || !isNum(b.t)) return { s: `(${this.to(c, B)} ? ${a.s} : ${this.to(b, a.t)})`, t: a.t };
        const t = this.common(a, b);
        if (isNum(c.t) && c.t.n > 1) { const w: Type = { ...t, n: t.n === 1 ? c.t.n : Math.min(t.n, c.t.n) }; return { s: `mix(${this.to(b, w)}, ${this.to(a, w)}, ${this.to(c, num('bool', w.n))})`, t: w }; }
        return { s: `(${this.to(c, B)} ? ${this.to(a, t)} : ${this.to(b, t)})`, t };
      }
      case 'set': return this.set(e, alone);
      case 'bin': return this.bin(e);
      case 'at': {
        const o = this.e(e.e), i = this.to(this.e(e.i), I);
        if (o.t.k === 'array') return { s: `${o.s}[${i}]`, t: o.t.of };
        if (isNum(o.t)) return { s: `${o.s}[${i}]`, t: o.t.rows ? num(o.t.base, o.t.n) : num(o.t.base) };
        throw new ShaderError(`${show(o.t)} 沒有編號`);
      }
      case 'dot': {
        const o = this.e(e.e);
        if (o.t.k === 'state' && e.name === 'samplerstate') return { s: o.s, t: { k: 'sampler' } };
        if (o.map && o.t.k === 'map') {
          if (e.name === 'tex') return { s: o.map.tex, t: { k: 'tex', cube: o.t.cube } };
          if (e.name === 'samplerstate') return { s: o.map.state, t: { k: 'sampler' } };
          const v = { texelSize: o.map.size, scaleTranslate: o.map.st, hdrDecode: o.map.hdr }[e.name];
          if (v) return { s: v, t: F4 };
        }
        if (o.t.k === 'struct') {
          const f = this.m.structs.get(o.t.name)?.find(x => x.name === e.name);
          if (!f) throw new ShaderError(`${o.t.name} 沒有「${e.name}」`);
          return { s: `${o.s}.${mangle(f.name)}`, t: f.type };
        }
        if (!isNum(o.t)) throw new ShaderError(`${show(o.t)} 沒有「${e.name}」`);
        if (o.t.rows) {
          const cells = [...e.name.matchAll(/_m([0-3])([0-3])|_([1-4])([1-4])/g)].map(m => (m[1] ? [+m[1], +m[2]] : [+m[3] - 1, +m[4] - 1]));
          if (!cells.length) throw new ShaderError(`矩陣沒有「${e.name}」`);
          const s = cells.map(([r, c]) => `${o.s}[${r}][${c}]`);
          return { s: s.length > 1 ? `vec${s.length}(${s.join(', ')})` : s[0], t: num('float', s.length) };
        }
        if (!COMPONENTS.test(e.name) || [...e.name].some(c => 'xyzwrgba'.indexOf(c) % 4 >= (o.t as { n: number }).n)) throw new ShaderError(`${show(o.t)} 沒有「${e.name}」`);
        const t = num(o.t.base, e.name.length);
        if (o.t.n === 1) return e.name.length === 1 ? o : { s: `${glslType(t)}(${this.to(o, num(o.t.base))})`, t };
        return { s: `${/^[\w.[\]]+$/.test(o.s) ? o.s : `(${o.s})`}.${e.name}`, t };
      }
      case 'call': return this.call(e);
    }
  }

  private set(e: Extract<Expr, { k: 'set' }>, alone: boolean): Out {
    const a = this.e(e.a);
    if (a.t.k === 'map' || a.t.k === 'state') throw new ShaderError('不支援重新指定貼圖變數');
    this.write(e.a);
    if (e.op === '=') { const s = e.b.k === 'list' ? this.init(e.b, a.t) : this.to(this.e(e.b), a.t); return { s: alone ? `${a.s} = ${s}` : `(${a.s} = ${s})`, t: a.t }; }
    const r = this.join(e.op.slice(0, -1), a, this.e(e.b));
    return { s: alone ? `${a.s} = ${this.to(r, a.t)}` : `(${a.s} = ${this.to(r, a.t)})`, t: a.t };
  }
  private bin(e: Extract<Expr, { k: 'bin' }>): Out {
    if (e.op === ',') { const b = this.e(e.b); return { s: `(${this.e(e.a, true).s}, ${b.s})`, t: b.t }; }
    return this.join(e.op, this.e(e.a), this.e(e.b));
  }
  private join(op: string, a: Out, b: Out): Out {
    const t = this.common(a, b);
    if (op === '&&' || op === '||') {
      if (t.n === 1) return { s: `(${this.to(a, B)} ${op} ${this.to(b, B)})`, t: B };
      const w = num('bool', t.n), x = this.to(a, w), y = this.to(b, w);
      return { s: `${glslType(w)}(${Array.from({ length: t.n }, (_, i) => `${x}[${i}] ${op} ${y}[${i}]`).join(', ')})`, t: w };
    }
    if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
      const from: Type = t.base === 'bool' && op.length < 3 && op !== '==' && op !== '!=' ? num('int', t.n) : t;
      const x = this.to(a, from), y = this.to(b, from);
      if (t.n === 1) return { s: `(${x} ${op} ${y})`, t: B };
      return { s: `${{ '==': 'equal', '!=': 'notEqual', '<': 'lessThan', '>': 'greaterThan', '<=': 'lessThanEqual', '>=': 'greaterThanEqual' }[op]}(${x}, ${y})`, t: num('bool', t.n) };
    }
    const w: typeof t = t.base === 'bool' ? { ...t, base: 'int' } : t;
    if (a.lit !== undefined && b.lit !== undefined && ['+', '-', '*'].includes(op)) { const v = op === '+' ? a.lit + b.lit : op === '-' ? a.lit - b.lit : a.lit * b.lit; if (w.base === 'int') return { s: v < 0 ? `(${v})` : String(v), t: w, lit: v }; }
    if (w.rows) {
      const scalar = (o: Out) => isNum(o.t) && !o.t.rows;
      if (op === '*' && !scalar(a) && !scalar(b)) return { s: `matrixCompMult(${this.to(a, w)}, ${this.to(b, w)})`, t: w };
      return { s: `(${scalar(a) ? this.to(a, F) : this.to(a, w)} ${op} ${scalar(b) ? this.to(b, F) : this.to(b, w)})`, t: w };
    }
    const x = this.to(a, w), y = this.to(b, w);
    // GLSL leaves the rest of a negative number open.
    if (op === '%' && w.base !== 'uint') return { s: `hz_mod(${x}, ${y})`, t: w };
    return { s: `(${x} ${op} ${y})`, t: w };
  }

  private sampler(args: Expr[]): (uv: string, texture: string) => string {
    const a = args[0], name = !a ? '' : a.k !== 'id' ? this.e(a).s : this.scopes.some(s => s.has(a.v)) ? this.find(a.v).s : a.v;
    // That of a picture itself, whatever the picture is called.
    if (/^sampler/.test(name) && this.m.globals.get(name.slice(7))?.type.k === 'tex') return uv => uv;
    // Unity reads the settings of such a sampler from its name, which has a filter and a wrap mode in it.
    const wraps = /linear|point/i.test(name) && /clamp|mirror|repeat/i.test(name);
    if (wraps && /point/i.test(name)) this.notes.add(`取樣器 ${name} 的 Point 改用貼圖自己的 Filter Mode`);
    if (/clamp/i.test(name)) return (uv, tex) => `hz_clamp(${tex}, ${uv})`;
    if (wraps && /repeat/i.test(name)) return (uv, tex) => `hz_repeat(${tex}, ${uv})`;
    if (wraps) return (uv, tex) => `${/mirror_?once/i.test(name) ? 'hz_once' : 'hz_mirror'}(${tex}, ${uv})`;
    if (/point|mirror/i.test(name) && !/^sampler_?_/.test(name)) this.notes.add(`取樣器 ${name} 改用貼圖自己的設定`);
    return uv => uv;
  }
  /** The picture itself, of whatever holds one. */
  private picture(e: Expr): Out { const o = this.e(e); return o.map && o.t.k === 'map' ? { s: o.map.tex, t: { k: 'tex', cube: o.t.cube } } : o; }
  private sample(map: Expr, how: 'plain' | 'lod' | 'bias' | 'grad', uv: string, extra: string[]): Out {
    const o = this.picture(map);
    if (o.t.k !== 'tex') throw new ShaderError('只支援 2D 貼圖與 Cubemap');
    // Outside of the fragment shader there is nothing to pick a mipmap by.
    if (!this.fragment && how !== 'lod') { how = 'lod'; extra = ['0.0']; }
    // The jump from one end to the other is not one of the picture: its size on the screen goes by the place before that.
    const again = /^hz_repeat\(\w[^,]*, ([\s\S]*)\)$/.exec(uv);
    if (again && how === 'plain') { how = 'grad'; extra = [`dFdx(${again[1]})`, `dFdy(${again[1]})`]; }
    if (again && how === 'bias') { how = 'grad'; extra = [`exp2(${extra[0]}) * dFdx(${again[1]})`, `exp2(${extra[0]}) * dFdy(${again[1]})`]; }
    const s = again && how === 'lod' ? `hz_again_lod(${o.s}, ${again[1]}, ${extra[0]})` : again ? `hz_again(${o.s}, ${again[1]}, ${extra.join(', ')})` : how === 'lod' ? `textureLod(${o.s}, ${uv}, ${extra[0]})` : how === 'grad' ? `textureGrad(${o.s}, ${uv}, ${extra.join(', ')})` : `texture(${o.s}, ${uv}${how === 'bias' ? `, ${extra[0]}` : ''})`;
    // Unity's depth counts from 1 at the near plane down to 0.
    return { s: map.k === 'id' && map.v === '_CameraDepthTexture' ? `hz_depth(${s})` : s, t: F4 };
  }

  private call(e: Extract<Expr, { k: 'call' }>): Out {
    const { f, args } = e;
    if (e.on) {
      const at = (i: number, t: Type) => { if (!args[i]) throw new ShaderError(`${f} 的參數不夠`); return this.to(this.e(args[i]), t); };
      const tex = e.on, { s: name, t: kind } = this.picture(tex), cube = kind.k === 'tex' && !!kind.cube, wrap = cube ? (uv: string) => uv : this.sampler(args), P = cube ? F3 : F2;
      if (f === 'GetTransformedUV') { const o = this.e(tex); if (o.map) return { s: `(${at(0, F2)} * ${o.map.st}.xy + ${o.map.st}.zw)`, t: F2 }; }
      if (cube && f === 'Load') throw new ShaderError('不支援 Cubemap 的 Load');
      if (f === 'Sample') return this.sample(tex, 'plain', wrap(at(1, P), name), []);
      if (f === 'SampleLevel') return this.sample(tex, 'lod', wrap(at(1, P), name), [at(2, F)]);
      if (f === 'SampleBias') return this.sample(tex, 'bias', wrap(at(1, P), name), [at(2, F)]);
      if (f === 'SampleGrad') return this.sample(tex, 'grad', wrap(at(1, P), name), [at(2, P), at(3, P)]);
      if (f === 'Load') { const p = at(0, num('int', 3)); const depth = tex.k === 'id' && tex.v === '_CameraDepthTexture', s = `hz_load(${name}, ${p}, vec4(${depth ? '1.0' : '0.0'}))`; return { s: depth ? `hz_depth(${s})` : s, t: F4 }; }
      throw new ShaderError(`不支援貼圖的 ${f}`);
    }
    if (f === 'Unity_SplitTextureTransform_float' || f === 'Unity_SplitTextureTransform_half') return this.split(args);
    const own = this.m.functions.get(f);
    if (own) return this.user(f, own, args);
    const built = /^UnityBuild(?:(Texture2D|TextureCube)|SamplerState)StructInternal$/.exec(f);
    if (built) return this.bundle(built[1], args);
    const o = args.map(a => this.e(a)), need = (n: number) => { if (o.length !== n) throw new ShaderError(`${f} 需要 ${n} 個參數，給了 ${o.length} 個`); };
    const real = (...x: Out[]) => ({ ...this.common(...x), base: 'float' }) as Extract<Type, { k: 'num' }>;
    const plain = PLAIN[f];
    if (plain) { need(plain[0]); const t = real(...o); return { s: `${plain[1]}(${o.map(x => this.to(x, t)).join(', ')})`, t }; }
    const one = (g: string, t = real(o[0])): Out => { need(1); return { s: g.replace(/\$/g, this.to(o[0], t)), t }; };
    switch (f) {
      case 'saturate': return one('clamp($, 0.0, 1.0)');
      case 'rcp': return one('(1.0 / ($))');
      case 'log10': return one('(log2($) * 0.30102999566)');
      case 'abs': { need(1); const t = this.common(o[0]), w: Type = t.base === 'float' ? t : { ...t, base: 'int' }; return { s: `abs(${this.to(o[0], w)})`, t: w }; }
      case 'min': case 'max': { need(2); let t = this.common(...o); if (t.base === 'bool') t = { ...t, base: 'int' }; return { s: `${f}(${o.map(x => this.to(x, t)).join(', ')})`, t }; }
      case 'clamp': { need(3); let t = this.common(...o); if (t.base === 'bool') t = { ...t, base: 'int' }; return { s: `min(max(${this.to(o[0], t)}, ${this.to(o[1], t)}), ${this.to(o[2], t)})`, t }; }
      case 'smoothstep': { need(3); const t = real(...o); return { s: `hz_smooth(${o.map(x => this.to(x, t)).join(', ')})`, t }; }
      case 'fmod': { need(2); const t = real(...o); return { s: `hz_mod(${o.map(x => this.to(x, t)).join(', ')})`, t }; }
      case 'mad': { need(3); return this.join('+', this.join('*', o[0], o[1]), o[2]); }
      case 'ldexp': { need(2); const t = real(...o); return { s: `(${this.to(o[0], t)} * exp2(${this.to(o[1], t)}))`, t }; }
      case 'refract': { need(3); const t = real(o[0], o[1]); return { s: `refract(${this.to(o[0], t)}, ${this.to(o[1], t)}, ${this.to(o[2], F)})`, t }; }
      case 'dot': case 'distance': { need(2); const t = real(...o); return { s: `${f}(${o.map(x => this.to(x, t)).join(', ')})`, t: F }; }
      case 'length': { need(1); return { s: `length(${this.to(o[0], real(o[0]))})`, t: F }; }
      case 'cross': need(2); return { s: `cross(${this.to(o[0], F3)}, ${this.to(o[1], F3)})`, t: F3 };
      case 'any': case 'all': { need(1); const t = this.common(o[0]); return { s: t.n > 1 ? `${f}(${this.to(o[0], num('bool', t.n))})` : this.to(o[0], B), t: B }; }
      case 'isnan': case 'isinf': { need(1); const t = real(o[0]); return { s: `${f}(${this.to(o[0], t)})`, t: num('bool', t.n) }; }
      case 'isfinite': { need(1); return { s: `!(isnan(${this.to(o[0], F)}) || isinf(${this.to(o[0], F)}))`, t: B }; }
      case 'clip': { need(1); const t = real(o[0]); return { s: `hz_clip(${t.n > 1 ? Array.from({ length: t.n }, (_, i) => `(${this.to(o[0], t)})[${i}]`).reduce((a, b) => `min(${a}, ${b})`) : this.to(o[0], F)})`, t: VOID }; }
      case 'transpose': { need(1); const t = o[0].t; if (!isNum(t) || !t.rows) throw new ShaderError('transpose 只能用在矩陣'); return { s: `transpose(${o[0].s})`, t: { k: 'num', base: 'float', n: t.rows, rows: t.n } }; }
      case 'determinant': need(1); return { s: `determinant(${o[0].s})`, t: F };
      case 'sincos': { need(3); this.write(args[1]); this.write(args[2]); const t = real(o[0]); return { s: `(${o[1].s} = ${this.to({ s: `sin(${this.to(o[0], t)})`, t }, o[1].t)}, ${o[2].s} = ${this.to({ s: `cos(${this.to(o[0], t)})`, t }, o[2].t)})`, t: VOID }; }
      case 'mul': return need(2), this.mul(o[0], o[1]);
      case 'asuint': case 'asint': { need(1); const t = this.common(o[0]); if (t.base !== 'float') return { s: this.to(o[0], num(f === 'asint' ? 'int' : 'uint', t.n)), t: num(f === 'asint' ? 'int' : 'uint', t.n) }; return { s: `${f === 'asint' ? 'floatBitsToInt' : 'floatBitsToUint'}(${o[0].s})`, t: num(f === 'asint' ? 'int' : 'uint', t.n) }; }
      case 'asfloat': { need(1); const t = this.common(o[0]); return { s: t.base === 'float' ? o[0].s : `${t.base === 'int' ? 'intBitsToFloat' : 'uintBitsToFloat'}(${o[0].s})`, t: num('float', t.n) }; }
      case 'texCUBE': { if (args.length === 4) return this.sample(args[0], 'grad', this.to(o[1], F3), [this.to(o[2], F3), this.to(o[3], F3)]); need(2); return this.sample(args[0], 'plain', this.to(o[1], F3), []); }
      case 'texCUBElod': case 'texCUBEbias': { need(2); const p = this.to(o[1], F4); return this.sample(args[0], f === 'texCUBElod' ? 'lod' : 'bias', `(${p}).xyz`, [`(${p}).w`]); }
      case 'texCUBEgrad': need(4); return this.sample(args[0], 'grad', this.to(o[1], F3), [this.to(o[2], F3), this.to(o[3], F3)]);
      case 'tex2D': { if (args.length === 4) return this.sample(args[0], 'grad', this.to(o[1], F2), [this.to(o[2], F2), this.to(o[3], F2)]); need(2); return this.sample(args[0], 'plain', this.to(o[1], F2), []); }
      case 'tex2Dlod': case 'tex2Dbias': { need(2); const p = this.to(o[1], F4); return this.sample(args[0], f === 'tex2Dlod' ? 'lod' : 'bias', `(${p}).xy`, [`(${p}).w`]); }
      case 'tex2Dgrad': need(4); return this.sample(args[0], 'grad', this.to(o[1], F2), [this.to(o[2], F2), this.to(o[3], F2)]);
      case 'tex2Dproj': { need(2); const t = o[1].t, w = isNum(t) && t.n === 3 ? 'z' : 'w', p = this.to(o[1], isNum(t) && t.n === 3 ? F3 : F4); return this.sample(args[0], 'plain', `(${p}).xy / (${p}).${w}`, []); }
    }
    throw new ShaderError(`不支援函式「${f}」`);
  }

  /** The node Split Texture Transform: the only one that gives a picture back, the same without its place. */
  private split(args: Expr[]): Out {
    const from = this.e(args[0]).map, last = args[3];
    if (!from || last?.k !== 'id') throw new ShaderError('Split Texture Transform 沒有貼圖');
    this.scopes.findLast(s => s.has(last.v))!.get(last.v)!.map = { ...from, st: 'vec4(1.0, 1.0, 0.0, 0.0)' };
    return { s: `(${this.e(args[1]).s} = ${from.st}.xy, ${this.e(args[2]).s} = ${from.st}.zw)`, t: VOID };
  }
  /** Puts a picture and its numbers together. Nothing is written for it: whoever asks for a part gets that. */
  private bundle(kind: string | undefined, args: Expr[]): Out {
    const o = args.map(a => (a.k === 'id' && /^sampler/i.test(a.v) && !this.scopes.some(s => s.has(a.v)) ? { s: a.v, t: { k: 'sampler' } } as Out : this.e(a)));
    if (!kind) return { s: o[0]?.s ?? '', t: { k: 'state' } };
    const cube = kind === 'TextureCube', four = (i: number, none: string) => (o[i] ? this.to(o[i], F4) : none);
    if (o[0]?.t.k !== 'tex') throw new ShaderError('只支援 2D 貼圖與 Cubemap');
    return { s: o[0].s, t: { k: 'map', cube }, map: { tex: o[0].s, state: o[1]?.s ?? '', size: cube ? 'vec4(1.0)' : four(2, 'vec4(1.0)'), st: cube ? 'vec4(1.0, 1.0, 0.0, 0.0)' : four(3, 'vec4(1.0, 1.0, 0.0, 0.0)'), hdr: four(cube ? 2 : 4, 'vec4(0.0)') } };
  }

  private mul(a: Out, b: Out): Out {
    if (!isNum(a.t) || !isNum(b.t)) throw new ShaderError('mul 只能用在數字、向量與矩陣');
    if (a.t.rows && b.t.rows) {
      const k = Math.min(a.t.n, b.t.rows), left: Type = { k: 'num', base: 'float', rows: a.t.rows, n: k }, right: Type = { k: 'num', base: 'float', rows: k, n: b.t.n };
      return { s: `(${this.to(b, right)} * ${this.to(a, left)})`, t: { k: 'num', base: 'float', rows: a.t.rows, n: b.t.n } };
    }
    if (a.t.rows && b.t.n > 1) { const k = Math.min(a.t.n, b.t.n); return { s: `(${this.to(b, num('float', k))} * ${this.to(a, { k: 'num', base: 'float', rows: a.t.rows, n: k })})`, t: num('float', a.t.rows) }; }
    if (b.t.rows && a.t.n > 1) { const k = Math.min(b.t.rows, a.t.n); return { s: `(${this.to(b, { k: 'num', base: 'float', rows: k, n: b.t.n })} * ${this.to(a, num('float', k))})`, t: num('float', b.t.n) }; }
    if (!a.t.rows && !b.t.rows && a.t.n > 1 && b.t.n > 1) { const t = num('float', Math.min(a.t.n, b.t.n)); return { s: `dot(${this.to(a, t)}, ${this.to(b, t)})`, t: F }; }
    return this.join('*', a, b);
  }

  private user(name: string, list: Fn[], args: Expr[]): Out {
    const o = args.map(a => this.e(a)), fits = list.filter(fn => args.length <= fn.params.length && fn.params.slice(args.length).every(p => p.init));
    // The one that asks for the least change.
    const cost = (from: Type, to: Type): number => {
      if (same(from, to)) return 0;
      if (!isNum(from) || !isNum(to)) return Infinity;
      if (!!from.rows !== !!to.rows || (from.rows ?? 1) < (to.rows ?? 1)) return Infinity;
      return (from.base === to.base ? 0 : 1) + (from.n === to.n ? 0 : from.n === 1 ? 4 : from.n > to.n ? 8 : Infinity);
    };
    const scored = fits.map(fn => ({ fn, c: o.reduce((s, x, i) => s + cost(x.t, fn.params[i].type), 0) })).sort((a, b) => a.c - b.c);
    const best = scored[0];
    if (!best || best.c === Infinity) throw new ShaderError(`函式 ${name} 的參數對不上（${o.map(x => show(x.t)).join('、')}）`);
    // GLSL cannot hand on a sampler; which one it is gets worked out here.
    if (best.fn.type.k === 'sampler') {
      const { params, type, tokens, known, from } = best.fn, parser = new Parser(tokens, known), body: Stmt[] = [];
      parser.i = from;
      while (!parser.take('}')) body.push(parser.statement());
      const last = body[0];
      if (body.length !== 1 || last?.k !== 'return' || !last.e) throw new ShaderError(`函式 ${name} 要判斷後才知道回傳哪個取樣器，網頁不支援`);
      const outer = this.scopes; this.scopes = [new Map(params.map((p, i) => [p.name, { type: p.type, s: o[i]?.s ?? '' }]))];
      try { const e = last.e, s = e.k === 'id' && !this.scopes[0].has(e.v) ? e.v : this.e(e).s; return { s, t: type }; } finally { this.scopes = outer; }
    }
    const { fn } = best, id = this.use(fn, fn.params.map((p, i) => (p.type.k === 'sampler' || p.type.k === 'state' ? o[i]?.s : p.type.k === 'map' ? o[i]?.map?.state : '') ?? '')), before: string[] = [], given: string[] = [];
    fn.params.forEach((p, i) => {
      if (p.type.k === 'sampler' || p.type.k === 'state') return;
      // Its numbers are turned over where it is read by name.
      if (p.type.k === 'tex' && o[i]?.s === 'h_CameraDepthTexture') throw new ShaderError(`不支援把 _CameraDepthTexture 交給函式 ${name}`);
      const map = o[i]?.map;
      if (p.type.k === 'map') { if (!map) throw new ShaderError(`函式 ${name} 需要貼圖`); given.push(map.tex, map.size, map.st, map.hdr); return; }
      if (!o[i]) { given.push(this.to(this.e(p.init!), p.type)); return; }
      if (p.way !== 'in' && !same(o[i].t, p.type)) throw new ShaderError(`函式 ${name} 要把 ${show(p.type)} 寫進 ${show(o[i].t)}`);
      if (p.way !== 'in') this.write(args[i]);
      given.push(p.way === 'in' ? this.to(o[i], p.type) : o[i].s);
    });
    return { s: `${before.join('')}${id}(${given.join(', ')})`, t: fn.type };
  }
}

const literal = (v: number) => { const s = Number.isInteger(v) && Math.abs(v) < 1e15 ? v.toFixed(1) : String(v); return v < 0 ? `(${s})` : /^\d+e/.test(s) ? s.replace('e', '.0e') : s; };
export const show = (t: Type): string => (t.k === 'num' ? `${t.base}${t.rows ? `${t.rows}x${t.n}` : t.n > 1 ? t.n : ''}` : t.k === 'struct' ? t.name.replace('!', '') : t.k === 'array' ? `${show(t.of)}[${t.size}]` : t.k === 'tex' || t.k === 'map' ? t.cube ? 'Cubemap' : '貼圖' : t.k === 'sampler' || t.k === 'state' ? '取樣器' : 'void');

/** What the written code calls. */
export const HELPERS = (fragment: boolean) => /* glsl */ `
${['float', 'vec2', 'vec3', 'vec4'].map(t => `${t} hz_mod(${t} a, ${t} b) { return a - b * trunc(a / b); }
${t} hz_smooth(${t} a, ${t} b, ${t} x) { ${t} t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }`).join('\n')}
${['int', 'ivec2', 'ivec3', 'ivec4'].map(t => `${t} hz_mod(${t} a, ${t} b) { return a - b * (a / b); }`).join('\n')}
vec2 hz_mirror(sampler2D t, vec2 uv) { vec2 half_ = 0.5 / vec2(textureSize(t, 0)); return clamp(1.0 - abs(mod(uv, 2.0) - 1.0), half_, 1.0 - half_); }
vec2 hz_once(sampler2D t, vec2 uv) { vec2 half_ = 0.5 / vec2(textureSize(t, 0)); return clamp(abs(uv), half_, 1.0 - half_); }
vec2 hz_repeat(sampler2D t, vec2 uv) { return fract(uv); }
// Repeats a picture whatever its own wrap mode is: within half a texel of an edge the opposite one shows through.
${['lod', 'grad'].map(k => { const lod = k === 'lod', rest = lod ? 'l' : 'dx, dy', read = lod ? 'textureLod' : 'textureGrad'; return `vec4 hz_again${lod ? '_lod' : ''}(sampler2D t, vec2 uv, ${lod ? 'float l' : 'vec2 dx, vec2 dy'}) {
  vec2 size = vec2(textureSize(t, 0)), at = fract(uv);
  size = max(size / max(1.0, ${lod ? 'exp2(l)' : 'max(length(dx * size), length(dy * size))'}), vec2(1.0));
  vec2 edge = 0.5 / size, near = clamp(at, edge, 1.0 - edge), far = mix(1.0 - edge, edge, step(0.5, at)), w = clamp(0.5 - min(at, 1.0 - at) * size, 0.0, 0.5);
  vec4 c = ${read}(t, near, ${rest});
  if (w.x > 0.0) c = mix(c, ${read}(t, vec2(far.x, near.y), ${rest}), w.x);
  if (w.y > 0.0) c = mix(c, mix(${read}(t, vec2(near.x, far.y), ${rest}), ${read}(t, far, ${rest}), w.x), w.y);
  return c;
}`; }).join('\n')}
vec2 hz_clamp(sampler2D t, vec2 uv) { vec2 half_ = 0.5 / vec2(textureSize(t, 0)); return clamp(uv, half_, 1.0 - half_); }
// Outside of the picture there is nothing.
vec4 hz_load(sampler2D t, ivec3 p, vec4 none) { return any(lessThan(p.xy, ivec2(0))) || any(greaterThanEqual(p.xy, textureSize(t, p.z))) ? none : texelFetch(t, p.xy, p.z); }
vec4 hz_depth(vec4 d) { return vec4(1.0 - d.r, 0.0, 0.0, 1.0); }
void hz_clip(float v) { ${fragment ? 'if (v < 0.0) discard;' : ''} }
`;
