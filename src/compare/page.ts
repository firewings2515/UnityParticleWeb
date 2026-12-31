import { dataMaps, loadProblems, materialMaps, parseEffect, shapeMap, useEffect } from '../core/defaults';
import { placeAll } from '../core/hierarchy';
import { PRESETS } from '../core/presets';
import { ParticleSim } from '../core/simulation';
import type { EffectFile } from '../core/types';
import { getMesh, meshSize } from '../core/meshes';
import { isCustom } from '../shader/registry';
import { outside, setGlobals } from '../render/customMaterial';
import { clock as shaderClock } from '../render/customMaterial';
import { fetchModels, readModels } from '../render/modelStore';
import { ParticleView, tiedGroups, updateViews } from '../render/particleView';
import { keepTextures, readPixels, texturesReady } from '../render/textures';
import { DEFAULT_LIGHT, sceneMissing, setLighting, type Plain } from '../render/scenePass';
import { Viewport } from '../render/viewport';
import { cameraPanel } from '../ui/cameraPanel';
import { h, popup } from '../ui/dom';
import { reason, shaderResult } from '../shader/registry';
import { setProcessor, type Processor } from '../core/reciprocal';
import { judge, processorOf, VERDICTS, type Judgement, type Off } from './births';
import { parseCapture, plainOf, Playback, Reference, tally, type Tally } from './playback';
import { ReplaySim, wantsExtras } from './replay';
import { apart, GROUPS, type Apart } from './numbers';
import { boundsView, heatMap, LIMIT, matchLayers } from './tools';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const left = el<HTMLCanvasElement>('left'), ctx = left.getContext('2d', { alpha: false })!;
const right = el('right'), viewport = new Viewport(right), canvas = viewport.renderer.domElement;
const preset = el<HTMLSelectElement>('preset'), layer = el<HTMLSelectElement>('layer');
const seek = el<HTMLInputElement>('seek'), rate = el<HTMLSelectElement>('rate');
const seed = el<HTMLInputElement>('seed'), follow = el<HTMLInputElement>('follow'), table = el('layers'), score = el('score');
const BACKGROUND = '#090e16';
const message = el('message'), pane = document.querySelector<HTMLElement>('.pane')!;
viewport.grid.visible = false;
viewport.setBackground(BACKGROUND);
const scratch = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
/** Layers left out, by their place in the effect. */
const excluded = new Set<number>();
let heat = false, boxes = false;
/** Put in order by hand where nothing tells which layer is drawn first, by their place in the effect. */
const byHand = new Map<number, number>();
/** Whether particles can read the depth and the colours of what is behind them: by the recording, or as chosen here. */
type Choice = '' | 'yes' | 'grey' | 'black';
const readable: { depth: Choice; opaque: Choice } = { depth: '', opaque: '' };
/** Which layers read them. */
function readers(effect: EffectFile, what: 'depth' | 'opaque' | 'around') {
  return effect.systems.filter(s => s.particles && s.renderer.enabled && [s.renderer.material, ...(s.trails.enabled ? [s.renderer.trailMaterial] : [])].some(m => {
    if (what === 'around' && !isCustom(m)) return /Lit$/.test(m.shader) && !m.shader.endsWith('Unlit');
    if (!isCustom(m)) return m.surfaceType === 'Transparent' && (what === 'depth' ? m.softParticles : m.distortion);
    const name = what === 'depth' ? /^_CameraDepthTexture$/ : what === 'opaque' ? /^_CameraOpaqueTexture$/ : /^(unity_SH|unity_Ambient|unity_SpecCube[01]$|_GlossyEnvironment)/;
    return !!shaderResult(m).ok?.passes.some(p => p.uniforms.some(u => name.test(u.name)));
  })).map(s => s.name);
}
/** Whether Unity's own particles are drawn instead of simulated ones; and how far off each way was, for one `view`. */
let replay = false;
const scores = { view: '', simulated: '', replayed: '' };

let reference: Reference | undefined, fps = 60, last = 0, frame = 0;
let playing = true, elapsed = 0, previous = 0, dirty = true, busy = false;
let zoom = 1, dx = 0, dy = 0, rotated = false;

