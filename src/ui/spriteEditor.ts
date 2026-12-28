// The Inspector's part for Texture Sheet Animation by sprites: the sheet, cutting it up, and the list.
import { defaultSprite } from '../core/defaults';
import { images, type Pixels } from '../core/images';
import { encodePNG, toBase64 } from '../core/png';
import { MOST_SPRITES, packPictures, sliceGrid, sliceIslands } from '../core/spriteSheet';
import type { ParticleSystemConfig, SheetSprite } from '../core/types';
import { readPixels } from '../render/textures';
import { h } from './dom';
import { num, numberInput, row, type Ctx } from './fields';

type Sheet = ParticleSystemConfig['textureSheetAnimation'];
interface Host { ctx: Ctx; notify: (msg: string) => void; done: () => void; sheet: HTMLElement; maxBytes: number }
const grid = { columns: 4, rows: 4 };
const asURL = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('圖片讀取失敗')); r.readAsDataURL(f); });
const pixelsOf = async (ref: string): Promise<Pixels> => { await readPixels([ref]); const p = images.get(ref); if (!p) throw new Error('圖片讀取失敗'); return p; };

function overview(t: Sheet): { view: HTMLElement[]; draw: () => void } {
  const c = h('canvas', { className: 'sheet-view', ariaLabel: 'Sprite 在圖上的位置' });
  const ref = t.spriteSheet, over = h('p', { className: 'hint inset bad', hidden: true });
  const draw = () => void pixelsOf(ref).then(async p => {
    const out = t.sprites.flatMap((q, i) => (q.x + q.width > p.width || q.y + q.height > p.height ? [i + 1] : []));
    over.hidden = !out.length; over.textContent = `第 ${out.join('、')} 個 Sprite 超出圖片（${p.width}×${p.height}），匯出到 Unity 時會裁掉，整個在外面的會略過`;
    const s = Math.min(1, 512 / Math.max(p.width, p.height));
    c.width = Math.max(1, Math.round(p.width * s)); c.height = Math.max(1, Math.round(p.height * s));
    const g = c.getContext('2d')!, picture = await createImageBitmap(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height));
    g.drawImage(picture, 0, 0, c.width, c.height);
    g.font = '12px sans-serif'; g.textBaseline = 'top'; g.lineWidth = 1.5;
    t.sprites.forEach((q, i) => {
      const x = q.x * s, y = c.height - (q.y + q.height) * s;
      g.strokeStyle = '#4da3ff'; g.strokeRect(x, y, q.width * s, q.height * s);
      g.fillStyle = '#4da3ff'; g.beginPath(); g.arc(x + q.pivot.x * q.width * s, y + (1 - q.pivot.y) * q.height * s, 3, 0, 7); g.fill();
      g.strokeStyle = '#000'; g.strokeText(String(i + 1), x + 3, y + 3); g.fillStyle = '#fff'; g.fillText(String(i + 1), x + 3, y + 3);
    });
  }).catch(() => { c.remove(); });
  draw();
  return { view: [c, over], draw };
}

