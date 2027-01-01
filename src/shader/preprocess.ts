import { ShaderError, stripComments } from './shaderlab';

interface Macro { args: string[] | null; body: string }
const WORD = /[A-Za-z_]\w*/y;

/** The part of the C preprocessor that shaders use. `files` holds what may be included, by the last part of its path. */
export class Preprocessor {
  readonly macros = new Map<string, Macro>();
  /** Files that were asked for and are not known, each with the files that led there, the outermost first. */
  readonly missing = new Map<string, readonly string[]>();
  /** Files of Unity's own that were asked for: what they offer is in library.ts, as far as it goes. */
  readonly skipped: string[] = [];
  /** Files that were asked for and are here. */
  readonly found = new Set<string>();
  readonly pragmas: string[] = [];
  private seen = new Set<string>();
  /** Letters read so far. Macros and files may double themselves over and over. */
  private read = 0;

  constructor(private files: Map<string, string> = new Map(), private known: (path: string) => boolean = () => false, /** Those of Unity's own that are read all the same, by their whole path. */ private own: ReadonlyMap<string, string> = new Map()) {}

  private spend(n: number) { if ((this.read += n + 1) > 1e7) throw new ShaderError('巨集或 #include 展開後太長'); }

  define(text: string) {
    const m = /^\s*([A-Za-z_]\w*)(\(([^)]*)\))?\s*([\s\S]*)$/.exec(text);
    if (!m) return;
    this.macros.set(m[1], { args: m[2] ? m[3].split(',').map(a => a.trim()).filter(Boolean) : null, body: m[4].trim() });
  }

  /** `chain`: the files that led to this one, itself last. */
  run(source: string, chain: readonly string[] = []): string {
    if (chain.length > 32) { const last = chain.at(-1)!, before = chain.lastIndexOf(last, -2); throw new ShaderError(before < 0 ? '#include 巢狀超過 32 層' : `#include 循環引用：${chain.slice(before).join(' → ')}`, 'unity'); }
    this.spend(source.length);
    const out: string[] = [], stack: { on: boolean; done: boolean; outer: boolean }[] = [];
    let on = true, held = '';
    const flush = () => { if (held) { out.push(this.expand(held)); held = ''; } };
    for (const line of stripComments(source.replace(/\r\n?/g, '\n')).replace(/\\[ \t]*\n/g, ' ').split('\n')) {
      const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
      if (!m) { if (on) held += line + '\n'; continue; }
      const [, word, rest] = m, top = stack.at(-1);
      if (word === 'if' || word === 'ifdef' || word === 'ifndef') {
        const yes: boolean = on && (word === 'if' ? this.test(rest) : this.macros.has(rest.trim()) === (word === 'ifdef'));
        stack.push({ on: yes, done: yes, outer: on });
        on = yes;
      } else if (word === 'elif') { if (!top) throw new ShaderError('#elif 沒有對應的 #if'); on = top.outer && !top.done && this.test(rest); top.done ||= on; }
      else if (word === 'else') { if (!top) throw new ShaderError('#else 沒有對應的 #if'); on = top.outer && !top.done; top.done = true; }
      else if (word === 'endif') { if (!top) throw new ShaderError('#endif 沒有對應的 #if'); on = top.outer; stack.pop(); }
      else if (!on) continue;
      else {
        flush();
        if (word === 'define') this.define(rest);
        else if (word === 'undef') this.macros.delete(rest.trim());
        else if (word === 'pragma') this.pragmas.push(rest.trim());
        else if (word === 'include' || word === 'include_with_pragmas') {
          const path = /["<]([^">]+)[">]/.exec(rest)?.[1] ?? rest, name = path.split(/[\\/]/).at(-1)!, text = this.files.get(name);
          // A path into Unity's packages never means a file of one's own that is called the same.
          const stands = this.own.get(path);
          if (stands !== undefined) { out.push(this.run(stands, [...chain, name])); continue; }
          if (this.known(path)) { this.skipped.push(path); continue; }
          if (text !== undefined) { this.found.add(name); if (!this.seen.has(name)) { if (/#\s*pragma\s+once/.test(text)) this.seen.add(name); out.push(this.run(text, [...chain, name])); } }
          else if (!this.missing.has(path)) this.missing.set(path, chain);
        } else if (word === 'error') throw new ShaderError(`shader 裡的 #error：${rest}`);
      }
      // Kept by the lines above it only if they are on.
    }
    flush();
    if (stack.length) throw new ShaderError('#if 沒有對應的 #endif');
    return out.join('');
  }

  private test(text: string): boolean {
    const asked = (s: string) => s.replace(/\bdefined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g, (_, a, b) => (this.macros.has(a ?? b) ? '1' : '0'));
    // A macro may ask in its turn, about names that are not to be expanded first.
    const opened = (s: string, depth = 0): string => asked(s).replace(/[A-Za-z_]\w*/g, n => { const m = this.macros.get(n); return m && !m.args && depth < 16 && /\bdefined\b/.test(m.body) ? `(${opened(m.body, depth + 1)})` : n; });
    const s = this.expand(opened(text));
    const t = s.match(/\d+(?:\.\d+)?|[A-Za-z_]\w*|&&|\|\||[=!<>]=|[-+*/%<>!()&|]/g) ?? [];
    let i = 0;
    const RANK: Record<string, number> = { '||': 1, '&&': 2, '|': 3, '&': 4, '==': 5, '!=': 5, '<': 6, '>': 6, '<=': 6, '>=': 6, '+': 7, '-': 7, '*': 8, '/': 8, '%': 8 };
    const one = (): number => {
      const x = t[i++];
      if (x === '!') return one() ? 0 : 1;
      if (x === '-') return -one();
      if (x === '(') { const v = many(0); i++; return v; }
      return x === undefined || /^[A-Za-z_]/.test(x) ? 0 : +x;
    };
    const many = (least: number): number => {
      let a = one();
      for (let op = t[i]; op && RANK[op] > least; op = t[i]) {
        i++;
        const b = many(RANK[op]);
        a = Number(op === '||' ? a || b : op === '&&' ? a && b : op === '|' ? a | b : op === '&' ? a & b : op === '==' ? a === b : op === '!=' ? a !== b : op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b
          : op === '>=' ? a >= b : op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? Math.trunc(a / b) : a % b);
        if (Number.isNaN(a)) a = 0;
      }
      return a;
    };
    return many(0) !== 0;
  }

  /** `busy`: macros that are being expanded, which do not expand again. */
  expand(s: string, busy: readonly string[] = []): string {
    this.spend(s.length);
    let out = '', i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '"') { const e = s.indexOf('"', i + 1); out += s.slice(i, e < 0 ? s.length : e + 1); i = e < 0 ? s.length : e + 1; continue; }
      if (/\d/.test(c)) { const m = /^[\w.]+/.exec(s.slice(i, i + 64))![0]; out += m; i += m.length; continue; }
      WORD.lastIndex = i;
      const word = WORD.exec(s)?.[0];
      if (!word) { out += c; i++; continue; }
      i += word.length;
      const m = this.macros.get(word);
      if (!m || busy.includes(word)) { out += word; continue; }
      if (!m.args) { out += this.expand(m.body.replace(/\s*##\s*/g, ''), [...busy, word]); continue; }
      let k = i;
      while (/\s/.test(s[k] ?? '')) k++;
      if (s[k] !== '(') { out += word; continue; }
      const args: string[] = [''];
      let depth = 1;
      for (k++; depth > 0; k++) {
        const x = s[k];
        if (x === undefined) throw new ShaderError(`巨集 ${word} 的括號沒有結尾`);
        if (x === '(' || x === '[') depth++;
        else if (x === ')' || x === ']') depth--;
        if (depth === 0) break;
        if (x === ',' && depth === 1) args.push(''); else args[args.length - 1] += x;
      }
      i = k + 1;
      const names = m.args, given = (n: string) => { const at = names.indexOf(n); return at < 0 ? null : (args[at] ?? '').trim(); };
      const body = m.body
        // What is glued together goes in as it is; the rest is expanded first.
        .replace(/([A-Za-z_]\w*)?\s*##\s*([A-Za-z_]\w*|\d+)?/g, (_, a, b) => `${a ? given(a) ?? a : ''}\u0001${b ? given(b) ?? b : ''}`)
        .replace(/[A-Za-z_]\w*/g, (w, at: number, all: string) => { if (all[at - 1] === '\u0001' || all[at + w.length] === '\u0001') return w; const g = given(w); return g === null ? w : this.expand(g, busy); }).replace(/\u0001/g, '');
      out += this.expand(body, [...busy, word]);
    }
    return out;
  }
}
