type Child = Node | string | null | undefined | false;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { style?: string; data?: Record<string, string> };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { style, data, ...rest } = props;
  Object.assign(el, rest);
  if (style) el.style.cssText = style;
  if (data) Object.assign(el.dataset, data);
  el.append(...children.filter((c): c is Node | string => !!c || c === ''));
  return el;
}

/** Tracks a pointer drag until release, wherever the pointer goes. */
export function drag(e: PointerEvent, move: (e: PointerEvent) => void, end?: () => void) {
  e.preventDefault();
  const stop = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    end?.();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}

/** Opens `content` next to `anchor`; closes on Escape or an outside click. */
export function popup(anchor: HTMLElement, content: HTMLElement) {
  document.querySelector('.popup')?.remove();
  const box = h('div', { className: 'popup' }, content);
  document.body.append(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(r.right - box.offsetWidth, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${Math.max(8, r.bottom + 4 + box.offsetHeight > innerHeight ? r.top - box.offsetHeight - 4 : r.bottom + 4)}px`;
  const close = () => {
    box.remove();
    removeEventListener('pointerdown', outside, true);
    removeEventListener('keydown', esc, true);
  };
  const outside = (e: Event) => { if (!box.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', esc, true);
  return close;
}

export const fmt = (v: number) => String(+v.toFixed(Math.abs(v) >= 100 ? 2 : 4));
