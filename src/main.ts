import { DEFAULT_LIGHT, setLighting } from './render/scenePass';
import { defaultSystem, emptyNode, materialMaps, parseEffect, shapeMap, useEffect } from './core/defaults';
import { refuse } from './shader/registry';
import { moveNode, parentOf, placeAll, subtreeEnd } from './core/hierarchy';
import { maxOf } from './core/curve';
import { PRESETS } from './core/presets';
import { newSeed } from './core/rng';
import { FIXED_STEP, ParticleSim } from './core/simulation';
import type { EffectFile, ParticleSystemConfig, Vec3 } from './core/types';
import { ParticleView, updateViews } from './render/particleView';
import { Viewport } from './render/viewport';
import type { ToneMap } from './render/viewport';
import { keepTextures, readPixels, setTextureErrorHandler } from './render/textures';
import { applyEffect, effectSystem, loadEffect, type Entry } from './pixelfx/library';
import { fetchModels, readModels, tidyModels, writeFile } from './render/modelStore';
import { exportUnity } from './unity/exportUnity';
import { drag, fmt, h, popup } from './ui/dom';
import { numberInput } from './ui/fields';
import { Inspector } from './ui/inspector';
import { pixelfxPicker } from './ui/pixelfxPicker';

const STORAGE = 'unity-particle-web:effect';
interface Running { cfg: ParticleSystemConfig; sim: ParticleSim; view: ParticleView }

let effect: EffectFile = PRESETS['火焰 Fire']();
let selected = 0;
let running: Running[] = [];
let playing = true;
let time = 0;
let lead = 0;
let speed = 1;
let dirty = false;
/** Ways to move the whole effect in the preview. */
type Path = ((time: number) => Vec3) | null;
const PATHS: Record<string, Path> = {
  不動: null,
  來回: (t) => ({ x: Math.sin(t * 2) * 2, y: 0, z: 0 }),
  繞圈: (t) => ({ x: Math.sin(t * 2.5) * 1.5, y: 0, z: Math.cos(t * 2.5) * 1.5 - 1.5 }),
};
let path: Path = null;

// ---- Layout -----------------------------------------------------------------
const stage = h('main', { className: 'stage' });
const list = h('div', { className: 'tree' });
const toast = h('div', { className: 'toast', role: 'status' });
let toastTimer = 0;
function notify(msg: string) {
  toast.textContent = msg;
  toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('on'), 4000);
}
const inspector = new Inspector(() => changed(), notify, () => effect);
const button = (text: string, title: string, onclick: () => void) => h('button', { title, onclick }, text);

const preset = h('select', { ariaLabel: '載入範例' }, h('option', { value: '' }, '載入範例…'), ...Object.keys(PRESETS).map((k) => h('option', {}, k)));
preset.onchange = () => { if (preset.value) load(PRESETS[preset.value]()); preset.value = ''; };
const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
file.onchange = async () => {
  const f = file.files?.[0];
  file.value = '';
  if (!f) return;
  try {
    const text = await f.text(), next = parseEffect(text), kept = await readModels(text);
    load(next); notify(kept ? `已開啟 ${f.name}` : `已開啟 ${f.name}，但瀏覽器無法保存裡面的模型，重新整理後要再開啟一次`);
  }
  catch (e) { notify(`無法開啟：${e instanceof SyntaxError ? '檔案不是有效的 JSON' : (e as Error).message}`); }
};
setTextureErrorHandler(notify);
const pixelfxBtn = button('PixelFX', '載入 PixelFX 特效', () => { pixelfxPicker(pixelfxBtn, usePixelfx).catch((e) => notify(e.message)); });
const nameInput = h('input', { className: 'effect-name', ariaLabel: '特效名稱', title: '特效名稱，也是匯出檔案與 Unity prefab 的名稱', maxLength: 80 });
nameInput.onchange = () => { effect.name = nameInput.value.trim() || 'Effect'; nameInput.value = effect.name; changed(); };
const undoBtn = button('復原', '復原（Ctrl+Z）', () => undo()), redoBtn = button('重做', '重做（Ctrl+Y）', () => redo());

const unityBtn = button('匯出 Unity', '下載設定檔（含貼圖），在 Unity 用 Tools > Particle Web 匯入', () => toUnity());

