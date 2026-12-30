import { dataMaps, materialMaps, parseEffect, shapeMap, useEffect } from '../core/defaults';
import { placeAll } from '../core/hierarchy';
import { PRESETS } from '../core/presets';
import { ParticleSim } from '../core/simulation';
import type { EffectFile } from '../core/types';
import { getMesh, meshSize } from '../core/meshes';
import { isCustom } from '../shader/registry';
import { clock as shaderClock } from '../render/customMaterial';
import { fetchModels, readModels } from '../render/modelStore';
import { ParticleView, updateViews } from '../render/particleView';
import { keepTextures, readPixels, texturesReady } from '../render/textures';
import { DEFAULT_LIGHT, setLighting } from '../render/scenePass';
import { Viewport } from '../render/viewport';
import { cameraPanel } from '../ui/cameraPanel';
import { h, popup } from '../ui/dom';
import { parseCapture, Playback, Reference } from './playback';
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

function build(effect: EffectFile) {
  useEffect(effect);
  const places = placeAll(effect.systems), notes = reference?.clip.notes, match = matchLayers(effect.systems, notes?.layers ?? []);
  // -1 when the field is empty.
  const asked = seed.value === '' ? -1 : seed.valueAsNumber;
  const seeds = effect.systems.map((cfg, i) => asked >= 0 ? asked + i : notes?.layers[match[i]]?.seed ?? (cfg.main.useAutoRandomSeed ? 1 + i : cfg.main.randomSeed));
  layer.replaceChildren(new Option('全部圖層', '-1'));
  const running = effect.systems.map((cfg, i) => {
    const sim = new ParticleSim(cfg, seeds[i], places[i]);
    const view = new ParticleView(cfg, sim);
    viewport.scene.add(view.object);
    layer.add(new Option((i + 1) + ' · ' + cfg.name, String(i)));
    const box = boundsView(cfg, sim);
    if (box) viewport.scene.add(box.view.object);
    return { cfg, sim, view, box };
  });
  const clock = new Playback(running.map(r => r.sim));
  ParticleSim.link(effect.systems, clock.sims);
  layer.value = '-1';
  const cells = layerTable(effect, running.map(r => r.sim), seeds, match);
  return {
    effect,
    dispose() { for (const r of running) { r.view.dispose(); r.box?.dispose(); viewport.scene.remove(r.view.object); if (r.box) viewport.scene.remove(r.box.view.object); } },
    draw(image?: ImageBitmap) {
      clock.show(frame, fps);
      const at = notes && follow.checked ? notes.cameras[frame] : undefined;
      if (at) { viewport.orthographic = notes!.orthographic; viewport.size = at.size; viewport.fov = at.fov; viewport.cameraPose = at; }
      const eye = viewport.cameraPosition, forward = viewport.cameraForward, up = viewport.cameraUp;
      updateViews(running, eye, forward, up, 0, effect.sortingLayers, viewport.orthographic);
      cells(notes ? match.map(k => k < 0 ? null : notes.counts[frame * notes.layers.length + k]) : []);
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
      const map = scratch.getImageData(0, 0, width, height), { over, mean } = heatMap(map.data, web);
      ctx.putImageData(map, 0, 0);
      score.textContent = '差超過 ' + LIMIT + '/255 的像素 ' + (over * 100).toFixed(1) + '% · 平均差 ' + mean.toFixed(1);
    }
  };
}

