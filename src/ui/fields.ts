import { clampField } from '../core/defaults';
import { evalCurve, evalGradient } from '../core/curve';
import type { Color, CurveMode, Gradient, GradientMode, MinMaxCurve, MinMaxGradient, Vec3 } from '../core/types';
import { drag, fmt, h, popup } from './dom';
import { gradientEditor } from './gradientEditor';

export interface Ctx {
  /** Call after every mutation. */
  change(): void;
  /** Re-renders the Inspector (when fields appear or disappear). */
  rebuild(): void;
  openCurve(label: string, curve: MinMaxCurve, signed: boolean): void;
  isCurveOpen(curve: MinMaxCurve): boolean;
}

type NumKeys<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T] & string;
type BoolKeys<T> = { [K in keyof T]: T[K] extends boolean ? K : never }[keyof T] & string;

export function row(label: string, control: Node, tip = ''): HTMLElement {
  return h('div', { className: 'row', title: tip }, h('span', { className: 'label' }, label), h('div', { className: 'control' }, control));
}

export interface NumOpts { min?: number; max?: number; int?: boolean; step?: number; label?: string }

export function numberInput(get: () => number, set: (v: number) => void, o: NumOpts = {}): HTMLInputElement {
  const fix = (v: number) => {
    v = Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, v));
    return o.int ? Math.round(v) : v;
  };
  const el = h('input', { type: 'text', inputMode: 'decimal', className: 'num', value: fmt(get()) });
  if (o.label) el.setAttribute('aria-label', o.label);
  const commit = () => {
    const v = parseFloat(el.value);
    if (Number.isFinite(v) && fmt(v) !== fmt(get())) set(fix(v));
    el.value = fmt(get());
  };
  el.onchange = commit;
  el.onfocus = () => el.select();
  el.onkeydown = (e) => {
    if (e.key === 'Enter') { commit(); el.select(); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      commit();
      set(fix(get() + (e.key === 'ArrowUp' ? 1 : -1) * (o.int ? 1 : o.step ?? 0.1) * (e.shiftKey ? 10 : 1)));
      el.value = fmt(get());
    }
  };
  return el;
}

/** Unity's signature gesture: drag the label sideways to change the number. */
export function dragLabel(label: HTMLElement, input: HTMLInputElement, get: () => number, set: (v: number) => void, o: NumOpts = {}) {
  label.classList.add('draggable');
  label.addEventListener('pointerdown', (e) => {
    const start = get(), x0 = e.clientX;
    const rate = o.step ?? (o.int ? 0.25 : Math.max(0.01, Math.abs(start) * 0.01));
    drag(e, (m) => {
      let v = start + (m.clientX - x0) * rate * (m.shiftKey ? 4 : 1);
      v = Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, v));
      set(o.int ? Math.round(v) : Math.round(v * 1000) / 1000);
      input.value = fmt(get());
    });
  });
}

export function num<T extends object>(ctx: Ctx, label: string, obj: T, k: NumKeys<T>, o: NumOpts = {}, tip = ''): HTMLElement {
  const get = () => obj[k] as number;
  const set = (v: number) => { (obj[k] as number) = clampField(k, v); ctx.change(); };
  const input = numberInput(get, set, { ...o, label });
  const el = row(label, input, tip);
  dragLabel(el.querySelector<HTMLElement>('.label')!, input, get, set, o);
  return el;
}

export function slider<T extends object>(ctx: Ctx, label: string, obj: T, k: NumKeys<T>, min: number, max: number, tip = ''): HTMLElement {
  const get = () => obj[k] as number;
  const set = (v: number) => { (obj[k] as number) = clampField(k, v); range.value = String(v); ctx.change(); };
  const range = h('input', { type: 'range', min: String(min), max: String(max), step: 'any', value: String(get()), ariaLabel: label });
  const input = numberInput(get, set, { min, max, label });
  range.oninput = () => { set(+range.value); input.value = fmt(get()); };
  return row(label, h('div', { className: 'split slider' }, range, input), tip);
}

export function check<T extends object>(ctx: Ctx, label: string, obj: T, k: BoolKeys<T>, tip = '', rebuild = false): HTMLElement {
  const el = h('input', { type: 'checkbox', checked: obj[k] as boolean, ariaLabel: label });
  el.onchange = () => { (obj[k] as boolean) = el.checked; ctx.change(); if (rebuild) ctx.rebuild(); };
  return row(label, el, tip);
}