function fit() {
  const aspect = reference ? reference.clip.width / reference.clip.height : 1;
  const height = Math.min(rotated ? pane.clientWidth : pane.clientHeight, (rotated ? pane.clientHeight : pane.clientWidth) / aspect);
  for (const node of [left, right]) {
    node.style.width = Math.round(height * aspect) + 'px';
    node.style.height = Math.round(height) + 'px';
    node.style.transform = 'translate(-50%, -50%) translate(' + dx + 'px,' + dy + 'px) rotate(' + (rotated ? 90 : 0) + 'deg) scale(' + zoom + ')';
  }
  el('reset').textContent = Math.round(zoom * 100) + '%';
}
new ResizeObserver(fit).observe(pane);
new ResizeObserver(() => { dirty = true; }).observe(right);
function reset() { dx = dy = 0; zoom = 1; fit(); }
function scale(factor: number) { zoom = Math.min(8, Math.max(0.5, zoom * factor)); fit(); }
el('reset').onclick = () => { rotated = false; reset(); };
el('rotate').onclick = () => { rotated = !rotated; reset(); };
el('minus').onclick = () => scale(0.8);
el('plus').onclick = () => scale(1.25);
for (const p of document.querySelectorAll<HTMLElement>('.pane')) {
  p.onwheel = e => { e.preventDefault(); scale(Math.exp(-e.deltaY * 0.001)); };
  p.onpointerdown = e => p.setPointerCapture(e.pointerId);
  p.onpointermove = e => {
    if (p.hasPointerCapture(e.pointerId)) { dx += e.movementX; dy += e.movementY; fit(); }
  };
  p.ondblclick = reset;
}

