import { h, fmt } from '../ui/dom';
import { BASE, get, loadIndex } from './library';
import { OriginalClip, type Core, type FxModule } from './original';
import { PixelFxPlayer } from './player';
import { SpriteView, type ColorSpace } from './spriteView';
import { END_ACTIONS, LOOP_MODES, parseFxAsset, parsePrefab, type FxAsset, type Hit, type PlayerSettings } from './unityAsset';

const effects = import.meta.glob<FxModule>('../../external/pixelfx/src/fx/*/*.js');
const cores = import.meta.glob<Core>('../../external/pixelfx/src/core/index.js');
const app = document.querySelector<HTMLElement>('#app')!;
app.className = 'pixelfx';

async function main() {
  const core = await Object.values(cores)[0]?.();
  if (!core) throw new Error('缺少 external/ 資料夾，取得方式見 docs/PIXELFX.md');
  const index = await loadIndex();

  const view = new SpriteView();
  const left = h('canvas'), diff = h('canvas');
  const ctx = left.getContext('2d')!, dctx = diff.getContext('2d')!;
  let fx: FxAsset | null = null, clip: OriginalClip, player: PixelFxPlayer, settings: PlayerSettings, defaults: PlayerSettings;
  let space: ColorSpace = 'Linear', background = '#0c0b10', gain = 8, dirty = true, loading = 0, problem = '', lastHit: { hit: Hit; at: number } | null = null;

  // ---- list
  const search = h('input', { type: 'text', placeholder: '搜尋特效' });
  search.setAttribute('aria-label', '搜尋特效');
  const category = h('select', {}, h('option', { value: '' }, `全部分類（${index.effects.length}）`), ...index.categories.map(c => h('option', { value: c.id }, c.name)));
  category.setAttribute('aria-label', '分類');
  const list = h('div', { className: 'fx-list' });
  const fillList = () => {
    const q = search.value.trim().toLowerCase();
    const hits = index.effects.filter(e => (!category.value || e.category === category.value) && `${e.id} ${e.name}`.toLowerCase().includes(q));
    list.replaceChildren(...hits.map(e => {
      const b = h('button', { onclick: () => { location.hash = e.id; } }, e.name, h('small', {}, e.category));
      b.setAttribute('aria-current', String(e.id === fx?.id));
      return b;
    }), hits.length ? '' : h('p', {}, '沒有符合的特效'));
  };
  search.oninput = category.onchange = fillList;

  // ---- stage
  const status = h('p', { className: 'fx-status' }), stats = h('p', { className: 'fx-stats' });
  status.setAttribute('role', 'status');
  const cost = h('small'), sheet = h('small'), diffNote = h('small');
  const pane = (title: string, note: HTMLElement, canvas: HTMLElement) => h('figure', {}, h('figcaption', {}, title, note), h('div', { className: 'fx-canvas' }, canvas));
  const panes = h('div', { className: 'fx-panes' }, pane('原版 pixelfx（JS 即時繪製）', cost, left), pane('Unity 版模擬（sprite sheet）', sheet, view.canvas), pane('差異', diffNote, diff));

  // ---- transport
  const playBtn = h('button', { onclick: () => toggle() }, '暫停');
  const step = (d: number) => {
    if (!fx) return;
    if (!player.playing) player.play();
    player.paused = true;
    const n = fx.frames.length;
    player.seek((((player.frame + d) % n + n) % n + 0.5) / fx.frameRate);
    dirty = true;
  };
  const seek = h('input', { type: 'range', min: '0', step: '1' });
  seek.setAttribute('aria-label', '影格');
  seek.oninput = () => { step(+seek.value - player.frame); };
  const marks = h('div', { className: 'fx-marks' });
  const replay = () => { if (fx) { lastHit = null; player.play(); dirty = true; } };
  const toggle = () => { if (!fx) return; if (player.playing) player.paused = !player.paused; else replay(); dirty = true; };
  const transport = h('div', { className: 'fx-transport' }, playBtn, h('button', { onclick: replay }, '重播'),
    h('button', { onclick: () => step(-1) }, '上一格'), h('button', { onclick: () => step(1) }, '下一格'), h('div', { className: 'fx-seek' }, seek, marks));

  // ---- inspector
  const syncs: (() => void)[] = [];
  const row = (label: string, control: HTMLElement) => {
    const input = control.matches('input,select') ? control : control.querySelector('input');
    input?.setAttribute('aria-label', label);
    return h('div', { className: 'row' }, h('span', { className: 'label', title: label }, label), h('div', { className: 'control' }, control));
  };
  const select = <T extends string>(label: string, options: readonly T[], read: () => T, write: (v: T) => void) => {
    const el = h('select', {}, ...options.map(o => h('option', { value: o }, o)));
    el.onchange = () => { write(el.value as T); dirty = true; };
    syncs.push(() => { el.value = read(); });
    return row(label, el);
  };
  const check = (label: string, key: 'hitStop' | 'flipX' | 'flipY') => {
    const el = h('input', { type: 'checkbox' });
    el.onchange = () => { settings[key] = el.checked; dirty = true; };
    syncs.push(() => { el.checked = settings[key]; });
    return row(label, el);
  };
  const slider = (label: string, min: number, max: number, by: number, read: () => number, write: (v: number) => void) => {
    const el = h('input', { type: 'range', min: String(min), max: String(max), step: String(by) }), out = h('output');
    const show = () => { el.value = String(read()); out.value = fmt(read()); };
    el.oninput = () => { write(+el.value); show(); dirty = true; };
    syncs.push(show);
    return row(label, h('div', { className: 'split' }, el, out));
  };
  const picker = (label: string, read: () => string, write: (v: string) => void) => {
    const el = h('input', { type: 'color' });
    el.oninput = () => { write(el.value); dirty = true; };
    syncs.push(() => { el.value = read(); });
    return row(label, el);
  };
  const rgb = (s: string) => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255) as [number, number, number];
  const info = h('div', { className: 'fx-info' });
  const inspector = h('aside', { className: 'inspector' }, h('div', { className: 'inspector-body' },
    h('h2', {}, '專案'),
    select('Color Space', ['Linear', 'Gamma'] as const, () => space, v => { space = v; }),
    picker('背景色', () => background, v => { background = v; }),
    slider('差異放大倍率', 1, 64, 1, () => gain, v => { gain = v; }),
    h('h2', {}, 'Sprite Renderer'),
    picker('Color', () => '#' + settings.color.slice(0, 3).map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join(''), v => { settings.color = [...rgb(v), settings.color[3]]; }),
    slider('Alpha', 0, 1, 0.01, () => settings.color[3], v => { settings.color[3] = v; }),
    check('Flip X', 'flipX'), check('Flip Y', 'flipY'),
    h('h2', {}, 'PixelFX Player'),
    select('Loop Mode', LOOP_MODES, () => settings.loopMode, v => { settings.loopMode = v; }),
    slider('Speed', 0, 3, 0.05, () => settings.speed, v => { settings.speed = v; }),
    slider('Repeat Delay', 0, 3, 0.05, () => settings.repeatDelay, v => { settings.repeatDelay = v; }),
    select('When Finished', END_ACTIONS, () => settings.whenFinished, v => { settings.whenFinished = v; }),
    check('Hit Stop', 'hitStop'),
    slider('Hue Shift', -180, 180, 1, () => settings.hueShift, v => { settings.hueShift = v; }),
    slider('Intensity', 0, 8, 0.05, () => settings.intensity, v => { settings.intensity = v; }),
    h('div', { className: 'row' }, h('button', { onclick: () => { Object.assign(settings, structuredClone(defaults)); syncs.forEach(s => s()); dirty = true; } }, '還原 prefab 設定')),
    info));
  inspector.inert = true;

  app.replaceChildren(
    h('header', { className: 'toolbar' }, h('strong', {}, 'PixelFX 比對'), h('a', { href: '/' }, '粒子編輯器')),
    h('nav', { className: 'fx-nav' }, search, category, list),
    h('main', { className: 'fx-stage' }, status, panes, stats, transport), inspector);
  fillList();

  // ---- loading
  async function load(id: string) {
    const entry = index.effects.find(e => e.id === id);
    if (!entry) throw new Error(`找不到特效 ${id}`);
    const token = ++loading, url = BASE + id;
    status.textContent = `載入 ${entry.name}…`;
    const pages = entry.pages.map(p => p.file), dir = `${BASE}${entry.category}/`;
    const [asset, prefab, metas, mod, images] = await Promise.all([
      get(`${url}.asset`).then(r => r.text()), get(`${url}.prefab`).then(r => r.text()),
      Promise.all(pages.map(async page => ({ page, text: await (await get(`${dir}${page}.meta`)).text() }))),
      effects[`../../external/pixelfx/src/fx/${id}.js`](),
      Promise.all(pages.map(async p => [p, await createImageBitmap(await (await get(dir + p)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })] as const)),
    ]);
    if (token !== loading) { images.forEach(([, b]) => b.close()); return; }
    const next = parseFxAsset(asset, metas);
    settings = parsePrefab(prefab);
    defaults = structuredClone(settings);
    clip = new OriginalClip(core, mod);
    view.setPages(new Map(images));
    fx = next;
    lastHit = null;
    player = new PixelFxPlayer(fx, settings, hit => { lastHit = { hit, at: performance.now() }; });
    [left.width, left.height] = [diff.width, diff.height] = fx.size;
    const n = fx.frames.length, s = n / fx.frameRate;
    seek.max = String(n - 1);
    marks.replaceChildren(...fx.hits.map(t => h('i', { style: `left:${(t.time / s) * 100}%`, title: `命中 ${fmt(t.time)} 秒` })));
    info.replaceChildren(h('h2', {}, fx.displayName), h('p', {}, fx.description),
      h('p', {}, `${fx.size.join('×')} 像素，${n} 格，${fx.frameRate} fps，${fmt(s)} 秒，${fx.loop ? '循環' : '單次'}，${fx.pixelsPerUnit} 像素／單位`),
      h('p', {}, fx.hits.length ? `命中時間：${fx.hits.map(t => `${fmt(t.time)} 秒${t.freeze ? `（停格 ${fmt(t.freeze)}）` : ''}`).join('、')}` : '沒有命中時間點'));
    sheet.textContent = `${pages.length} 張貼圖，GPU ${(images.reduce((a, [, b]) => a + b.width * b.height * 4, 0) / 1048576).toFixed(1)} MB`;
    syncs.forEach(f => f());
    inspector.inert = false;
    fillList();
    list.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
    if (settings.playOnEnable) player.play();
    dirty = true;
  }

  // ---- drawing
  const wide = (rgba: Uint8ClampedArray, c: CanvasRenderingContext2D) => c.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, fx!.size[0]), 0, 0);
  function draw() {
    if (!fx) return;
    const [w, hgt] = fx.size, shown = player.visible ? player.frame : -1, bg = rgb(background), byte = bg.map(v => Math.round(v * 255));
    const a = core.composite(shown >= 0 ? clip.frame(shown) : core.createFrame(w, hgt), new Uint8ClampedArray(w * hgt * 4), (255 << 24 | byte[2] << 16 | byte[1] << 8 | byte[0]) >>> 0);
    view.draw(fx, shown >= 0 ? fx.frames[shown] : null, settings, space, bg);
    const b = view.read(), d = new Uint8ClampedArray(a.length);
    let max = 0, count = 0;
    for (let i = 0; i < a.length; i += 4) {
      let e = 0;
      for (let k = 0; k < 3; k++) { const v = Math.abs(a[i + k] - b[i + k]); d[i + k] = v * gain; if (v > e) e = v; }
      d[i + 3] = 255;
      if (e > 1) count++;
      if (e > max) max = e;
    }
    wide(a, ctx);
    wide(d, dctx);
    cost.textContent = `平均 ${(clip.spent / Math.max(1, clip.rendered)).toFixed(1)} ms／格，最慢 ${clip.worst.toFixed(1)} ms`;
    diffNote.textContent = `放大 ${gain} 倍`;
    stats.textContent = `${shown < 0 ? '沒有畫面' : `第 ${shown + 1}／${fx.frames.length} 格`}　最大差 ${max}/255　差距超過 1 的像素 ${((count / (w * hgt)) * 100).toFixed(2)}%`;
    if (shown >= 0) seek.value = String(shown);
    playBtn.textContent = player.playing && !player.paused ? '暫停' : '播放';
  }
  function describe(now: number) {
    if (!player.playing) return player.visible ? '播放完畢，停在最後一格' : `播放完畢，物件已 ${player.settings.whenFinished}，按「重播」重新產生`;
    if (player.frozen) return '命中停格中';
    if (lastHit && now - lastHit.at < 600) return `命中：停格 ${fmt(lastHit.hit.freeze)} 秒、震動 ${fmt(lastHit.hit.shake)} 秒、擊退 ${fmt(lastHit.hit.push)}`;
    return player.paused ? '已暫停' : player.frame < 0 ? '等待重播' : '播放中';
  }

  let last = performance.now();
  const tick = (now: number) => {
    requestAnimationFrame(tick);
    const dt = Math.min(1 / 3, (now - last) / 1000), was = fx && player.frame, seen = fx && player.visible; // Unity's Maximum Allowed Timestep
    last = now;
    if (!fx) return;
    player.update(dt);
    if (dirty || was !== player.frame || seen !== player.visible) { dirty = false; draw(); }
    const text = problem || describe(now);
    if (status.textContent !== text) status.textContent = text;
  };
  requestAnimationFrame(tick);

  addEventListener('keydown', e => {
    if ((e.target as HTMLElement).closest('input,select,button,a') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); toggle(); } else if (e.key === 'r') replay();
    else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
  });
  const open = () => { problem = ''; return load(location.hash.slice(1) || 'explosions/big-explosion').catch(e => { status.textContent = problem = `載入失敗：${e.message}`; }); };
  addEventListener('hashchange', open);
  await open();
}

main().catch(e => app.replaceChildren(h('p', { className: 'fx-error' }, e.message)));
