// Compares the particles of the web version with those that Unity had, step by step, by numbers (docs/BENCH.md).
//   npm run bench:tapes                 all of src/bench/tapeCases.ts, recorded with BENCH_TAPE=3 npm run bench:unity -- --record .
//   npm run bench:tapes -- odds-life    only cases that match
// Both as recorded in Play mode and outside of it. There Unity itself prewarms differently, so those systems are shown but not judged.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';

const only = new RegExp(process.argv[2] ?? '.'), from = new URL('../unity-bench/Bench/record/', import.meta.url);
const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
let bad = 0, all = 0, aside = 0;
try {
  const { tapeCases } = await vite.ssrLoadModule('/src/bench/tapeCases.ts'), { parseCapture } = await vite.ssrLoadModule('/src/compare/playback.ts');
  const { checkSteps, checkOdds } = await vite.ssrLoadModule('/src/compare/tapes.ts'), { matchLayers } = await vite.ssrLoadModule('/src/compare/tools.ts');
  for (const c of tapeCases().filter(c => only.test(c.id))) for (const mode of ['play', 'edit']) {
    const file = new URL(`${c.id}-${mode}.bin`, from);
    if (!existsSync(file)) { console.log(`？ ${c.id} 沒有 ${mode} 的錄製檔`); bad++; continue; }
    const b = readFileSync(file), { tape, notes } = parseCapture(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), match = matchLayers(c.systems, notes.layers);
    if (c.copies) {
      const r = checkOdds(c.systems, tape, match), off = r.web / r.unity - 1, ok = Math.abs(off) <= 0.05 && Math.abs(r.web - r.unity) <= r.chance && !r.counts.length && !r.columns.length;
      const known = mode === 'edit' && c.systems[0].main.prewarm;
      if (known) aside++; else { all++; if (!ok) bad++; }
      console.log(`${known ? '－' : ok ? '✓' : '✗'} ${c.id} ${mode} ${c.title}：平均 Web ${r.web.toFixed(3)}、Unity ${r.unity.toFixed(3)}（${(off * 100).toFixed(1)}%，誤差範圍 ±${(r.chance / r.unity * 100).toFixed(1)}%）${r.counts.length ? ' 粒子數分布 ' + r.counts.join('、') : ''}${r.columns.length ? ' 分布 ' + r.columns.join('、') : ''}`);
    } else {
      const every = checkSteps(c.systems, tape, match, c.systems.map(() => 1)), judged = every.map((_, i) => mode === 'play' || !c.systems[i].main.prewarm), list = every.filter((_, i) => judged[i]), at = match.filter((_, i) => judged[i]);
      aside += every.length - list.length;
      if (!list.length) { console.log(`－ ${c.id} ${mode} ${c.title}：不在 Play 模式的 Prewarm，不判定`); continue; }
      const wrong = list.filter((r, i) => at[i] < 0 || r.count >= 0 || r.place >= 0);
      all += list.length; bad += wrong.length;
      console.log(`${wrong.length ? '✗' : '✓'} ${c.id} ${mode} ${c.title}：${list.length - wrong.length} / ${list.length} 層，${tape.steps} 步全部相同`);
      for (const r of wrong.slice(0, 12)) console.log(`    ${r.name}：${r.count >= 0 ? `粒子數在第 ${r.count} 步不同（Web ${r.at[0]}、Unity ${r.at[1]}），共 ${r.wrong} 步` : `第 ${r.place} 步的 ${r.column} 差 ${r.off.toPrecision(3)}`}`);
    }
  }
} finally { await vite.close(); }
console.log(`${all - bad} / ${all} 通過${aside ? `，另有 ${aside} 個是不在 Play 模式錄的 Prewarm，不判定` : ''}`);
process.exit(bad ? 1 : 0);