/** One row for every layer; what it returns fills in the counts, null where the recording has no such layer. */
function layerTable(effect: EffectFile, sims: ParticleSim[], seeds: number[], match: number[]) {
  const layers = reference?.clip.notes?.layers, size = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z].map(n => +n.toFixed(3)).join(' × ');
  const rows = effect.systems.flatMap((s, i) => {
    if (!s.particles) return [];
    const on = h('input', { type: 'checkbox', checked: !excluded.has(i), ariaLabel: '顯示 ' + s.name }), web = h('td'), unity = h('td'), off = h('td');
    on.onchange = () => { if (on.checked) excluded.delete(i); else excluded.add(i); dirty = true; differs(); };
    const m = s.renderer.renderMode === 'Mesh' ? meshSize(getMesh(s.renderer.mesh)).half : null, other = layers?.[match[i]];
    const line = h('tr', {}, h('td', {}, on), h('th', { scope: 'row' }, s.name), web, unity, off, h('td', {}, String(seeds[i])), h('td', {}, m ? size({ x: m.x * 2, y: m.y * 2, z: m.z * 2 }) : '—'), h('td', {}, other?.mesh ? size(other.meshSize) : '—'));
    return [{ i, web, unity, off, line }];
  });
  table.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ...['顯示', '圖層', 'Web 粒子數', 'Unity 粒子數', '差', 'Seed', 'Web 網格大小', 'Unity 網格大小'].map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...rows.map(r => r.line))));
  const extra = layers?.filter((l, k) => l.shown && !match.includes(k)).map(l => l.name) ?? [];
  if (extra.length) table.append(h('p', {}, '錄製檔裡有、特效裡沒有同名的圖層：' + extra.join('、')));
  const note = h('p');
  table.append(note);
  function differs() {
    const odd = layers ? effect.systems.filter((_, i) => match[i] >= 0 && layers[match[i]].shown === excluded.has(i)).map(s => s.name) : [];
    note.textContent = odd.length ? '兩邊顯示的圖層不同：' + odd.join('、') : '';
  }
  differs();
  return (counts: (number | null)[]) => {
    for (const r of rows) {
      const n = sims[r.i].place.active ? sims[r.i].count : 0, u = counts[r.i] ?? null;
      r.web.textContent = String(n); r.unity.textContent = u === null ? '—' : String(u);
      r.off.textContent = u === null ? '—' : (n > u ? '+' : '') + (n - u); r.off.className = u !== null && n !== u ? 'off' : '';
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
  setLighting(notes?.light ?? DEFAULT_LIGHT);
  shaderClock.start = Math.max(0, notes?.time ?? 0);
  el('follows').hidden = !notes; el('heat').hidden = !next;
  if (!next) press('heat', heat = false);
  rebuild();
  if (notes) {
    // Leave out what the recording leaves out.
    excluded.clear();
    matchLayers(player.effect.systems, notes.layers).forEach((k, i) => { if (k >= 0 && !notes.layers[k].shown) excluded.add(i); });
    rebuild();
    const said = [notes.background === '' && '相機的背景不是單一顏色', notes.time < 0 && player.effect.systems.some(s => s.particles && isCustom(s.renderer.material)) && '不是在 Play 模式錄的，shader 的時間對不上',
      !notes.light.simple && player.effect.systems.some(s => s.particles && /Lit$/.test(s.renderer.material.shader) && !s.renderer.material.shader.endsWith('Unlit')) && '場景有多盞燈或環境光不是單一顏色，Lit 材質會不同'].filter(Boolean);
    if (said.length) message.textContent = '注意：' + said.join('；');
  }
  timeline();
}
el('clear').onclick = () => setReference();
function rebuild() { const { effect } = player, n = frame, only = layer.value; player.dispose(); player = build(effect); layer.value = only; show(n); }
function press(id: string, on: boolean) { el(id).ariaPressed = String(on); dirty = true; }
el('heat').onclick = () => press('heat', heat = !heat);
el('boxes').onclick = () => press('boxes', boxes = !boxes);
el('table').onclick = () => { table.hidden = !table.hidden; el('table').ariaExpanded = String(!table.hidden); };
el('camera').onclick = () => { popup(el('camera'), cameraPanel(viewport, () => { follow.checked = false; dirty = true; })); };
follow.onchange = () => { dirty = true; };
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
  excluded.clear();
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
  const text = await file.text(), effect = parseEffect(text);
  await readModels(text);
  const { lost } = await fetchModels(effect);
  await readPixels(effect.systems.flatMap(shapeMap));
  useEffect(effect);
  try { await texturesReady(effect.systems.flatMap(s => materialMaps(s)), effect.systems.flatMap(s => [s.renderer.material, s.renderer.trailMaterial].flatMap(dataMaps))); }
  finally { useEffect(player.effect); }
  replace(effect);
  preset.selectedIndex = -1;
  if (lost.length) message.textContent = '缺少模型 ' + lost.join(', ');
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