document.querySelector('#app')!.append(
  h('nav', { className: 'toolbar' }, h('strong', {}, 'UnityParticleWeb'), nameInput, preset, import.meta.env.DEV && pixelfxBtn, // external/ is not part of a build
    button('開啟', '開啟 JSON 特效檔', () => file.click()), button('儲存', '下載 JSON 特效檔（Ctrl+S）', save),
    unityBtn, file, undoBtn, redoBtn),
  h('aside', { className: 'hierarchy', ariaLabel: 'Hierarchy' },
    h('header', {}, h('h2', {}, 'Hierarchy'),
      button('＋', '新增粒子系統', () => insert([defaultSystem()])),
      button('＋空', '新增空物件，用來把其他物件分組', () => insert([emptyNode()])),
      button('⧉', '複製選取的物件和它的子物件', () => {
        const copy = structuredClone(effect.systems.slice(selected, subtreeEnd(effect.systems, selected)));
        copy[0].name += ' (1)';
        insert(copy);
      }),
      button('−', '刪除選取的物件和它的子物件', () => {
        const n = subtreeEnd(effect.systems, selected) - selected;
        if (n === effect.systems.length) return notify('至少要保留一個物件');
        effect.systems.splice(selected, n);
        selected = Math.max(0, selected - 1);
        changed(); rebuild();
      })),
    list),
  stage, inspector.el, toast);

const viewport = new Viewport(stage);
// Only the graphics card can tell whether a translated shader is any good.
viewport.renderer.debug.onShaderError = (gl, program, _vertex, fragment) => {
  const log = [_vertex, fragment].map((s) => gl.getShaderInfoLog(s)?.trim()).filter(Boolean).join('\n') || gl.getProgramInfoLog(program) || '';
  console.error(log);
  if (refuse(gl.getShaderSource(fragment) ?? '', log.split('\n')[0].slice(0, 300))) { notify('有 shader 轉換後無法編譯，原因寫在材質欄位'); inspector.show(effect.systems[selected]); }
};

// ---- Playback panel ----------------------------------------------------------
const playBtn = button('暫停', '播放或暫停（空白鍵）', togglePlay);
const scrub = h('input', { type: 'range', min: '0', max: '5', step: '0.01', value: '0', ariaLabel: '時間軸' });
scrub.oninput = () => { setPlaying(false); seek(+scrub.value); };
const timeInput = numberInput(() => time, (v) => { setPlaying(false); seek(v); }, { min: 0, max: 600, label: 'Playback Time' });
const countLabel = h('span', { className: 'value' }, '0');
stage.append(
  h('section', { className: 'overlay', ariaLabel: 'Particle Effect' },
    h('header', { onpointerdown: (e: PointerEvent) => movePanel(e) }, 'Particle Effect'),
    h('div', { className: 'buttons' }, playBtn, button('重播', '從頭播放（R）', restart), button('停止', '停止並清空', () => { setPlaying(false); seek(0); })),
    scrub,
    h('label', { className: 'row' }, h('span', { className: 'label' }, 'Playback Speed'), numberInput(() => speed, (v) => { speed = v; }, { min: 0, max: 10, label: 'Playback Speed' })),
    h('label', { className: 'row' }, h('span', { className: 'label' }, 'Playback Time'), timeInput),
    h('div', { className: 'row' }, h('span', { className: 'label' }, 'Particles'), countLabel)),
  viewOptions());

function movePanel(e: PointerEvent) {
  const p = (e.currentTarget as HTMLElement).parentElement!, r = p.getBoundingClientRect(), s = stage.getBoundingClientRect();
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  drag(e, (m) => {
    p.style.left = `${Math.min(s.width - r.width, Math.max(0, m.clientX - s.left - dx))}px`;
    p.style.top = `${Math.min(s.height - r.height, Math.max(0, m.clientY - s.top - dy))}px`;
    p.style.right = p.style.bottom = 'auto';
  });
}

