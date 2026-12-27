import { evalGradient } from '../core/curve';
import type { Gradient } from '../core/types';
import { drag, h } from './dom';
import { drawGradient, numberInput, row, setHex, toHex } from './fields';

type ColorKey = Gradient['colorKeys'][number];
type AlphaKey = Gradient['alphaKeys'][number];
const MAX_KEYS = 8; // Unity's limit

export function gradientEditor(g: Gradient, changed: () => void): HTMLElement {
  let sel: ColorKey | AlphaKey = g.colorKeys[0];
  const canvas = h('canvas', { width: 280, height: 28, className: 'gradient-bar' });
  const alphas = h('div', { className: 'gradient-keys', title: '點空白處新增透明度鍵' });
  const colors = h('div', { className: 'gradient-keys', title: '點空白處新增顏色鍵' });
  const detail = h('div');
  const mode = h('select', { ariaLabel: '漸層模式' }, h('option', { value: 'Blend' }, 'Blend'), h('option', { value: 'Fixed' }, 'Fixed'));
  mode.value = g.mode;
  mode.onchange = () => { g.mode = mode.value as Gradient['mode']; update(); };

  const listOf = (k: ColorKey | AlphaKey): (ColorKey | AlphaKey)[] => ('alpha' in k ? g.alphaKeys : g.colorKeys);
  const sort = () => { g.colorKeys.sort((a, b) => a.time - b.time); g.alphaKeys.sort((a, b) => a.time - b.time); };
  function remove(k: ColorKey | AlphaKey) {
    const l = listOf(k);
    if (l.length < 2) return;
    l.splice(l.indexOf(k), 1);
    sel = l[0];
    update();
  }
  const timeAt = (el: HTMLElement, e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  function track(el: HTMLElement, add: (t: number) => ColorKey | AlphaKey | null) {
    el.onpointerdown = (e) => {
      const marker = (e.target as HTMLElement).closest<HTMLElement>('.key');
      let k: ColorKey | AlphaKey | null = marker ? (el === alphas ? g.alphaKeys : g.colorKeys)[+marker.dataset.i!] : add(timeAt(el, e));
      if (!k) return;
      const active = k;
      sel = active;
      update(!marker);
      // The marker elements are re-created on update, so track on the window.
      drag(e, (m) => { active.time = Math.round(timeAt(el, m) * 1000) / 1000; sort(); update(); });
    };
  }
  track(alphas, (t) => {
    if (g.alphaKeys.length >= MAX_KEYS) return null;
    const k = { alpha: evalGradient(g, t, { r: 0, g: 0, b: 0, a: 0 }).a, time: t };
    g.alphaKeys.push(k); sort();
    return k;
  });
  track(colors, (t) => {
    if (g.colorKeys.length >= MAX_KEYS) return null;
    const c = evalGradient(g, t, { r: 0, g: 0, b: 0, a: 0 });
    const k = { r: c.r, g: c.g, b: c.b, time: t };
    g.colorKeys.push(k); sort();
    return k;
  });

  function update(notify = true) {
    drawGradient(canvas, g);
    const marker = (k: ColorKey | AlphaKey, i: number) => h('span', {
      className: 'key' + (k === sel ? ' on' : ''), data: { i: String(i) },
      style: `left:${k.time * 100}%;background:${'alpha' in k ? `rgb(${Array(3).fill(Math.round(k.alpha * 255)).join()})` : toHex(k)}`,
    });
    alphas.replaceChildren(...g.alphaKeys.map(marker));
    colors.replaceChildren(...g.colorKeys.map(marker));
    const k = sel;
    let value: HTMLElement;
    if ('alpha' in k) value = row('Alpha', numberInput(() => k.alpha, (v) => { k.alpha = v; update(); }, { min: 0, max: 1, step: 0.05, label: 'Alpha' }));
    else {
      const pick = h('input', { type: 'color', value: toHex(k), ariaLabel: 'Color' });
      // Keep this input alive while the native picker is open.
      pick.oninput = () => { setHex(k, pick.value); drawGradient(canvas, g); colors.querySelector<HTMLElement>('.on')!.style.background = pick.value; changed(); };
      value = row('Color', pick);
    }
    detail.replaceChildren(value,
      row('Location %', numberInput(() => k.time * 100, (v) => { k.time = v / 100; sort(); update(); }, { min: 0, max: 100, step: 1, label: 'Location' })),
      h('button', { className: 'wide', disabled: listOf(k).length < 2, onclick: () => remove(k) }, '刪除這個鍵'));
    if (notify) changed();
  }
  update(false);
  return h('div', { className: 'gradient-editor' }, row('Mode', mode), h('div', { className: 'gradient-track' }, alphas, canvas, colors), detail);
}