/** On which processor the recording was made, if it shows. */
let cpu: Processor | null = null;
function build(effect: EffectFile) {
  useEffect(effect);
  const places = placeAll(effect.systems), notes = reference?.clip.notes, match = matchLayers(effect.systems, notes?.layers ?? []);
  cpu = reference?.clip.tape ? processorOf(reference.clip.tape, effect.systems, match, notes?.cpu) : null;
  setProcessor(cpu ?? 'intel');
  /** Whether something is drawn on one side only. */
  const missing = !!notes && (effect.systems.some((s, i) => s.particles && s.renderer.enabled && match[i] < 0) || notes.layers.some((l, k) => l.shown && !match.includes(k)));
  // -1 when the field is empty.
  const asked = seed.value === '' ? -1 : seed.valueAsNumber;
  const seeds = effect.systems.map((cfg, i) => asked >= 0 ? asked + i : notes?.layers[match[i]]?.seed ?? (cfg.main.useAutoRandomSeed ? 1 + i : cfg.main.randomSeed));
  layer.replaceChildren(new Option('全部圖層', '-1'));
  const running = effect.systems.map((cfg, i) => {
    const tape = replay && match[i] >= 0 ? reference?.clip.tape : undefined;
    const sim = tape ? new ReplaySim(cfg, tape, match[i], places[i]) : new ParticleSim(cfg, seeds[i], places[i]);
    const view = new ParticleView(cfg, sim);
    viewport.scene.add(view.object);
    layer.add(new Option((i + 1) + ' · ' + cfg.name, String(i)));
    const box = boundsView(cfg, sim);
    if (box) viewport.scene.add(box.view.object);
    const l = notes?.layers[match[i]];
    return { cfg, sim, view, box, rank: [l?.tie ?? -1, l?.trailTie ?? -1] as const, get by() { return byHand.get(i); } };
  });
  const clock = new Playback(running.map(r => r.sim)), lacks = (what: 'depth' | 'opaque'): Plain => { const by = readable[what]; return by === 'yes' ? '' : by || plainOf(notes?.maps, what); };
  if (!replay) ParticleSim.link(effect.systems, clock.sims);
  layer.value = '-1';
  const cells = layerTable(effect, running.map(r => r.sim), seeds, match);
  let count: ReturnType<typeof tally> | null = null, why: ReturnType<typeof judge> | null = null, numbers: ReturnType<typeof apart> | null = null;
  if (notes) {
    // Always of the simulation, also while the recorded particles are shown.
    const others = effect.systems.map((cfg, i) => new ParticleSim(cfg, seeds[i], places[i]));
    ParticleSim.link(effect.systems, others);
    count = tally(others, reference!.clip.fps, notes, match);
    if (reference!.clip.tape) { why = judge(effect.systems, places, seeds, reference!.clip.tape, match); numbers = apart(effect.systems, places, seeds, reference!.clip.tape, match); }
  }
  return {
    effect,
    /** Goes on counting, for a few milliseconds. */
    work() {
      for (const until = performance.now() + 6; count && performance.now() < until;) { const r = count.next(); if (r.done) { count = null; cells.whole(r.value); } }
      for (const until = performance.now() + 6; !count && why && performance.now() < until;) { const r = why.next(); if (r.done) { why = null; cells.why(r.value, reference!.clip.tape!.steps); } }
      for (const until = performance.now() + 6; !count && !why && numbers && performance.now() < until;) { const r = numbers.next(); if (r.done) { numbers = null; cells.numbers(r.value); } }
    },
    dispose() { for (const r of running) { r.view.dispose(); r.box?.dispose(); viewport.scene.remove(r.view.object); if (r.box) viewport.scene.remove(r.box.view.object); } },
    draw(image?: ImageBitmap) {
      clock.show(frame, fps);
      sceneMissing.depth = lacks('depth'); sceneMissing.opaque = lacks('opaque');
      const at = notes && follow.checked ? notes.cameras[frame] : undefined;
      if (at) { viewport.orthographic = notes!.orthographic; viewport.size = at.size; viewport.fov = at.fov; viewport.cameraPose = at; }
      const eye = viewport.cameraPosition, forward = viewport.cameraForward, up = viewport.cameraUp;
      updateViews(running, eye, forward, up, 0, effect.sortingLayers, viewport.orthographic);
      if (!table.hidden) cells.ties(tiedGroups(running, eye, effect.sortingLayers, viewport.orthographic ? forward : undefined), !!notes && running.some(r => r.rank[0] >= 0));
      cells.now(notes ? match.map(k => k < 0 ? null : notes.counts[frame * notes.layers.length + k]) : []);
      const solo = Number(layer.value);
      const render = (all: boolean) => {
        const shown = (i: number) => all || (solo < 0 ? !excluded.has(i) : i === solo);
        running.forEach((r, i) => {
          r.view.object.visible = shown(i);
          if (r.box) { r.box.view.object.visible = !all && boxes && !heat && shown(i); if (r.box.view.object.visible) r.box.view.update(eye, forward, up, 0, 1e5); }
        });
        // What is left out still counts for soft edges.
        viewport.render(running.filter((_, i) => !shown(i)).map(r => r.view.object));
      };
      if (!image) render(true);
      const source = image ?? canvas;
      if (left.width !== source.width || left.height !== source.height) {
        left.width = source.width;
        left.height = source.height;
      }
      ctx.drawImage(source, 0, 0);
      if (image || boxes || solo >= 0 || excluded.size) render(false);
      if (!image || !heat) { score.textContent = ''; return; }
      const { width, height } = left, c = scratch.canvas;
      if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
      scratch.drawImage(canvas, 0, 0, width, height);
      const web = scratch.getImageData(0, 0, width, height).data;
      scratch.drawImage(image, 0, 0);
      const map = scratch.getImageData(0, 0, width, height), { over, mean, drawn, areaA, areaB, shift, alone } = heatMap(map.data, web, notes?.background);
      ctx.putImageData(map, 0, 0);
      const seen = JSON.stringify([frame, solo, [...excluded], [...byHand], sceneMissing, seed.value, eye, forward, viewport.size, viewport.fov, viewport.orthographic]);
      if (scores.view !== seen) { scores.view = seen; scores.simulated = scores.replayed = ''; }
      scores[replay ? 'replayed' : 'simulated'] = (over * 100).toFixed(1) + '%（' + (drawn === null ? '' : '占可見範圍 ' + (drawn * 100).toFixed(0) + '%，') + '平均差 ' + mean.toFixed(1)
        + (shift ? '；兩邊都有畫的地方，網頁比 Unity ' + shift.map((v, k) => 'RGB'[k] + (v < 0 ? '−' : '+') + Math.abs(v).toFixed(1)).join(' ') + '，只有一邊有畫的占 ' + (alone * 100).toFixed(0) + '%' : '') + '）'
        + (missing ? '，有圖層對不上，分數不完整' : '') + (areaA > 0 && !areaB ? '，網頁這一格是空白' : areaB > 0 && !areaA ? '，Unity 這一格是空白' : '');
      score.textContent = '差超過 ' + LIMIT + '/255 的像素：' + [scores.simulated && '模擬 ' + scores.simulated, scores.replayed && '回放 ' + scores.replayed].filter(Boolean).join(' · ');
    }
  };
}