function viewOptions() {
  const bg = h('input', { type: 'color', value: '#26282b', ariaLabel: '背景顏色', title: '背景顏色' });
  bg.oninput = () => viewport.setBackground(bg.value);
  const grid = h('input', { type: 'checkbox', checked: true });
  grid.onchange = () => { viewport.grid.visible = grid.checked; };
  const ground = h('input', { type: 'checkbox' });
  ground.onchange = () => { viewport.ground.visible = ground.checked; };
  const light = structuredClone(DEFAULT_LIGHT), lit = button('燈光', '預覽用的方向光與環境光，只影響 Lit、Simple Lit 材質和地面；不會存進檔案', () => {
    const set = () => setLighting(light), field = (name: string, el: HTMLElement) => h('label', { className: 'row' }, h('span', { className: 'label' }, name), el);
    const pick = (k: 'color' | 'ambient', name: string) => { const el = h('input', { type: 'color', value: light[k], ariaLabel: name }); el.oninput = () => { light[k] = el.value; set(); }; return field(name, el); };
    popup(lit, h('div', { className: 'menu' }, ...(['x', 'y'] as const).map((k) => field(`Rotation ${k.toUpperCase()}`, numberInput(() => light.rotation[k], (v) => { light.rotation[k] = v; set(); }, { label: `Light Rotation ${k}` }))),
      field('Intensity', numberInput(() => light.intensity, (v) => { light.intensity = v; set(); }, { min: 0, max: 100, step: 0.01, label: 'Light Intensity' })), pick('color', 'Color'), pick('ambient', 'Ambient')));
  });
  const lens = button('相機', '預覽用的相機，數值和 Unity 的 Camera 相同；不會存進檔案', () => {
    const row = (name: string, ...els: HTMLElement[]) => h('div', { className: 'row' }, h('span', { className: 'label' }, name), h('div', { className: 'control' }, ...els));
    const kind = h('select', { ariaLabel: 'Projection' }, ...['Perspective', 'Orthographic'].map((k) => h('option', { value: k }, k)));
    kind.value = viewport.orthographic ? 'Orthographic' : 'Perspective';
    const size = row('Size', numberInput(() => viewport.size, (v) => { viewport.size = v; }, { min: 0.001, max: 1000, step: 0.1, label: 'Orthographic Size' }));
    const fov = row('Field of View', numberInput(() => viewport.fov, (v) => { viewport.fov = v; }, { min: 1, max: 179, step: 1, label: 'Field of View' }));
    const which = () => { size.style.display = viewport.orthographic ? '' : 'none'; fov.style.display = viewport.orthographic ? 'none' : ''; };
    kind.onchange = () => { viewport.orthographic = kind.value === 'Orthographic'; size.querySelector('input')!.value = fmt(viewport.size); which(); };
    which();
    const axes = (part: 'position' | 'rotation', name: string) => row(name, h('div', { className: 'split' }, ...(['x', 'y', 'z'] as const).map((k) => h('label', { className: 'vec' }, h('span', { className: 'axis' }, k.toUpperCase()), numberInput(() => viewport.cameraPose[part][k], (v) => { const pose = viewport.cameraPose; pose[part][k] = v; viewport.cameraPose = pose; }, { step: part === 'position' ? 0.1 : 1, label: `Camera ${name} ${k.toUpperCase()}` })))));
    popup(lens, h('div', { className: 'menu' }, row('Projection', kind), size, fov, axes('position', 'Position'), axes('rotation', 'Rotation')));
  });
  const gizmo = h('input', { type: 'checkbox', checked: true });
  gizmo.onchange = () => { showGizmo = gizmo.checked; showShape(); };
  const tone = h('select', { ariaLabel: 'Tonemapping', title: 'Tonemapping' }, h('option', { value: 'None' }, 'Tonemap: None'), h('option', { value: 'ACES' }, 'Tonemap: ACES'));
  tone.onchange = () => viewport.setToneMap(tone.value as ToneMap);
  const move = h('select', { ariaLabel: '移動發射器', title: '預覽時移動整個特效，用來看 Rate over Distance、Inherit Velocity 等設定；不會存進檔案' }, ...Object.keys(PATHS).map((k) => h('option', { value: k }, `移動：${k}`)));
  move.onchange = () => { path = PATHS[move.value]; for (const r of running) r.sim.path = path; seek(time); showShape(); };
  return h('div', { className: 'view-options' }, move, h('label', {}, grid, '格線'), h('label', {}, ground, '地面'), lit, lens, h('label', {}, gizmo, '發射形狀'), bg, tone, button('重設視角', '重設視角', () => viewport.resetCamera()));
}
let showGizmo = true;
const showShape = () => viewport.showShape(showGizmo ? effect.systems[selected] : null, running[selected]?.sim);

