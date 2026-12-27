import { evalCurve } from '../core/curve';
import { autoTangent, linearKeys, key, smoothKeys } from '../core/defaults';
import type { Keyframe, MinMaxCurve } from '../core/types';
import { drag, h } from './dom';
import { numberInput } from './fields';

const PAD = 14, H = 170, HANDLE = 42;
const PRESETS: [string, () => Keyframe[]][] = [
  ['固定', () => linearKeys(1, 1)], ['線性增加', () => linearKeys(0, 1)], ['線性減少', () => linearKeys(1, 0)],
  ['緩入', () => [key(0, 0, 0), key(1, 1, 2)]], ['緩出', () => [key(0, 0, 2), key(1, 1, 0)]],
  ['緩入緩出', () => [key(0, 0, 0), key(1, 1, 0)]], ['鐘形', () => smoothKeys([[0, 0], [0.5, 1], [1, 0]])],
];

export function curveEditor(label: string, c: MinMaxCurve, signed: boolean, changed: () => void, close: () => void): HTMLElement {
  let which: 'curveMax' | 'curveMin' = 'curveMax';
  let sel = 0;
  const canvas = h('canvas', { className: 'curve-canvas', tabIndex: 0, ariaLabel: `${label} 曲線編輯區` });
  const keyInfo = h('div', { className: 'key-info' });
  const keys = () => c[which];
  const lo = signed ? -1 : 0;
  const W = () => canvas.clientWidth || 300;
  const X = (t: number) => PAD + t * (W() - PAD * 2);
  const Y = (v: number) => H - PAD - (v - lo) / (1 - lo) * (H - PAD * 2);
  const T = (x: number) => Math.min(1, Math.max(0, (x - PAD) / (W() - PAD * 2)));
  const V = (y: number) => Math.min(1, Math.max(lo, lo + (H - PAD - y) / (H - PAD * 2) * (1 - lo)));

  /** Screen positions of the selected key's tangent handles. */
  function handles(): { side: 'in' | 'out'; x: number; y: number }[] {
    const k = keys()[sel], out: { side: 'in' | 'out'; x: number; y: number }[] = [];
    if (!k) return out;
    const sx = W() - PAD * 2, sy = (H - PAD * 2) / (1 - lo);
    for (const side of ['in', 'out'] as const) {
      const m = side === 'in' ? k.inTangent : k.outTangent;
      if (m === null || (side === 'in' ? sel === 0 : sel === keys().length - 1)) continue;
      const d = side === 'in' ? -1 : 1, l = Math.hypot(sx, m * sy);
      out.push({ side, x: X(k.time) + d * sx / l * HANDLE, y: Y(k.value) - d * m * sy / l * HANDLE });
    }
    return out;
  }

  function draw() {
    const r = devicePixelRatio, w = W(), g = canvas.getContext('2d')!;
    canvas.width = w * r; canvas.height = H * r;
    g.scale(r, r);
    g.font = '10px system-ui';
    for (let i = 0; i <= 4; i++) {
      g.fillStyle = i % 2 ? '#333' : '#3f3f3f';
      g.fillRect(X(i / 4), PAD, 1, H - PAD * 2);
      g.fillRect(PAD, Y(lo + (1 - lo) * i / 4), w - PAD * 2, 1);
    }
    if (signed) { g.fillStyle = '#6a6a6a'; g.fillRect(PAD, Y(0), w - PAD * 2, 1); }
    const plot = (ks: Keyframe[], color: string) => {
      g.strokeStyle = color; g.lineWidth = 1.5; g.beginPath();
      for (let x = PAD; x <= w - PAD; x++) g.lineTo(x, Y(evalCurve(ks, T(x))));
      g.stroke();
    };
    if (c.mode === 'TwoCurves') plot(which === 'curveMax' ? c.curveMin : c.curveMax, '#8a4b45');
    plot(keys(), '#ff5b4d');
    const k = keys()[sel];
    for (const p of handles()) {
      g.strokeStyle = '#9a9a9a'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(k.time), Y(k.value)); g.lineTo(p.x, p.y); g.stroke();
      g.fillStyle = '#cfcfcf'; g.beginPath(); g.arc(p.x, p.y, 3.5, 0, 7); g.fill();
    }
    keys().forEach((q, i) => {
      g.fillStyle = i === sel ? '#fff' : '#ff5b4d';
      g.save(); g.translate(X(q.time), Y(q.value)); g.rotate(Math.PI / 4); g.fillRect(-4, -4, 8, 8); g.restore();
    });
  }

  function update(notify = true) {
    draw();
    const k = keys()[sel];
    const act = (name: string, tip: string, fn: () => void, disabled = false) => h('button', { title: tip, disabled, onclick: () => { fn(); update(); } }, name);
    keyInfo.replaceChildren(
      h('label', {}, '時間 ', numberInput(() => k.time, (v) => { k.time = v; resort(k); update(); }, { min: 0, max: 1, step: 0.01, label: '鍵的時間' })),
      h('label', {}, '值 ', numberInput(() => k.value * c.curveMultiplier, (v) => { k.value = Math.min(1, Math.max(lo, v / (c.curveMultiplier || 1))); update(); }, { label: '鍵的值' })),
      act('平滑', '依前後鍵自動計算切線', () => autoTangent(keys(), sel)),
      act('平', '水平切線', () => { k.inTangent = k.outTangent = 0; }),
      act('線性', '兩側改成直線', () => {
        const ks = keys(), a = ks[sel - 1], b = ks[sel + 1];
        if (a) k.inTangent = a.outTangent = (k.value - a.value) / Math.max(1e-4, k.time - a.time);
        if (b) k.outTangent = b.inTangent = (b.value - k.value) / Math.max(1e-4, b.time - k.time);
      }),
      act('階梯', '保持到下一個鍵', () => { k.outTangent = null; }),
      act('刪除', '刪除這個鍵（Delete）', removeKey, keys().length < 2),
    );
    if (notify) changed();
  }
  const resort = (k: Keyframe) => { keys().sort((a, b) => a.time - b.time); sel = keys().indexOf(k); };
  function removeKey() {
    if (keys().length < 2) return;
    keys().splice(sel, 1);
    sel = Math.max(0, sel - 1);
  }
  const local = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const hit = (x: number, y: number) => keys().findIndex((k) => Math.hypot(X(k.time) - x, Y(k.value) - y) < 9);

  canvas.onpointerdown = (e) => {
    canvas.focus();
    const p = local(e);
    const i = hit(p.x, p.y);
    const handle = i < 0 ? handles().find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 8) : undefined;
    if (handle) {
      const k = keys()[sel], broken = e.altKey;
      drag(e, (m) => {
        const q = local(m), dx = q.x - X(k.time), d = handle.side === 'in' ? -1 : 1;
        const run = Math.max(2, dx * d) * d / (W() - PAD * 2);
        const slope = -(q.y - Y(k.value)) / (H - PAD * 2) * (1 - lo) / run;
        if (handle.side === 'in' || !broken) if (k.inTangent !== null) k.inTangent = slope;
        if (handle.side === 'out' || !broken) if (k.outTangent !== null) k.outTangent = slope;
        update();
      });
    } else if (i >= 0) {
      sel = i;
      update(false);
      const k = keys()[i];
      drag(e, (m) => { const q = local(m); k.time = T(q.x); k.value = V(q.y); resort(k); update(); });
    }
  };
  canvas.ondblclick = (e) => {
    const p = local(e);
    if (hit(p.x, p.y) >= 0) return;
    const k = key(T(p.x), V(p.y));
    keys().push(k);
    resort(k);
    autoTangent(keys(), sel);
    update();
  };
  canvas.onkeydown = (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeKey(); update(); }
  };
  new ResizeObserver(draw).observe(canvas);

  const tabs = c.mode === 'TwoCurves' ? h('select', { ariaLabel: '編輯哪條曲線' }, h('option', { value: 'curveMax' }, '上限曲線'), h('option', { value: 'curveMin' }, '下限曲線')) : null;
  if (tabs) tabs.onchange = () => { which = tabs.value as typeof which; sel = 0; update(false); };
  update(false);
  return h('section', { className: 'curve-editor' },
    h('header', {}, h('strong', {}, label), h('label', { title: '曲線頂端代表的數值' }, '最大值 ',
      numberInput(() => c.curveMultiplier, (v) => { c.curveMultiplier = v; update(); }, { label: '曲線最大值' })), tabs,
      h('button', { className: 'icon', title: '關閉曲線編輯器', ariaLabel: '關閉曲線編輯器', onclick: close }, '✕')),
    canvas, keyInfo,
    h('div', { className: 'curve-presets' }, ...PRESETS.map(([name, make]) =>
      h('button', { onclick: () => { c[which] = make(); sel = 0; update(); } }, name))),
    h('p', { className: 'hint' }, '雙擊新增鍵，拖曳移動，Delete 刪除；按住 Alt 拖切線可拆開兩側'));
}
