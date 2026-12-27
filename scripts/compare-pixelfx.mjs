// Compares every frame of the Unity port's sprite sheets with the original pixelfx, pixel by pixel.
//   npm run compare:pixelfx            all effects
//   npm run compare:pixelfx -- fire    one category or effect
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../external/', import.meta.url), FX = new URL('pixelfx/src/fx/', ROOT), UNITY = new URL('pixelfx-unity/Effects/', ROOT);

if (isMainThread) {
  if (!existsSync(FX) || !existsSync(UNITY)) { console.error('缺少 external/，取得方式見 docs/PIXELFX.md'); process.exit(1); }
  const only = process.argv.slice(2), ids = [];
  for (const c of readdirSync(FX)) if (statSync(new URL(c, FX)).isDirectory())
    for (const f of readdirSync(new URL(c + '/', FX))) if (f.endsWith('.js') && !f.startsWith('_')) ids.push(`${c}/${f.slice(0, -3)}`);
  const todo = ids.filter(id => !only.length || only.some(o => id === o || id.startsWith(o + '/')));
  if (!todo.length) { console.error('沒有符合的特效'); process.exit(1); }
  const results = [], total = todo.length;
  const n = Math.min(total, Math.max(1, Math.min(6, availableParallelism() >> 1)));
  await Promise.all(Array.from({ length: n }, () => new Promise((done, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: 1, execArgv: ['--experimental-strip-types', '--no-warnings'] });
    const next = () => (todo.length ? w.postMessage(todo.shift()) : (w.terminate(), done()));
    w.on('message', r => { results.push(r); next(); }).on('error', fail);
    next();
  })));
  const bad = results.filter(r => r.error || r.different), ok = results.filter(r => !r.error);
  const sum = k => ok.reduce((s, r) => s + r[k], 0);
  console.log(`特效 ${results.length}/${total}，影格 ${sum('frames')}，像素 ${sum('pixels')}`);
  console.log(`完全相同 ${results.length - bad.length}，有差異 ${bad.length}`);
  for (const r of bad) console.log(`  ${r.id}: ${r.error ?? `${r.different} 像素不同，最大差 ${r.max}/255，影格 ${r.badFrames}/${r.frames}`}`);
  const gridBad = ok.filter(r => r.gridBad), fewer = ok.filter(r => r.tiles < r.frames);
  console.log(`格狀貼圖（粒子編輯器用）：差距超過 1 的特效 ${gridBad.length} 個${gridBad.map(r => ` ${r.id} ${r.gridBad} 像素`)}，減格 ${fewer.length} 個，最大邊長 ${Math.max(...ok.map(r => r.sheet))}`);
  for (const r of fewer) console.log(`  ${r.id}: ${r.frames} → ${r.tiles} 格`);
  console.log('原版最慢的特效（平均／最慢一格，毫秒）：');
  for (const r of ok.sort((a, b) => b.mean - a.mean).slice(0, 5)) console.log(`  ${r.id}: ${r.mean.toFixed(1)}／${r.worst.toFixed(1)}`);
  process.exitCode = bad.length ? 1 : 0;
} else {
  const { parseFxAsset, spritePlacement } = await import('../src/pixelfx/unityAsset.ts');
  const { OriginalClip, premultiplied } = await import('../src/pixelfx/original.ts');
  const { decodePNG, layoutSheet, packSheet } = await import('../src/pixelfx/sheet.ts');
  const core = await import(new URL('pixelfx/src/core/index.js', ROOT).href);
  parentPort.on('message', async id => {
    try {
      const [cat, name] = id.split('/'), dir = new URL(cat + '/', UNITY), text = f => readFileSync(new URL(f, dir), 'utf8');
      const pages = readdirSync(dir).filter(f => f === name + '.png' || (f.startsWith(name + '.') && /^\.\d+\.png$/.test(f.slice(name.length))));
      const fx = parseFxAsset(text(name + '.asset'), pages.map(page => ({ page, text: text(page + '.meta') })));
      const png = new Map(await Promise.all(pages.map(async p => [p, await decodePNG(new Uint8Array(readFileSync(new URL(p, dir))).buffer)])));
      const mod = await import(new URL(id + '.js', FX).href), m = mod.meta, clip = new OriginalClip(core, mod);
      const n = Math.max(1, Math.round(m.duration * clip.fps) + (m.loop ? 0 : 1));
      const want = [m.size, m.origin, n, clip.fps, !!m.loop].join(), got = [fx.size, fx.origin, fx.frames.length, fx.frameRate, fx.loop].join();
      if (want !== got) throw Error(`設定不同：原版 ${want}，Unity ${got}`);
      const [W, H] = fx.size;
      let different = 0, max = 0, badFrames = 0;
      fx.frames.forEach((s, i) => {
        const canvas = new Uint8Array(W * H * 4), p = png.get(s.page), at = spritePlacement(fx, s), X = Math.round(at.x), Y = Math.round(at.y);
        if (Math.abs(at.x - X) > 0.01 || Math.abs(at.y - Y) > 0.01) throw Error(`第 ${i} 格沒有對齊像素`);
        // Unity rects count y from the bottom of the page
        for (let y = 0; y < s.h; y++) canvas.set(p.data.subarray(((p.h - s.y - s.h + y) * p.w + s.x) * 4, ((p.h - s.y - s.h + y) * p.w + s.x + s.w) * 4), ((Y + y) * W + X) * 4);
        const ref = premultiplied(clip.frame(i));
        let d = 0;
        for (let k = 0; k < ref.length; k += 4) {
          const e = Math.max(Math.abs(ref[k] - canvas[k]), Math.abs(ref[k + 1] - canvas[k + 1]), Math.abs(ref[k + 2] - canvas[k + 2]), Math.abs(ref[k + 3] - canvas[k + 3]));
          if (e) { d++; if (e > max) max = e; }
        }
        if (d) { badFrames++; different += d; }
      });
      // The grid the particle editor uses: every tile against the original frame, so a slip in the repacking shows
      const grid = layoutSheet(fx), packed = packSheet(fx, grid, png);
      let gridBad = 0;
      grid.frames.forEach((f, i) => {
        const ref = premultiplied(clip.frame(f)), X = (i % grid.cols) * grid.cell, Y = Math.floor(i / grid.cols) * grid.cell;
        for (let y = 0; y < grid.cell; y++) for (let x = 0; x < grid.cell; x++) {
          const cx = x + grid.left, cy = y + grid.top, on = cx >= 0 && cy >= 0 && cx < W && cy < H, o = ((Y + y) * packed.w + X + x) * 4;
          for (let k = 0; k < 4; k++) if (Math.abs(packed.data[o + k] - (on ? ref[(cy * W + cx) * 4 + k] : 0)) > 1) { gridBad++; break; }
        }
      });
      parentPort.postMessage({ id, gridBad, tiles: grid.frames.length, sheet: Math.max(packed.w, packed.h), frames: n, pixels: n * W * H, different, max, badFrames, mean: clip.spent / n, worst: clip.worst });
    } catch (e) { parentPort.postMessage({ id, error: e.message }); }
  });
}