// ---- Effect lifecycle ----------------------------------------------------------
/** Adds nodes behind the selected one and its children, on the same level. */
function insert(nodes: ParticleSystemConfig[]) {
  if (effect.systems.length + nodes.length > 32) return notify('最多 32 個物件');
  const at = subtreeEnd(effect.systems, selected), shift = effect.systems[selected].depth - nodes[0].depth;
  for (const n of nodes) n.depth += shift;
  effect.systems.splice(at, 0, ...nodes);
  selected = at;
  changed(); rebuild();
}

function move(to: number, depth: number, from = selected) {
  selected = moveNode(effect.systems, from, to, depth);
  changed(); rebuild();
  list.querySelector<HTMLElement>('.node.on button')?.focus();
}
/** Alt with an arrow key: among its siblings, into the one above, or out of its parent. */
function moveByKey(key: string) {
  const n = effect.systems, i = selected, d = n[i].depth, end = subtreeEnd(n, i), parent = parentOf(n, i);
  let above = i - 1;
  while (above > parent && n[above].depth > d) above--;
  if (key === 'ArrowUp' && above > parent) move(above, d);
  else if (key === 'ArrowDown' && end < n.length && n[end].depth === d) move(subtreeEnd(n, end), d);
  else if (key === 'ArrowRight' && above > parent) move(i, d + 1);
  else if (key === 'ArrowLeft' && parent >= 0) move(subtreeEnd(n, parent), d - 1);
}

/** Tells every simulation where its node is, after transforms or the hierarchy may have changed. */
function locate() {
  placeAll(effect.systems).forEach((p, i) => { if (running[i]) running[i].sim.place = p; });
  if (running.length === effect.systems.length) ParticleSim.link(effect.systems, running.map((r) => r.sim));
}

const seedFor = (s: ParticleSystemConfig) => (s.main.useAutoRandomSeed ? newSeed() : s.main.randomSeed);

/** Recreates simulations and panels after systems were added, removed or replaced. */
function rebuild(seeds: number[] = []) {
  useEffect(effect);
  for (const r of running) if (!effect.systems.includes(r.cfg)) r.view.dispose();
  const places = placeAll(effect.systems);
  running = effect.systems.map((cfg, i) => {
    const old = running.find((r) => r.cfg === cfg);
    if (old) return old;
    const sim = new ParticleSim(cfg, cfg.main.useAutoRandomSeed ? seeds[i] ?? newSeed() : cfg.main.randomSeed, places[i]);
    sim.path = path;
    const view = new ParticleView(cfg, sim);
    viewport.scene.add(view.object);
    return { cfg, sim, view };
  });
  locate();
  selected = Math.min(selected, effect.systems.length - 1);
  nameInput.value = effect.name;
  keepTextures(new Set(effect.systems.flatMap((s) => materialMaps(s))));
  seek(time);
  readShapes();
  readCharacters();
  renderTree();
  inspector.show(effect.systems[selected]);
  refresh();
}

