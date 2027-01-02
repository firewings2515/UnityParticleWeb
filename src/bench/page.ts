import { effectSystem, get, loadEffect } from '../pixelfx/library';
import { parseEffect } from '../core/defaults';
import { fmt, h } from '../ui/dom';
import { buildCases, PIXELFX_CASES, pixelfxCases, SIZE, type BenchCase } from './cases';
import { compareColours, compareDistributions, compareImages, compareParticles, FIELDS, ksLimit } from './compare';
import { loadCharacters } from './models';
import { benchShaders, loadSamples, loadShaders } from './shaderCases';
import { setShaders } from '../shader/registry';
import { setProcessor, type Processor } from '../core/reciprocal';
import type { SceneMaps } from '../compare/playback';
import type { Surroundings } from '../render/scenePass';
import type { Global } from '../render/customMaterial';
import { renderCase, type Shot } from './render';

interface UnityReport { /** Of the computer that Unity ran on. */ cpu?: Processor; unity: string; pipeline: string; colorSpace: string; graphics: string; results: { id: string; error: string; ranks?: number[]; maps?: SceneMaps; around?: Surroundings; globals?: Global[]; shots: { step: number; systems: { count: number; data: number[]; center: { x: number; y: number; z: number } }[] }[] }[] }
interface Row { c: BenchCase; ok: boolean; notes: string[]; worst: number; shots: { step: number; web: Shot; unity: ImageData; bad: number; max: number; mean: number }[] }
const DIR = '/unity-bench/Bench/unity/';
const app = document.querySelector<HTMLElement>('#app')!;
app.className = 'bench';

async function unityImage(name: string) {
  const bitmap = await createImageBitmap(await (await get(DIR + name)).blob(), { colorSpaceConversion: 'none' });
  const ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, SIZE, SIZE);
}

async function check(c: BenchCase, unity: UnityReport['results'][number]): Promise<Row> {
  const notes: string[] = [], shots = await renderCase(c, unity.ranks, unity.maps, c.around && unity.around, unity.globals), bg = [1, 3, 5].map(i => parseInt(c.background.slice(i, i + 2), 16));
  if (unity.error) notes.push(`Unity 端錯誤：${unity.error.split('\n')[0]}`);
  const out: Row['shots'] = [];
  for (const [i, web] of shots.entries()) {
    const image = await unityImage(`${c.id}-${web.step}.png`), d = compareImages(web.pixels, image.data, bg);
    out.push({ step: web.step, web, unity: image, ...d });
    if (!c.random && d.bad > (c.slack ?? 0.02)) notes.push(`第 ${web.step} 步畫面有 ${(d.bad * 100).toFixed(1)}% 像素不同`);
    if (c.colours) { const n = unity.shots[i].systems[0].count, limit = ksLimit(n, n); compareColours(web.pixels, image.data, SIZE, bg).forEach((v, k) => { if (v > limit) notes.push(`第 ${web.step} 步 ${'RGB'[k]} 分布距離 ${fmt(v)}`); }); }
    unity.shots?.[i]?.systems.forEach((u, k) => {
      const w = web.systems[k], where = `第 ${web.step} 步${c.systems.length > 1 ? ` ${c.systems[k].name}` : ''}`;
      if (Math.abs(u.count - w.count) > (c.random ? 4 * Math.sqrt(u.count) : 0)) notes.push(`${where} 粒子數 Unity ${u.count}、網頁 ${w.count}`);
      if (!u.count || !w.count) return;
      const apart = Math.hypot(u.center.x - w.center.x, u.center.y - w.center.y, u.center.z - w.center.z);
      if (!c.random && !c.prefab && apart > (c.systems[k].trails.enabled ? 0.05 : c.systems.some(s => s.subEmitters.enabled) ? 0.1 : 0.01)) notes.push(`${where} 包圍盒中心差 ${fmt(apart)}`);
      const values = c.random ? compareDistributions(u, w) : compareParticles(u, w);
      values?.forEach((v, f) => {
        // GetCurrentColor returns 8-bit channels
        const limit = c.random ? Math.max(0.02, ksLimit(u.count, w.count)) : f === 7 ? 0.05 : f > 7 ? 0.006 : 0.002;
        if (v > limit) notes.push(`${where} ${FIELDS[f]}${c.random ? '分布距離' : '差'} ${fmt(v)}`);
      });
    });
  }
  return { c, ok: !notes.length, notes, worst: Math.max(...out.map(s => s.bad)), shots: out };
}