/** Why shaders of a layer cannot run here: what it looks like then says nothing about the simulation. */
const broken = (s: EffectFile['systems'][number]) => !s.particles ? [] : [s.renderer.material, ...(s.trails.enabled ? [s.renderer.trailMaterial] : [])].flatMap(m => { const r = isCustom(m) ? shaderResult(m) : null; return r?.error !== undefined ? [r] : []; });

/** One row for every layer; what it returns fills in the counts, null where the recording has no such layer. */
function layerTable(effect: EffectFile, sims: ParticleSim[], seeds: number[], match: number[]) {
  const layers = reference?.clip.notes?.layers, size = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z].map(n => +n.toFixed(3)).join(' × ');
  const rows = effect.systems.flatMap((s, i) => {
    if (!s.particles) return [];
    const on = h('input', { type: 'checkbox', checked: !excluded.has(i), ariaLabel: '顯示 ' + s.name }), web = h('td'), unity = h('td'), off = h('td'), first = h('td', {}, layers ? '計算中' : '—'), frames = h('td', {}, '—'), detail = ['', '', '', '', '', ''].map(() => h('td', {}, '—')), cause = h('td', {}, reference?.clip.tape ? '計算中' : '—'), mean = h('td', {}, '—');
    on.onchange = () => { if (on.checked) excluded.delete(i); else excluded.add(i); dirty = true; differs(); };
    const m = s.renderer.renderMode === 'Mesh' ? meshSize(getMesh(s.renderer.mesh)).half : null, other = layers?.[match[i]];
    const line = h('tr', {}, h('td', {}, on), h('th', { scope: 'row' }, s.name, ...(broken(s).length ? [h('small', { title: broken(s).map(reason).join('\n') }, '（不支援的 shader，不比畫面）')] : [])), web, unity, off, first, frames, mean, ...detail, cause, h('td', {}, String(seeds[i])), h('td', {}, m ? size({ x: m.x * 2, y: m.y * 2, z: m.z * 2 }) : '—'), h('td', {}, other?.mesh ? size(other.meshSize) : '—'));
    return [{ i, web, unity, off, first, frames, mean, detail, cause, line }];
  });
  table.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ...['顯示', '圖層', 'Web 粒子數', 'Unity 粒子數', '差', '首次不同', '畫面影格不同', '平均差', '60 Hz 步數不同', '套用 Unity 壽命後', '最早不同的步', '最大差', '未配對的出生', '壽命超出範圍', '原因', 'Seed', 'Web 網格大小', 'Unity 網格大小'].map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...rows.map(r => r.line))));
  const extra = layers?.filter((l, k) => l.shown && !match.includes(k)).map(l => l.name) ?? [];
  const without = layers ? effect.systems.filter((s, i) => s.particles && match[i] < 0).map(s => s.name) : [], tape = reference?.clip.tape;
  const poor = tape ? effect.systems.filter((s, i) => match[i] >= 0 && wantsExtras(s) && tape.lacks(match[i])).map(s => s.name) : [];
  if (extra.length) table.append(h('p', {}, '錄製檔裡有、特效裡沒有的圖層：' + extra.join('、')));
  const magenta = effect.systems.flatMap(s => broken(s).map(r => `${s.name}：${reason(r)}`));
  if (reference?.clip.tape) table.append(h('p', {}, `Unity 的電腦：${cpu ? `${cpu === 'amd' ? 'AMD' : 'Intel'}${reference.clip.notes?.cpu ? '' : '（由錄製的壽命推算）'}` : '看不出是 Intel 或 AMD，以 Intel 計算'}。兩種 CPU 的粒子壽命可能差一個最小單位，剛好活整數步的粒子會因此多留或少留一步。`));
  if (magenta.length) table.append(h('p', {}, '以下圖層的 shader 不能用，網頁畫成洋紅色；它們的顏色差異不是模擬誤差，粒子數仍可比較：'), ...[...new Set(magenta)].map(t => h('p', {}, t)));
  if (without.length) table.append(h('p', {}, '特效裡有、錄製檔裡沒有的圖層（回放時仍由網頁模擬）：' + without.join('、')));
  if (poor.length) table.append(h('p', {}, 'Unity 沒有給出 Custom Data 等頂點資料的圖層（回放時由網頁計算）：' + poor.join('、')));
  const note = h('p'), ties = h('div'), values = h('div', {}, ...tape ? [h('p', {}, '粒子數值：計算中')] : []);
  for (const [what, name, setting] of [['depth', '場景深度', 'URP Asset 或相機的 Depth Texture，以及 Universal Renderer 的 Depth Texture Mode 是否為 After Opaques'], ['opaque', '場景顏色', 'URP Asset 或相機的 Opaque Texture']] as const) {
    const who = readers(effect, what); if (!who.length) continue;
    const maps = reference?.clip.notes?.maps, known = maps?.[what] ?? -1, plain = plainOf(maps, what) === 'black' ? '黑色' : '灰色';
    const pick = h('select', { ariaLabel: `${name}當成讀得到或讀不到` }, ...[['', `自動（${known === 0 ? `讀不到，${plain}` : '讀得到'}）`], ['yes', '讀得到'], ['grey', '讀不到，灰色'], ['black', '讀不到，黑色']].map(([v, t]) => new Option(t, v, false, readable[what] === v)));
    pick.onchange = () => { readable[what] = pick.value as Choice; dirty = true; };
    const how = maps ? `（相機${maps.asked ? '有' : '沒有'}要求深度，${maps.copy || '複製時機不明'}，MSAA ${maps.msaa}×）` : '';
    const said = !reference ? '' : known === 0 ? `錄製時 Unity 的透明粒子讀不到${name}${what === 'depth' ? how : ''}，shader 讀到的是一張純${plain}的貼圖，網頁也照著畫。如果遊戲裡讀得到，請檢查 ${setting}，再重新錄製。`
      : known === 1 ? `錄製時讀得到。` : `錄製檔沒有記下當時讀不讀得到，先當成讀得到。如果畫面差很多，可以改成「讀不到」試試；確定的做法是檢查 ${setting}，再用新版工具重新錄製。`;
    table.append(h('p', {}, `會讀${name}的圖層：${who.join('、')}。${said} `, pick));
  }
  const around = readers(effect, 'around'), told = reference?.clip.notes;
  if (told?.maps?.features?.length) table.append(h('p', {}, `錄製時 Renderer 開啟的 Renderer Feature（網頁沒有，會改變畫面的要先關掉再錄）：${told.maps.features.join('、')}`));
  if (around.length && told?.light.shadows) table.append(h('p', {}, '主光源開了陰影，而且有粒子會投射或接收陰影，網頁沒有陰影。要分辨差異是否來自陰影，請把主光源的 Shadow Type 設成 No Shadows 再錄一次。'));
  if (around.length && reference?.clip.notes) {
    const a = reference.clip.notes.around, modes: Record<string, string> = { Skybox: '天空盒', Trilight: '三段漸層', Flat: '單一顏色', Custom: '自訂' };
    table.append(h('p', {}, `會受環境光或反射影響的圖層：${around.join('、')}。${a ? `環境光來源是${modes[a.mode] ?? a.mode}，${a.cube ? '有' : '沒有'}環境反射，都依錄製時的數值。` : '錄製檔只記了環境光的單一顏色，場景用天空盒或漸層時會不準，也沒有反射；請更新套件後重新錄製。'}`));
  }
  const set = reference?.clip.notes?.globals, asked = effect.systems.flatMap(s => s.particles ? [s.renderer.material, ...(s.trails.enabled ? [s.renderer.trailMaterial] : [])].filter(isCustom).flatMap(m => outside(m)).map(name => ({ name, layer: s.name })) : []);
  for (const name of new Set(asked.map(a => a.name))) {
    const who = [...new Set(asked.filter(a => a.name === name).map(a => a.layer))].join('、'), found = set?.find(g => g.name === name);
    table.append(h('p', {}, `${who} 的 shader 會讀 ${name}，它不在 Properties 裡，只有腳本能設定。${found ? (found.value.length ? `錄製時是 ${found.value.map(v => +v.toFixed(4)).join('、')}，網頁照著用。` : '錄製時是一張貼圖，網頁沒有這張圖，結果會不同。') : set ? '錄製時沒有設定，兩邊都是 0。' : '網頁當成 0；專案有設定的話會不同，請更新套件後重新錄製。'}`));
  }
  table.append(values, note, ties);
  let shownTies = '';
  function differs() {
    const odd = layers ? effect.systems.filter((_, i) => match[i] >= 0 && layers[match[i]].shown === excluded.has(i)).map(s => s.name) : [];
    note.textContent = odd.length ? '兩邊顯示的圖層不同：' + odd.join('、') : '';
  }
  differs();
  return {
    /** What this frame leaves to the materials, with a way to try another order. */
    ties(groups: number[][], known: boolean) {
      const now = JSON.stringify([groups, known]);
      if (now === shownTies) return;
      shownTies = now;
      ties.replaceChildren(...groups.length ? [h('p', {}, `這一格有圖層的排序值完全相同，先後由 Unity 依材質決定${known ? '，已採用錄製檔記下的順序' : '；這裡沒有這項資料，先依清單順序畫，可能和 Unity 不同'}。要固定先後，請在 Unity 設定 Order in Layer。填數字可以試排，小的先畫，留空則自動：`)] : [],
        ...groups.map(g => h('p', {}, ...g.flatMap((i, k) => {
          const box = h('input', { type: 'number', step: '1', value: String(byHand.get(i) ?? ''), ariaLabel: `${effect.systems[i].name} 的試排順序` });
          box.onchange = () => { if (box.value === '' || !Number.isFinite(box.valueAsNumber)) byHand.delete(i); else byHand.set(i, box.valueAsNumber); dirty = true; };
          return [(k ? '　' : '') + effect.systems[i].name + ' ', box];
        }))));
    },
    /** Over the whole recording. */
    whole(list: (Tally | null)[]) {
      for (const r of rows) {
        const t = list[r.i];
        if (!t) { r.first.textContent = '—'; continue; }
        r.first.textContent = t.first < 0 ? '全部相同' : `第 ${t.first} 格（Web ${t.at[0]}、Unity ${t.at[1]}）`;
        r.frames.textContent = `${t.wrong} / ${t.frames} 格`;
        r.mean.textContent = t.unity ? ((t.web / t.unity - 1) * 100).toFixed(1) + '%' : t.web ? '—' : '0.0%';
        r.mean.className = t.unity ? Math.abs(t.web / t.unity - 1) > 0.05 ? 'off' : '' : t.web ? 'off' : '';
      }
    },
    /** By the particles themselves, at every step of the simulation: a picture is only taken every so often, and what differs between two of them does not show there. */
    /** Whether other random numbers explain what differs between the particles of both sides. */
    numbers(list: (Apart[] | null)[]) {
      const round = (v: number) => +v.toPrecision(3);
      values.replaceChildren(h('p', {}, '粒子數值，網頁自己的模擬和 Unity 比（換 16 個 Seed 重跑，看差異是不是亂數造成的）：'), ...list.flatMap((l, i) => l ? [h('p', {}, `${effect.systems[i].name}：` + l.map((a, g) => GROUPS[g] + (a.verdict === 'same' ? '相同' : a.verdict === 'chance' ? (reference?.clip.notes?.layers[match[i]]?.seed === seeds[i] ? 'Seed 相同但數值不同，範圍相符（抽亂數的順序不同，請回報）' : '只有亂數不同，範圍相符')
        : a.verdict === 'outside' ? `超出亂數範圍（${round(a.off * 100)}% 的值，第 ${a.step} 步起），請回報` : `不受亂數影響卻不同（最多差 ${round(a.off)}，第 ${a.step} 步起），是模擬的誤差，請回報`)).join('；'))] : []));
    },
    why(list: (Judgement | null)[], steps: number) {
      const at = (o: Off) => o.first < 0 ? '—' : `第 ${o.first} 步（Web ${o.at[0]}、Unity ${o.at[1]}）`, sign = (n: number) => (n > 0 ? '+' : '') + n;
      for (const r of rows) {
        const v = list[r.i];
        r.cause.textContent = v ? VERDICTS[v.verdict] : '—'; r.cause.className = v?.verdict === 'wrong' ? 'off' : '';
        const o = v && (v.fitted?.wrong ? v.fitted : v.raw);
        (v && o ? [`${v.raw.wrong} / ${steps} 步`, v.fitted ? `${v.fitted.wrong} / ${steps} 步` : '壽命固定', at(o), sign(o.most), v.unpaired ? `Web ${v.unpaired.web}、Unity ${v.unpaired.unity}` : '由其他粒子發射', String(v.outside)] : r.detail.map(() => '—')).forEach((text, k) => { r.detail[k].textContent = text; });
      }
    },
    now(counts: (number | null)[]) {
      for (const r of rows) {
        const n = sims[r.i].place.active ? sims[r.i].count : 0, u = counts[r.i] ?? null;
        r.web.textContent = String(n); r.unity.textContent = u === null ? '—' : String(u);
        r.off.textContent = u === null ? '—' : (n > u ? '+' : '') + (n - u); r.off.className = u !== null && n !== u ? 'off' : '';
      }
    }
  };
}

