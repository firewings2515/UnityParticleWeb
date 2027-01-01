// Pictures of effect files at chosen moments, for whoever cannot watch them play: /look.html?file=local/effects/a.json&at=0.2,0.5,1,2
// How to use it is in .claude/skills/tune-effect/SKILL.md.
import { SEED, SIZE, type BenchCase } from '../bench/cases';
import { renderCase } from '../bench/render';
import { loadIgnored, loadProblems, parseEffect, useEffect } from '../core/defaults';
import { PRESETS } from '../core/presets';
import type { EffectFile, Vec3 } from '../core/types';
import { fetchModels, readModels } from '../render/modelStore';
import { isCustom, reason, shaderResult } from '../shader/registry';
import { h } from '../ui/dom';

interface Look { name: string; /** What the file asked for and did not get. */ problems: string[]; shots: { at: number; particles: Record<string, number>; /** Share of the picture that is not background. */ covered: number; /** Left, top, right, bottom of that, 0 to 1. */ box: number[] | null; brightest: number }[]; /** Where it was looked at from. */ from?: Vec3; error?: string }

const q = new URLSearchParams(location.search), app = document.querySelector<HTMLElement>('#app')!;
const numbers = (name: string, or: number[]) => { const v = (q.get(name) ?? '').split(',').filter(Boolean).map(Number); return v.length && v.every(Number.isFinite) ? v : or; };
const vector = (name: string, or: Vec3): Vec3 => { const v = numbers(name, []); return v.length === 3 ? { x: v[0], y: v[1], z: v[2] } : or; };
const STILL: Vec3 = { x: 0, y: 0, z: 0 };

const at = numbers('at', [0.1, 0.3, 0.6, 1, 2, 4]).map(t => Math.min(120, Math.max(0, t))).sort((a, b) => a - b), background = /^[0-9a-f]{6}$/i.test(q.get('bg') ?? '') ? `#${q.get('bg')}` : '#1a1d23';
const wide = numbers('wide', [Math.max(160, Math.floor(1200 / Math.min(at.length, 6)))])[0], size = numbers('ortho', [0])[0], only = q.get('only')?.split(','), seed = numbers('seed', [])[0], fit = q.has('fit');

async function open(ref: string): Promise<{ effect: EffectFile; problems: string[] }> {
  // A part of the name is enough, as for scripts/effect.mjs; a path has a dot in it.
  const example = ref && !ref.includes('.') && Object.keys(PRESETS).find(k => k.toLowerCase().includes(ref.toLowerCase()));
  if (example) return { effect: PRESETS[example](), problems: [] };
  const r = await fetch('/' + ref.replace(/^\/+/, ''), { cache: 'no-store' });
  // What is not there comes back as the start page.
  if (!r.ok || r.headers.get('content-type')?.includes('html')) throw new Error(`找不到 ${ref}（路徑從專案資料夾算起；內建範例：${Object.keys(PRESETS).join('、')}）`);
  const text = await r.text(), effect = parseEffect(text), problems = [...loadProblems(), ...loadIgnored()];
  await readModels(text);
  return { effect, problems };
}

