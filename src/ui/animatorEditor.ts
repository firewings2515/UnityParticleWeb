import { defaultState } from '../core/defaults';
import { NO_CLIP, type ModelData } from '../core/model';
import type { AnimatorState, SourceConfig } from '../core/types';
import { h } from './dom';
import { check, num, row, select, slider, type Ctx } from './fields';

const MOST = 32;

/** The states of an Animator, each with its motion and the transition out of it. */
export function animatorRows(ctx: Ctx, o: SourceConfig, model: ModelData | undefined): HTMLElement[] {
  const clips = model?.clips ?? [], done = () => { ctx.change(); ctx.rebuild(); };
  const free = (base: string) => { let name = base; for (let i = 1; o.states.some(s => s.name === name); i++) name = `${base} ${i}`; return name; };
  /** `none`: whether it may also be without a clip. */
  const clip = (label: string, at: { clip: string }, none: boolean) => {
    const el = h('select', { ariaLabel: label }, ...clips.map(c => h('option', { value: c.name }, `${c.name}（${c.length.toFixed(2)} 秒）`)), none || !clips.length ? h('option', { value: NO_CLIP }, '不播放') : null);
    el.value = clips.some(c => c.name === at.clip) ? at.clip : at.clip === NO_CLIP && none ? NO_CLIP : clips[0]?.name ?? NO_CLIP;
    el.onchange = () => { at.clip = el.value; ctx.change(); };
    return el;
  };
  /** Its names mean other things elsewhere, with other limits. */
  const value = (label: string, get: () => number, set: (v: number) => void, min: number, max: number, tip = '') => num(ctx, label, { get value() { return get(); }, set value(v: number) { set(Math.min(max, Math.max(min, v))); } }, 'value', { min, max, step: 0.01 }, tip);

  const motion = (s: AnimatorState): HTMLElement[] => {
    if (s.motion === 'Clip') return [row('Clip', clip('Clip', s, true), '這個狀態播放的動畫')];
    const low = Math.min(...s.motions.map(m => m.threshold)), high = Math.max(...s.motions.map(m => m.threshold));
    return [
      ...(high > low ? [slider(ctx, 'Parameter', s, 'blend', low, high, '落在兩個門檻之間時，兩段動畫依比例混合')] : []),
      h('div', { className: 'sub-head' }, 'Motions', h('button', { title: '新增動畫', ariaLabel: '新增動畫', disabled: s.motions.length >= MOST, onclick: () => { s.motions.push({ clip: clips[Math.min(s.motions.length, clips.length - 1)]?.name ?? '', threshold: s.motions.length ? high + 1 : 0 }); done(); } }, '＋')),
      ...s.motions.map((m, i) => row(`Threshold ${i + 1}`, h('div', { className: 'split' }, threshold(m, i, s), clip(`動畫 ${i + 1}`, m, false), h('button', { title: '移除', ariaLabel: `移除動畫 ${i + 1}`, style: 'flex: none', disabled: s.motions.length < 2, onclick: () => { s.motions.splice(i, 1); done(); } }, '−')), '參數等於這個值時只播這段動畫')),
    ];
  };
  const threshold = (m: { threshold: number }, i: number, s: AnimatorState) => {
    const el = h('input', { type: 'number', value: String(m.threshold), step: '0.1', ariaLabel: `門檻 ${i + 1}` });
    el.onchange = () => { if (Number.isFinite(el.valueAsNumber)) m.threshold = el.valueAsNumber; const all = s.motions.map(x => x.threshold); s.blend = Math.min(Math.max(...all), Math.max(Math.min(...all), s.blend)); done(); };
    return el;
  };

  const state = (s: AnimatorState, i: number) => {
    const name = h('input', { type: 'text', value: s.name, maxLength: 80, ariaLabel: `狀態 ${i + 1} 的名稱` });
    name.onchange = () => { const old = s.name, now = name.value.trim(); s.name = ''; s.name = now ? free(now) : old; for (const x of o.states) if (x.next === old) x.next = s.name; done(); };
    const next = h('select', { ariaLabel: 'Next State' }, h('option', { value: '' }, '停在這個狀態'), ...o.states.map(x => h('option', { value: x.name }, x.name)));
    next.value = o.states.some(x => x.name === s.next) ? s.next : '';
    next.onchange = () => { s.next = next.value; done(); };
    return h('div', { className: 'burst' },
      h('div', { className: 'sub-head' }, name, h('button', { title: '移除', ariaLabel: `移除狀態 ${s.name}`, disabled: o.states.length < 2, onclick: () => { o.states.splice(i, 1); for (const x of o.states) if (x.next === s.name) x.next = ''; done(); } }, '−')),
      motionKind(s), ...motion(s), num(ctx, 'Speed', s, 'speed', { step: 0.01, min: -100, max: 100 }, '負數會倒著播'), check(ctx, 'Loop', s, 'loop'), row('Next State', next, '播到 Exit Time 時過渡到哪個狀態'),
      ...(next.value ? [
        value('Exit Time', () => s.exitTime, v => { s.exitTime = v; }, 0, 1000, '播到第幾圈時離開：0.75 是四分之三圈。1 以下每一圈都會檢查，大於 1 只檢查一次'),
        check(ctx, 'Fixed Duration', s, 'fixedDuration', '勾選時過渡長度以秒計，否則以這個狀態的一圈為 1', true),
        value('Transition Duration', () => s.duration, v => { s.duration = v; }, 0, 1000, s.fixedDuration ? '兩段動畫混合幾秒' : '兩段動畫混合幾圈'),
        value('Transition Offset', () => s.offset, v => { s.offset = v; }, 0, 1, '下一個狀態從它的第幾圈開始播'),
      ] : []));
  };
  const motionKind = (s: AnimatorState) => {
    const el = select(ctx, 'Motion', s, 'motion', ['Clip', 'BlendTree'], { BlendTree: 'Blend Tree (1D)' }, true, '播一段動畫，或依參數混合好幾段'), pick = el.querySelector('select')!, then = pick.onchange;
    pick.onchange = e => { if (pick.value === 'BlendTree' && !s.motions.length) s.motions = [0, 1].map(k => ({ clip: k ? clips.find(c => c.name !== s.clip)?.name ?? '' : s.clip === NO_CLIP ? '' : s.clip, threshold: k })); then?.call(pick, e); };
    return el;
  };
  return [
    h('div', { className: 'sub-head' }, 'States（由第一個開始）', h('button', { title: '新增狀態', ariaLabel: '新增狀態', disabled: o.states.length >= MOST, onclick: () => {
      const last = o.states.at(-1), made = defaultState(free('State'), clips[Math.min(o.states.length, clips.length - 1)]?.name ?? '');
      o.states.push(made);
      if (last && !last.next) last.next = made.name;
      done();
    } }, '＋')),
    ...o.states.map(state),
  ];
}

/** A slider for every blend shape of a model. */
export function shapeRows(ctx: Ctx, o: SourceConfig, model: ModelData | undefined): HTMLElement[] {
  const all = new Map((model?.meshes ?? []).flatMap(m => m.shapes ?? []).map(s => [s.name, s.weight]));
  if (!all.size) return [];
  return [h('div', { className: 'sub-head' }, `Blend Shapes（${all.size}）`), h('div', { className: 'shape-weights' }, ...[...all].map(([name, weight]) => slider(ctx, name, {
    get weight() { return o.shapeWeights.find(w => w.name === name)?.weight ?? weight; },
    set weight(v: number) { const w = o.shapeWeights.find(x => x.name === name); if (w) w.weight = v; else o.shapeWeights.push({ name, weight: v }); },
  }, 'weight', 0, 100, '動畫會改變它時，以動畫為準')))];
}