for (const name of Object.keys(PRESETS)) preset.add(new Option(name, name));
preset.selectedIndex = 1;
let player = build(PRESETS[preset.value]());
function show(n: number) {
  frame = Math.min(last, Math.max(0, n));
  seek.value = String(frame);
  dirty = true;
}
function timeline() {
  fps = reference?.clip.fps ?? 60;
  last = reference ? reference.clip.frames.length - 1 : Math.ceil(fps * Math.max(5, ...player.effect.systems.map(s => s.main.duration)));
  seek.max = String(last);
  el('source').textContent = reference ? '參考影格' : 'Web 基準';
  el('label').textContent = reference ? captureName : player.effect.name;
  el('clear').hidden = !reference;
  elapsed = previous = 0;
  show(0);
  reset();
}
function play(on: boolean) {
  playing = on;
  elapsed = previous = 0;
  el('play').textContent = on ? '暫停' : '播放';
}
function step(delta: number) { play(false); show(frame + delta); }
el('play').onclick = () => play(!playing);
el('restart').onclick = () => { show(0); play(true); };
el('prev').onclick = () => step(-1);
el('next').onclick = () => step(1);
layer.onchange = () => { dirty = true; };
seek.oninput = () => { play(false); show(seek.valueAsNumber); };
window.onkeydown = e => {
  if (e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.target.type !== 'range') || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    step(e.key === 'ArrowLeft' ? -1 : 1);
  }
};

