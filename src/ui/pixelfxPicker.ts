import { loadIndex, type Entry } from '../pixelfx/library';
import { h, popup } from './dom';

/** Lists the PixelFX effects next to `anchor`. */
export async function pixelfxPicker(anchor: HTMLElement, pick: (e: Entry, how: 'add' | 'apply') => void) {
  const index = await loadIndex();
  const search = h('input', { type: 'text', placeholder: '搜尋特效', ariaLabel: '搜尋特效' });
  const category = h('select', { ariaLabel: '分類' }, h('option', { value: '' }, `全部分類（${index.effects.length}）`),
    ...index.categories.map(c => h('option', { value: c.id }, c.name)));
  const list = h('div', { className: 'picker-list' });
  const fill = () => {
    const q = search.value.trim().toLowerCase();
    const hits = index.effects.filter(e => (!category.value || e.category === category.value) && `${e.id} ${e.name}`.toLowerCase().includes(q));
    list.replaceChildren(...hits.map(e => h('div', { className: 'picker-row' }, h('span', {}, e.name, h('small', {}, ` ${e.category}`)),
      h('button', { title: '新增一個粒子系統，照原樣播放', ariaLabel: `新增 ${e.name}`, onclick: () => { close(); pick(e, 'add'); } }, '新增'),
      h('button', { title: '換成選取系統的粒子貼圖，發射設定不變', ariaLabel: `套用 ${e.name}`, onclick: () => { close(); pick(e, 'apply'); } }, '套用'))),
    hits.length ? '' : h('p', { className: 'hint' }, '沒有符合的特效'));
  };
  search.oninput = category.onchange = fill;
  fill();
  const close = popup(anchor, h('div', { className: 'picker' }, search, category, list,
    h('p', { className: 'hint' }, '新增：照原樣播放。套用：當成選取系統的粒子貼圖。', h('a', { href: '/pixelfx.html' }, '開啟比對頁'))));
  search.focus();
}