let dragged = -1;
function renderTree() {
  list.replaceChildren(...effect.systems.map((s, i) => {
    const active = h('input', { type: 'checkbox', checked: s.active, title: '顯示或隱藏', ariaLabel: `顯示 ${s.name}` });
    active.onchange = () => { s.active = active.checked; changed(); };
    const pick = h('button', { onclick: () => { selected = i; renderTree(); inspector.show(s); refresh(); } }, s.name);
    pick.onkeydown = (e) => { if (e.altKey && e.key.startsWith('Arrow')) { e.preventDefault(); if (i === selected) moveByKey(e.key); } };
    const node = h('div', { className: 'node' + (i === selected ? ' on' : '') + (s.particles ? '' : ' empty'), draggable: true, title: '拖曳可改變層級，或用 Alt＋方向鍵', style: `padding-left:${10 + s.depth * 14}px` }, active, pick);
    // Upper and lower edge: before or after this node. Middle: into it.
    const zone = (e: DragEvent) => { const r = node.getBoundingClientRect(), y = (e.clientY - r.top) / r.height; return y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'into'; };
    node.ondragstart = (e) => { dragged = i; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', s.name); };
    node.ondragend = () => { dragged = -1; };
    node.ondragover = (e) => {
      if (dragged < 0 || (i >= dragged && i < subtreeEnd(effect.systems, dragged))) return;
      e.preventDefault();
      node.dataset.drop = zone(e);
    };
    node.ondragleave = () => { delete node.dataset.drop; };
    node.ondrop = (e) => {
      e.preventDefault();
      const end = subtreeEnd(effect.systems, i), z = zone(e);
      if (z === 'before') move(i, s.depth, dragged);
      else if (z === 'into') move(end, s.depth + 1, dragged);
      else move(i + 1, end > i + 1 ? s.depth + 1 : s.depth, dragged);
    };
    return node;
  }));
}

/** Derived UI that depends on config values. */
function refresh() {
  showShape();
  const nodes = list.querySelectorAll('.node button');

  effect.systems.forEach((s, i) => { if (nodes[i] && nodes[i].textContent !== s.name) nodes[i].textContent = s.name; });
}

async function usePixelfx(entry: Entry, how: 'add' | 'apply') {
  const target = effect.systems[selected];
  try {
    const { fx, layout } = await loadEffect(entry.id), n = fx.frames.length, tiles = layout.frames.length;
    if (how === 'add') {
      if (effect.systems.length >= 32) return notify('最多 32 個物件');
      effect.systems.push(effectSystem(fx, layout));
      selected = effect.systems.length - 1;
      time = 0;
    } else {
      if (!effect.systems.includes(target)) return notify('原本選取的粒子系統已經不在了');
      if (!target.particles) return notify('選取的是空物件，請先選一個粒子系統');
      applyEffect(target, fx, layout);
    }
    changed();
    rebuild();
    setPlaying(true);
    notify(`${how === 'add' ? '已新增' : `已套用到 ${target.name}：`} ${entry.name}，${layout.cols}×${layout.rows} 格${tiles < n ? `（原有 ${n} 格，為了放進一張貼圖而減少）` : ''}`);
  } catch (e) { notify((e as Error).message); }
}

function load(next: EffectFile) {
  effect = next;
  selected = 0;
  time = 0;
  changed();
  rebuild();
  setPlaying(true);
}

function seek(t: number) {
  time = Math.min(600, Math.max(0, t));
  lead = 0;
  ParticleSim.seek(running.map((r) => r.sim), time);
}

function restart() {
  ParticleSim.seek(running.map((r) => r.sim), 0, running.map((r) => seedFor(r.cfg)));
  time = lead = 0;
  setPlaying(true);
}
function setPlaying(on: boolean) { playing = on; playBtn.textContent = on ? '暫停' : '播放'; }
function togglePlay() { if (!playing && running.every((r) => r.sim.finished)) restart(); else setPlaying(!playing); }

// ---- Undo / autosave --------------------------------------------------------------
let snapshot = '';
const past: string[] = [], future: string[] = [];
let commitTimer = 0;
/** The simulation reads the textures of shapes itself; once a new one is there, everything is played again up to now. */
function readShapes() {
  readPixels(effect.systems.flatMap(shapeMap)).then((fresh) => { if (fresh) seek(time); }, () => notify('無法讀取 Shape 的貼圖'));
}
/** Models come out of the browser's storage; once one is there, everything that uses it starts anew. */
let asked = '';
async function readCharacters() {
  const now = effect, { came, lost } = await fetchModels(now);
  if (now !== effect) return;
  if (came.length) rebuild();
  if (lost.length && lost.join() !== asked) notify('這個瀏覽器沒有特效使用的角色模型，請在 Model 欄位重新上傳');
  asked = lost.join();
}
function changed() {
  useEffect(effect);
  dirty = true;
  readShapes();
  // The Inspector may have added a system for a sub-emitter.
  if (effect.systems.length !== running.length && running.length) rebuild();
  locate();
  refresh();
  clearTimeout(commitTimer);
  commitTimer = window.setTimeout(settle, 350);
}
/** One drag is one undo step, however long it takes. */
let held = false;
addEventListener('pointerdown', () => { held = true; }, true);
for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => { held = false; }, true);
function settle() { if (held) commitTimer = window.setTimeout(settle, 350); else commit(); }
function commit() {
  clearTimeout(commitTimer);
  const now = JSON.stringify(effect);
  if (now === snapshot) return;
  if (snapshot) { past.push(snapshot); if (past.length > 100) past.shift(); }
  future.length = 0;
  store(now);
}
function store(json: string) {
  snapshot = json;
  undoBtn.disabled = !past.length;
  redoBtn.disabled = !future.length;
  try { localStorage.setItem(STORAGE, json); } catch { notify('瀏覽器暫存空間已滿，請用「儲存」下載檔案'); }
}
function travel(from: string[], to: string[]) {
  commit();
  const json = from.pop();
  if (!json) return;
  to.push(snapshot);
  effect = parseEffect(json);
  // As it is now: the same thing may have been written in another order, which would look like a change.
  store(JSON.stringify(effect));
  rebuild(running.map((r) => r.sim.seed));
}
const undo = () => travel(past, future), redo = () => travel(future, past);