const canvas = (data: Uint8ClampedArray<ArrayBuffer>, label: string) => {
  const el = h('canvas', { width: SIZE, height: SIZE });
  el.getContext('2d')!.putImageData(new ImageData(data, SIZE), 0, 0);
  return h('figure', {}, el, h('figcaption', {}, label));
};
function detail(r: Row) {
  return [h('h2', {}, r.c.title), r.c.random ? h('p', { className: 'hint' }, '有亂數的案例只用統計分布判定。多數和 Unity 逐顆相同，例外見 docs/DIFFERENCES.md。') : '',
    r.notes.length ? h('ul', {}, ...r.notes.map(n => h('li', {}, n))) : h('p', {}, '一致'),
    ...r.shots.map(s => {
      const diff = new Uint8ClampedArray(s.web.pixels.length);
      for (let i = 0; i < diff.length; i++) diff[i] = i % 4 === 3 ? 255 : Math.abs(s.web.pixels[i] - s.unity.data[i]) * 4;
      return h('div', { className: 'shot' }, canvas(s.unity.data as Uint8ClampedArray<ArrayBuffer>, `Unity，第 ${s.step} 步`), canvas(s.web.pixels, '網頁'),
        canvas(diff, `差異 ×4，最大 ${s.max}/255，平均 ${s.mean.toFixed(1)}`));
    })];
}

async function main() {
  const report: UnityReport = await get(`${DIR}results.json`).then(r => r.json()).catch(() => { throw new Error('還沒有 Unity 的結果，執行方式見 docs/BENCH.md'); });
  setProcessor(report.cpu ?? 'intel');
  const local = (p: string) => fetch('/' + p).then(r => (r.ok && !r.headers.get('content-type')?.includes('html') ? r.arrayBuffer() : null));
  if (report.results.some(r => /^(src|anim)-(fbx|glb)-/.test(r.id))) await loadCharacters(local);
  if (report.results.some(r => /^shader-(lty|sinc)-/.test(r.id))) await loadShaders(local);
  if (report.results.some(r => /^(?:sample|shader-(?:ess|nova|inno))-/.test(r.id))) await loadSamples(local);
  setShaders(benchShaders());
  const cases = buildCases();
  for (const id of PIXELFX_CASES) { const { fx, layout } = await loadEffect(id); cases.push(...pixelfxCases(id, () => effectSystem(fx, layout))); }
  const only = new URLSearchParams(location.search).get('only'), trip = new URLSearchParams(location.search).has('trip');
  const list = h('nav', { className: 'bench-list' }), main = h('main', {}, '選擇左邊的案例'), summary = h('span', { role: 'status' });
  app.replaceChildren(h('header', { className: 'toolbar' }, h('strong', {}, 'Unity 一致性測試'), h('a', { href: '/' }, '粒子編輯器'), summary), list, main);
  const rows: Row[] = [];
  Object.assign(window, { bench: rows });
  let group = '';
  for (const c of cases) {
    if (only && !new RegExp(only).test(c.id)) continue;
    const u = report.results.find(r => r.id === c.id);
    // How a texture is packed is only known to what Unity exports.
    if (!u || !trip && /-(dxt|baked)$/.test(c.id)) continue;
    summary.textContent = `比對中：${c.title}`;
    // The same case after a round through Unity: what the exporter of unity-package makes of it (docs/BENCH.md).
    if (trip) {
      const text = await fetch(`/unity-bench/Bench/trip/${c.id}.json`).then(r => (r.ok && !r.headers.get('content-type')?.includes('html') ? r.text() : null));
      if (!text) continue;
      c.systems = parseEffect(text).systems;
    }
    const r = await check(c, u).catch((e): Row => ({ c, ok: false, notes: [String(e.message)], worst: 1, shots: [] }));
    rows.push(r);
    if (c.group !== group) list.append(h('h2', {}, group = c.group));
    const b = h('button', { className: r.ok ? 'ok' : 'bad', onclick: () => {
      list.querySelector('[aria-current]')?.removeAttribute('aria-current');
      b.setAttribute('aria-current', 'true');
      main.replaceChildren(...detail(r));
    } }, h('span', {}, c.title), h('small', {}, r.ok ? '一致' : '有差異'));
    list.append(b);
  }
  summary.textContent = `${report.unity}，${report.pipeline}，${report.colorSpace}：${rows.filter(r => r.ok).length}/${rows.length} 個案例一致`;
  document.body.dataset.done = 'true';
}
main().catch(e => app.replaceChildren(h('p', { className: 'fx-error' }, e.message)));