async function look(ref: string): Promise<{ el: HTMLElement; result: Look }> {
  const { effect, problems } = await open(ref);
  useEffect(effect);
  const { lost } = await fetchModels(effect);
  if (lost.length) problems.push(`這個瀏覽器沒有特效用到的 ${lost.length} 個模型`);
  const missing = only?.filter(n => !effect.systems.some(s => s.name === n));
  if (missing?.length) problems.push(`沒有名為「${missing.join('」「')}」的物件；有：${effect.systems.map(s => s.name).join('、')}`);
  // The others go on, as what they give birth to may be what is asked for.
  if (only) for (const s of effect.systems) if (s.particles && !only.includes(s.name)) { s.renderer.renderMode = 'None'; s.trails.enabled = false; }
  for (const s of effect.systems) if (s.particles) for (const m of s.trails.enabled ? [s.renderer.material, s.renderer.trailMaterial] : [s.renderer.material]) if (isCustom(m)) { const r = shaderResult(m); if (r.error !== undefined) problems.push(`${s.name}：shader「${m.shader}」${reason(r)}`); }
  const from = vector('from', { x: 0, y: 2.4, z: -6.2 }), to = vector('to', { x: 0, y: 1.4, z: 0 });
  const make = (far: number): BenchCase => ({ id: ref, group: '', title: effect.name, systems: effect.systems, steps: at.map(t => Math.round(t * 60)), background, random: false, play: true, prefab: '',
    camera: { position: { x: to.x + (from.x - to.x) * far, y: to.y + (from.y - to.y) * far, z: to.z + (from.z - to.z) * far }, target: to, ...(size > 0 ? { size: size * far } : {}) }, move: { velocity: vector('move', STILL), acceleration: STILL } });
  const names = effect.systems.filter(s => s.particles).map(s => s.name);
  // The seeds of the file, as in the editor; one that is to change every time is the same here, so that pictures can be compared.
  const draw = (far: number) => renderCase(make(far), undefined, undefined, undefined, undefined, effect.sortingLayers, s => seed ?? (s.main.useAutoRandomSeed ? SEED : s.main.randomSeed));
  const plain = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const read = (shots: Awaited<ReturnType<typeof draw>>): Look['shots'] => shots.map((s, i) => {
    let n = 0, brightest = 0, l = SIZE, t = SIZE, r = -1, b = -1;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const o = (y * SIZE + x) * 4, p = s.pixels;
      if (Math.max(Math.abs(p[o] - plain[0]), Math.abs(p[o + 1] - plain[1]), Math.abs(p[o + 2] - plain[2])) <= 4) continue;
      n++; brightest = Math.max(brightest, p[o], p[o + 1], p[o + 2]); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
    }
    const share = (v: number) => Math.round(v / SIZE * 1000) / 1000, particles: Record<string, number> = {};
    s.systems.forEach((x, k) => { particles[names[k] in particles ? `${names[k]} #${k + 1}` : names[k]] = x.count; });
    return { at: at[i], particles, covered: Math.round(n / SIZE / SIZE * 1000) / 1000, box: n ? [share(l), share(t), share(r + 1), share(b + 1)] : null, brightest };
  });
  let far = 1, shots = await draw(far), seen = read(shots);
  const cut = () => seen.filter(s => s.box?.some(v => v === 0 || v === 1)).map(s => s.at);
  while (fit && cut().length && far < 5) { far *= 1.3; shots = await draw(far); seen = read(shots); }
  const result: Look = { name: effect.name, problems, shots: seen, from: make(far).camera.position };
  const outside = cut();
  const el = h('section', {}, h('h2', {}, `${effect.name}　${ref}${outside.length ? `　（${outside.join('、')} 秒時碰到畫面邊緣${fit ? '' : '；網址加 &fit 自動退後相機'}）` : ''}`), problems.length ? h('ul', { className: 'fx-error' }, ...problems.map(p => h('li', {}, p))) : '', h('div', { className: 'shots' }, ...shots.map((s, i) => {
    const v = h('canvas', { width: SIZE, height: SIZE });
    v.style.width = `${wide}px`; v.getContext('2d')!.putImageData(new ImageData(s.pixels, SIZE), 0, 0);
    return h('figure', {}, v, h('figcaption', {}, `${at[i]} 秒，${s.systems.reduce((a, x, k) => a + (!only || only.includes(names[k]) ? x.count : 0), 0)} 顆`));
  })));
  return { el, result };
}

const results: Look[] = [], refs = q.getAll('file');
Object.assign(window, { look: results });
if (!refs.length) app.append(h('p', {}, '網址加上 ?file=local/effects/名稱.json，或內建範例的名稱：'), h('ul', {}, ...Object.keys(PRESETS).map(k => h('li', {}, h('a', { href: `?file=${encodeURIComponent(k)}` }, k)))));
for (const ref of refs) {
  const { el, result } = await look(ref).catch((e: Error) => ({ el: h('section', {}, h('h2', {}, ref), h('p', { className: 'fx-error' }, e.message)), result: { name: ref, problems: [], shots: [], error: e.message } as Look }));
  app.append(el); results.push(result);
}
document.body.dataset.done = 'true';