export function select<T extends object, K extends keyof T & string>(
  ctx: Ctx, label: string, obj: T, k: K, options: readonly (T[K] & string)[], names: Record<string, string> = {}, rebuild = false, tip = '',
): HTMLElement {
  const el = h('select', { ariaLabel: label }, ...options.map((v) => h('option', { value: v }, names[v] ?? v.replace(/([a-z])([A-Z])/g, '$1 $2'))));
  el.value = obj[k] as string;
  el.onchange = () => { (obj[k] as string) = el.value; ctx.change(); if (rebuild) ctx.rebuild(); };
  return row(label, el, tip);
}

export function vec3(ctx: Ctx, label: string, v: Vec3, o: NumOpts = {}): HTMLElement {
  return row(label, h('div', { className: 'split' }, ...(['x', 'y', 'z'] as const).map((a) => {
    const get = () => v[a], set = (n: number) => { v[a] = n; ctx.change(); };
    const input = numberInput(get, set, { ...o, label: `${label} ${a.toUpperCase()}` });
    const tag = h('span', { className: 'axis' }, a.toUpperCase());
    dragLabel(tag, input, get, set, label === 'Rotation' ? { step: 0.5 } : o);
    return h('label', { className: 'vec' }, tag, input);
  })));
}

function modeMenu<M extends string>(current: M, options: [M, string][], pick: (m: M) => void): HTMLElement {
  const b = h('button', { className: 'caret', title: '切換模式', ariaLabel: '切換模式' }, '▾');
  b.onclick = () => {
    const close = popup(b, h('div', { className: 'menu' }, ...options.map(([m, name]) =>
      h('button', { className: m === current ? 'on' : '', onclick: () => { close(); if (m !== current) pick(m); } }, name))));
  };
  return b;
}

const CURVE_MENU: [CurveMode, string][] = [
  ['Constant', 'Constant'], ['Curve', 'Curve'], ['TwoConstants', 'Random Between Two Constants'], ['TwoCurves', 'Random Between Two Curves'],
];

export function drawCurvePreview(c: HTMLCanvasElement, m: MinMaxCurve, signed: boolean) {
  const g = c.getContext('2d')!, w = c.width, ht = c.height;
  g.clearRect(0, 0, w, ht);
  g.strokeStyle = '#ff5b4d';
  g.lineWidth = 2;
  for (const keys of m.mode === 'TwoCurves' ? [m.curveMin, m.curveMax] : [m.curveMax]) {
    g.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const v = evalCurve(keys, x / w);
      g.lineTo(x, ht - 2 - (signed ? (v + 1) / 2 : v) * (ht - 4));
    }
    g.stroke();
  }
}

export interface CurveOpts extends NumOpts { signed?: boolean; onlyCurves?: boolean }

export function minMax(ctx: Ctx, label: string, c: MinMaxCurve, o: CurveOpts = {}, tip = ''): HTMLElement {
  const signed = !!o.signed;
  const part = (k: 'constantMin' | 'constantMax') => {
    const get = () => c[k], set = (v: number) => { c[k] = v; ctx.change(); };
    return { input: numberInput(get, set, { ...o, label: c.mode === 'TwoConstants' ? `${label} ${k === 'constantMin' ? 'min' : 'max'}` : label }), get, set };
  };
  let body: HTMLElement;
  const max = part('constantMax');
  if (c.mode === 'Constant') body = max.input;
  else if (c.mode === 'TwoConstants') body = h('div', { className: 'split' }, part('constantMin').input, max.input);
  else {
    const canvas = h('canvas', { width: 240, height: 32 });
    drawCurvePreview(canvas, c, signed);
    const open = h('button', { className: 'curve-preview' + (ctx.isCurveOpen(c) ? ' on' : ''), title: '點擊在下方編輯曲線', ariaLabel: `編輯 ${label} 曲線`, onclick: () => ctx.openCurve(label, c, signed) }, canvas);
    open.addEventListener('curvechange', () => drawCurvePreview(canvas, c, signed));
    body = open;
  }
  const menu = o.onlyCurves ? CURVE_MENU.filter(([m]) => m !== 'Constant') : CURVE_MENU;
  const el = row(label, h('div', { className: 'with-caret' }, body, modeMenu(c.mode, menu, (m) => {
    const wasCurve = c.mode === 'Curve' || c.mode === 'TwoCurves', isCurve = m === 'Curve' || m === 'TwoCurves';
    if (isCurve && !wasCurve && c.curveMax.every((k) => Math.abs(k.value) === 1 && k.inTangent === 0)) {
      // First switch from a constant: start as a flat line at the same value.
      c.curveMultiplier = Math.abs(c.constantMax) || 1;
      for (const k of c.curveMax) k.value = c.constantMax < 0 ? -1 : 1;
    }
    c.mode = m;
    ctx.change();
    if (isCurve) ctx.openCurve(label, c, signed);
    ctx.rebuild();
  })), tip);
  if (c.mode === 'Constant') dragLabel(el.querySelector<HTMLElement>('.label')!, max.input, max.get, max.set, o);
  return el;
}

