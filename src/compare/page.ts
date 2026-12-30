import { materialMaps, parseEffect, shapeMap, useEffect } from '../core/defaults';
import { placeAll } from '../core/hierarchy';
import { PRESETS } from '../core/presets';
import { ParticleSim } from '../core/simulation';
import type { EffectFile } from '../core/types';
import { fetchModels, readModels } from '../render/modelStore';
import { ParticleView, updateViews } from '../render/particleView';
import { keepTextures, readPixels, texturesReady } from '../render/textures';
import { Viewport } from '../render/viewport';
import { parseCapture, Playback, Reference } from './playback';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const left = el<HTMLCanvasElement>('left'), ctx = left.getContext('2d', { alpha: false })!;
const right = el('right'), viewport = new Viewport(right), canvas = viewport.renderer.domElement;
const preset = el<HTMLSelectElement>('preset'), layer = el<HTMLSelectElement>('layer');
const seek = el<HTMLInputElement>('seek'), rate = el<HTMLSelectElement>('rate');
const message = el('message'), pane = document.querySelector<HTMLElement>('.pane')!;
viewport.grid.visible = false;
viewport.setBackground('#090e16');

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
  const places = placeAll(effect.systems);
  layer.replaceChildren(new Option('全部圖層', '-1'));
  const running = effect.systems.map((cfg, i) => {
    const sim = new ParticleSim(cfg, cfg.main.useAutoRandomSeed ? 1 + i : cfg.main.randomSeed, places[i]);
    const view = new ParticleView(cfg, sim);
    viewport.scene.add(view.object);
    layer.add(new Option((i + 1) + ' · ' + cfg.name, String(i)));
    return { cfg, sim, view };
  });
  const clock = new Playback(running.map(r => r.sim));
  ParticleSim.link(effect.systems, clock.sims);
  return {
    effect,
    dispose() { for (const r of running) r.view.dispose(); },
    draw(image?: ImageBitmap) {
      clock.show(frame, fps);
      updateViews(running, viewport.cameraPosition, viewport.cameraForward, viewport.cameraUp, 0, effect.sortingLayers);
      const solo = Number(layer.value);
      const render = (only: number) => {
        running.forEach((r, i) => { r.view.object.visible = only < 0 || i === only; });
        viewport.render();
      };
      if (!image) render(-1);
      const source = image ?? canvas;
      if (left.width !== source.width || left.height !== source.height) {
        left.width = source.width;
        left.height = source.height;
      }
      ctx.drawImage(source, 0, 0);
      if (image || solo >= 0) render(solo);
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
  if (e.target instanceof HTMLSelectElement || e.altKey || e.ctrlKey || e.metaKey) return;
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
  timeline();
}
el('clear').onclick = () => setReference();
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
  try { await texturesReady(effect.systems.flatMap(s => materialMaps(s))); }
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