function download(text: string, suffix: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  h('a', { href: url, download: `${effect.name.replace(/[^\w\u4e00-\u9fff-]+/g, '_') || 'effect'}.${suffix}` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function save() {
  commit();
  download(writeFile(effect), 'particle.json');
}
function toUnity() {
  if (!effect.systems.some((s) => !s.particles && s.source.kind === 'SkinnedMeshRenderer' && s.source.model.startsWith('model:'))) return void sendToUnity(false);
  const whole = h('input', { type: 'checkbox' }), close = popup(unityBtn, h('div', { className: 'menu export' },
    h('label', {}, whole, '包含角色模型'),
    h('p', {}, '不勾選時，匯入後會使用 prefab 裡原本放的角色，或專案裡同名的模型。'),
    button('匯出', '下載設定檔', () => { close(); sendToUnity(whole.checked); })));
}
async function sendToUnity(withModels: boolean) {
  commit();
  try { download(await exportUnity(effect, withModels), 'unity.json'); notify('已匯出設定檔，在 Unity 用 Tools > Particle Web 匯入'); }
  catch (e) { notify(`無法匯出：${(e as Error).message}`); }
}

addEventListener('keydown', (e) => {
  const typing = (e.target as HTMLElement).matches('input:not([type=checkbox]):not([type=range]), select, textarea');
  const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (k === 's') { e.preventDefault(); save(); }
    else if (!typing && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (!typing && k === 'z') { e.preventDefault(); undo(); }
  } else if (!typing && k === 'r') restart();
  else if (k === ' ' && !typing && !(e.target as HTMLElement).matches('button, input')) { e.preventDefault(); togglePlay(); }
});
addEventListener('pagehide', commit);

// ---- Main loop ----------------------------------------------------------------------
let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  // Long gaps (hidden tab) are dropped rather than caught up.
  const dt = Math.min(0.1, (now - last) / 1000) * speed;
  last = now;
  if (playing) {
    lead += dt;
    while (lead >= FIXED_STEP) {
      for (const r of running) r.sim.step();
      time += FIXED_STEP;
      lead -= FIXED_STEP;
    }
  } else if (dirty) seek(time);
  dirty = false;

  const cam = viewport.cameraPosition;
  let count = 0;
  updateViews(running, cam, viewport.cameraForward, viewport.cameraUp, lead, effect.sortingLayers, viewport.orthographic);
  for (const r of running) if (r.sim.place.active) count += r.sim.count;
  if (path || running[selected]?.sim.surface?.vertex) showShape();
  viewport.render();

  countLabel.textContent = String(count);
  if (document.activeElement !== timeInput) timeInput.value = fmt(+time.toFixed(2));
  if (document.activeElement !== scrub || playing) {
    const span = Math.max(1, ...effect.systems.filter((s) => s.particles).map((s) => s.main.duration + Math.min(60, maxOf(s.main.startLifetime))));
    scrub.max = String(span * Math.max(1, Math.ceil(time / span)));
    scrub.value = String(time);
  }
}

const saved = localStorage.getItem(STORAGE);
if (saved) try { effect = parseEffect(saved); } catch { notify('上次的自動存檔無法讀取，已改用範例'); }
store(JSON.stringify(effect));
rebuild();
if (saved) readCharacters().then(() => tidyModels(effect));
requestAnimationFrame(frame);