// ---- Colours ----------------------------------------------------------------

const to255 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
export const toHex = (c: { r: number; g: number; b: number }) => '#' + [c.r, c.g, c.b].map((v) => to255(v).toString(16).padStart(2, '0')).join('');
export const setHex = (c: { r: number; g: number; b: number }, hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  c.r = (n >> 16) / 255; c.g = ((n >> 8) & 255) / 255; c.b = (n & 255) / 255;
};

export function colorControl(ctx: Ctx, label: string, c: Color, alpha = true): HTMLElement {
  const pick = h('input', { type: 'color', value: toHex(c), ariaLabel: label });
  pick.oninput = () => { setHex(c, pick.value); ctx.change(); };
  if (!alpha) return pick;
  const a = numberInput(() => c.a, (v) => { c.a = v; ctx.change(); }, { min: 0, max: 1, step: 0.05, label: `${label} alpha` });
  return h('div', { className: 'split color' }, pick, h('span', { className: 'axis' }, 'A'), a);
}
export const colorField = (ctx: Ctx, label: string, c: Color, alpha = true, tip = '') => row(label, colorControl(ctx, label, c, alpha), tip);

export function drawGradient(canvas: HTMLCanvasElement, g: Gradient) {
  const x = canvas.getContext('2d')!, w = canvas.width, ht = canvas.height, c = { r: 0, g: 0, b: 0, a: 0 };
  x.clearRect(0, 0, w, ht);
  for (let i = 0; i < w; i++) {
    evalGradient(g, i / (w - 1), c);
    x.fillStyle = `rgba(${to255(c.r)},${to255(c.g)},${to255(c.b)},${c.a})`;
    x.fillRect(i, 0, 1, ht);
  }
}

function gradientButton(ctx: Ctx, label: string, g: Gradient): HTMLElement {
  const canvas = h('canvas', { width: 160, height: 16 });
  drawGradient(canvas, g);
  const b = h('button', { className: 'gradient-preview', title: '點擊編輯漸層', ariaLabel: `編輯 ${label} 漸層` }, canvas);
  b.onclick = () => popup(b, gradientEditor(g, () => { drawGradient(canvas, g); ctx.change(); }));
  return b;
}

const GRADIENT_MENU: [GradientMode, string][] = [
  ['Color', 'Color'], ['Gradient', 'Gradient'], ['TwoColors', 'Random Between Two Colors'], ['TwoGradients', 'Random Between Two Gradients'], ['RandomColor', 'Random Color'],
];

export function minMaxGradient(ctx: Ctx, label: string, g: MinMaxGradient, onlyGradients = false, tip = ''): HTMLElement {
  const body =
    g.mode === 'Color' ? colorControl(ctx, label, g.colorMax)
    : g.mode === 'TwoColors' ? h('div', { className: 'stack' }, colorControl(ctx, `${label} max`, g.colorMax), colorControl(ctx, `${label} min`, g.colorMin))
    : g.mode === 'TwoGradients' ? h('div', { className: 'stack' }, gradientButton(ctx, `${label} max`, g.gradientMax), gradientButton(ctx, `${label} min`, g.gradientMin))
    : gradientButton(ctx, label, g.gradientMax);
  const menu = onlyGradients ? GRADIENT_MENU.filter(([m]) => m === 'Gradient' || m === 'TwoGradients') : GRADIENT_MENU;
  return row(label, h('div', { className: 'with-caret' }, body, modeMenu(g.mode, menu, (m) => { g.mode = m; ctx.change(); ctx.rebuild(); })), tip);
}
