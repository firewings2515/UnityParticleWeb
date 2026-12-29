// Draws one round of the experiment: /tune.html?round=3 . `&unity` puts Unity's pictures below.
import { SIZE } from './cases';
import { portalCase, ROUNDS } from './portal';
import { renderCase } from './render';

const q = new URLSearchParams(location.search), round = Number(q.get('round') ?? ROUNDS.length), c = portalCase(round), wide = Number(q.get('wide') ?? 300);
const t = performance.now(), shots = await renderCase(c), drawn = performance.now();
const grid = document.createElement('div');
grid.style.cssText = `display:grid;grid-template-columns:repeat(${q.has('unity') ? c.steps.length : 3},${wide}px);gap:3px;background:#444;width:max-content`;
for (const s of shots) {
  const v = document.createElement('canvas');
  v.width = v.height = SIZE; v.style.width = '100%';
  v.getContext('2d')!.putImageData(new ImageData(s.pixels, SIZE), 0, 0);
  grid.append(v);
}
if (q.has('unity')) for (const s of c.steps) { const i = new Image(); i.src = `/unity-bench/Bench/tune/${c.id}-${s}.png`; i.style.width = '100%'; grid.append(i); }
document.body.append(grid);
/** Milliseconds: from opening the page to the pictures, and the drawing alone. */
Object.assign(window, { tune: { page: performance.now(), draw: drawn - t, counts: shots.map(s => s.systems.map(x => x.count).join('+')), again: async () => { const a = performance.now(); await renderCase(c); return performance.now() - a; } } });
document.body.dataset.done = '1';