export function spriteRows({ ctx, notify, done, sheet, maxBytes }: Host, t: Sheet): (HTMLElement | null)[] {
  const guard = (work: () => Promise<void>) => () => { work().catch((e: Error) => notify(e.message)); };
  const cut = (how: (p: Pixels) => SheetSprite[]) => guard(async () => {
    const p = await pixelsOf(t.spriteSheet), list = how(p);
    if (!list.length) return notify('圖上找不到不透明的部分');
    t.sprites = list; done();
    if (list.length === MOST_SPRITES) notify(`最多 ${MOST_SPRITES} 個 Sprite，其餘沒有加入`);
  });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, hidden: true });
  file.onchange = guard(async () => {
    const files = [...file.files ?? []].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    file.value = '';
    if (!files.length) return;
    if (files.length > MOST_SPRITES) throw new Error(`最多 ${MOST_SPRITES} 張圖片`);
    if (files.some(f => !/^image\/(png|jpeg|webp)$/.test(f.type))) throw new Error('只支援 PNG、JPEG、WebP 圖片');
    if (files.reduce((n, f) => n + f.size, 0) > maxBytes) throw new Error('圖片合計超過 4 MB，請先縮小');
    const refs = await Promise.all(files.map(asURL)), { picture: p, sprites } = packPictures(await Promise.all(refs.map(pixelsOf)));
    if (Math.max(p.width, p.height) > 8192) throw new Error('合併後的圖超過 8192 像素，請先縮小');
    t.spriteSheet = `data:image/png;base64,${toBase64(await encodePNG(p.width, p.height, p.data))}`;
    t.sprites = sprites.map((s, i) => ({ ...s, name: files[i].name.replace(/\.\w+$/, '').slice(0, 80) }));
    done();
  });
  const size = (k: 'columns' | 'rows', label: string) => numberInput(() => grid[k], v => { grid[k] = v; }, { min: 1, max: 64, int: true, label });
  const field = (s: SheetSprite, k: 'x' | 'y' | 'width' | 'height', label: string) => h('label', { className: 'vec' }, h('span', { className: 'axis' }, label), numberInput(() => s[k], v => { s[k] = v; ctx.change(); }, { min: k === 'x' || k === 'y' ? 0 : 1, max: 16384, int: true, label: `${s.name} ${label}` }));
  const has = !!t.spriteSheet, seen = has ? overview(t) : null;
  return [
    sheet,
    row('', h('div', { className: 'control' }, h('button', { onclick: () => file.click() }, '用多張圖片組成…'), file), '每張圖片是一個 Sprite，依檔名排列，合成一張圖。Unity 也規定同一個系統的 Sprite 要在同一張圖上'),
    has ? row('切成格子', h('div', { className: 'split' }, size('columns', '欄'), size('rows', '列'), h('button', { onclick: cut(p => sliceGrid(p, grid.columns, grid.rows)) }, '切割')), '欄 × 列；全透明的格子會略過') : null,
    has ? row('依透明切割', h('button', { onclick: cut(sliceIslands) }, '自動切割'), '把每一塊相連的不透明部分切成一個 Sprite') : null,
    ...(seen?.view ?? []),
    h('div', { className: 'bursts', onchange: seen?.draw, onpointerup: seen?.draw }, h('div', { className: 'sub-head' }, h('span', { title: '依這個順序播放。粒子的大小以第一個 Sprite 的寬度為準' }, `Sprites（${t.sprites.length}）`),
      h('button', { title: '新增 Sprite', ariaLabel: '新增 Sprite', disabled: !has || t.sprites.length >= MOST_SPRITES, onclick: () => { const last = t.sprites.at(-1); t.sprites.push(last ? { ...structuredClone(last), name: `Sprite ${t.sprites.length + 1}` } : defaultSprite()); done(); } }, '＋')),
      ...t.sprites.map((s, i) => {
        const name = h('input', { type: 'text', value: s.name, maxLength: 80, ariaLabel: `Sprite ${i + 1} 的名稱` });
        name.onchange = () => { s.name = name.value.trim() || `Sprite ${i + 1}`; ctx.change(); };
        const move = (to: number) => () => { t.sprites.splice(to, 0, ...t.sprites.splice(i, 1)); done(); };
        return h('details', { className: 'burst' }, h('summary', { className: 'sub-head' }, h('span', {}, `${i + 1}. ${s.name}`), h('span', {},
          h('button', { title: '往前移', ariaLabel: `Sprite ${i + 1} 往前移`, disabled: !i, onclick: move(i - 1) }, '↑'), h('button', { title: '往後移', ariaLabel: `Sprite ${i + 1} 往後移`, disabled: i === t.sprites.length - 1, onclick: move(i + 1) }, '↓'),
          h('button', { title: '移除', ariaLabel: `移除 Sprite ${i + 1}`, onclick: () => { t.sprites.splice(i, 1); done(); } }, '−'))),
        row('Name', name), row('Position', h('div', { className: 'split' }, field(s, 'x', 'X'), field(s, 'y', 'Y')), '像素，從圖的左下角算起'), row('Size', h('div', { className: 'split' }, field(s, 'width', 'W'), field(s, 'height', 'H')), '像素'),
        num(ctx, 'Pivot X', s.pivot, 'x', { step: 0.01 }, '0 是左邊，1 是右邊'), num(ctx, 'Pivot Y', s.pivot, 'y', { step: 0.01 }, '0 是下面，1 是上面'));
      })),
    t.sprites.length ? null : h('p', { className: 'hint inset' }, '還沒有 Sprite：Unity 會用貼圖一個角落的顏色畫出整顆粒子'),
  ];
}