let captureName = '';
function setReference(next?: Reference, name = '') {
  reference?.dispose();
  reference = next;
  captureName = name;
  message.textContent = '';
  const notes = next?.clip.notes;
  viewport.resolution = next ? next.clip : null;
  viewport.setBackground(notes?.background || BACKGROUND);
  viewport.setClip(notes?.near ?? 0.1, notes?.far ?? 500);
  setLighting(notes?.light ?? DEFAULT_LIGHT, notes?.around);
  setGlobals(notes?.globals);
  shaderClock.start = Math.max(0, notes?.time ?? 0);
  el('follows').hidden = !notes; el('heat').hidden = !next;
  el('replays').hidden = !next?.clip.tape;
  replay = el<HTMLInputElement>('replay').checked = false; scores.view = '';
  readable.depth = readable.opaque = '';
  if (!next) press('heat', heat = false);
  rebuild();
  if (notes) {
    // Leave out what the recording leaves out.
    excluded.clear();
    matchLayers(player.effect.systems, notes.layers).forEach((k, i) => { if (k >= 0 && !notes.layers[k].shown) excluded.add(i); });
    rebuild();
    const said = [notes.background === '' && '相機的背景不是單一顏色', notes.time < 0 && player.effect.systems.some(s => s.particles && isCustom(s.renderer.material)) && '不是在 Play 模式錄的，shader 的時間對不上',
      readers(player.effect, 'around').length > 0 && (notes.around
        ? [!notes.light.simple && '場景有多盞燈，網頁只有一盞方向光', notes.around.probes && '粒子可能使用 Light Probe 或 Reflection Probe，網頁沒有'].filter(Boolean).join('；')
        : !notes.light.simple && '這是舊的錄製檔，沒有記下天空盒或漸層的環境光與反射，會受光的圖層顏色會不同；請更新套件後重新錄製'),
      notes.around?.fog && '場景開了霧，網頁沒有',
      notes.maps?.depth === 0 && readers(player.effect, 'depth').length > 0 && '錄製時 Unity 的透明粒子讀不到場景深度，網頁也照著畫（見「圖層」）', notes.maps?.opaque === 0 && readers(player.effect, 'opaque').length > 0 && '錄製時 Unity 的透明粒子讀不到場景顏色，網頁也照著畫（見「圖層」）'].filter(Boolean);
    if (said.length) message.textContent = '注意：' + said.join('；');
  }
  timeline();
}
el('clear').onclick = () => setReference();
function rebuild() { const { effect } = player, n = frame, only = layer.value; player.dispose(); player = build(effect); layer.value = only; show(n); }
function press(id: string, on: boolean) { el(id).ariaPressed = String(on); dirty = true; }
el('heat').onclick = () => press('heat', heat = !heat);
el('boxes').onclick = () => press('boxes', boxes = !boxes);
el('table').onclick = () => { table.hidden = !table.hidden; dirty = true; el('table').ariaExpanded = String(!table.hidden); };
el('camera').onclick = () => { popup(el('camera'), cameraPanel(viewport, () => { follow.checked = false; dirty = true; })); };
follow.onchange = () => { dirty = true; };
el('replay').onchange = () => { replay = el<HTMLInputElement>('replay').checked; rebuild(); };
seed.onchange = () => { if (seed.value !== '') seed.value = String(Math.min(2 ** 31, Math.max(0, Math.trunc(seed.valueAsNumber) || 0))); rebuild(); };
function error(e: unknown) { message.textContent = e instanceof Error ? e.message : String(e); }
async function load(task: () => Promise<void>) {
  if (busy) return;
  busy = preset.disabled = true;
  message.textContent = '讀取中…';
  try { await task(); }
  catch (e) { error(e); play(false); }
  finally { busy = preset.disabled = false; previous = 0; }
}
function replace(effect: EffectFile) {
  player.dispose();
  excluded.clear(); byHand.clear(); readable.depth = readable.opaque = '';
  player = build(effect);
  keepTextures(new Set(effect.systems.flatMap(s => materialMaps(s))));
  message.textContent = '';
  timeline();
}
preset.onchange = () => {
  if (busy) return;
  replace(PRESETS[preset.value]());
};
function picker(button: string, id: string, read: (file: File) => Promise<void>) {
  const input = el<HTMLInputElement>(id);
  el(button).onclick = () => { if (!busy) input.click(); };
  input.onchange = () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void load(() => read(file));
  };
}
picker('open', 'effect', async file => {
  const text = await file.text(), effect = parseEffect(text), lost = [...loadProblems()];
  await readModels(text);
  const { lost: models } = await fetchModels(effect);
  await readPixels(effect.systems.flatMap(shapeMap));
  useEffect(effect);
  try { await texturesReady(effect.systems.flatMap(s => materialMaps(s)), effect.systems.flatMap(s => [s.renderer.material, s.renderer.trailMaterial].flatMap(dataMaps))); }
  finally { useEffect(player.effect); }
  replace(effect);
  preset.selectedIndex = -1;
  if (models.length) lost.unshift('缺少模型 ' + models.join(', '));
  if (lost.length) message.textContent = `${lost.length} 項和原本不同：${lost.join('；')}`;
});
picker('load', 'capture', async file => {
  if (file.size > 512 * 1024 * 1024) throw Error('參考檔上限為 512 MiB');
  const next = new Reference(parseCapture(await file.arrayBuffer()));
  try { await next.get(0); }
  catch (e) { next.dispose(); throw e; }
  setReference(next, file.name);
});

async function animate(now: number) {
  try {
    if (busy) return;
    player.work();
    if (playing && previous && !dirty) {
      elapsed += Math.min(0.1, (now - previous) / 1000) * fps * Number(rate.value);
      const steps = Math.floor(elapsed);
      elapsed -= steps;
      if (steps) show((frame + steps) % (last + 1));
    }
    previous = now;
    if (!dirty) return;
    dirty = false;
    const image = reference ? await reference.get(frame) : undefined;
    if (dirty || busy) { dirty = true; return; }
    player.draw(image);
    el('frame').textContent = 'F ' + frame + ' / ' + last + ' · ' + fps + ' fps';
    el('time').textContent = (frame / fps).toFixed(3) + ' s';
  } catch (e) { error(e); play(false); }
  finally { requestAnimationFrame(animate); }
}
timeline();
requestAnimationFrame(animate);
