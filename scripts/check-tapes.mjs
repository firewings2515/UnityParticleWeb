// Compares the particles of the web version with those that Unity had, step by step, by numbers (docs/BENCH.md).
//   npm run bench:tapes                 all of src/bench/tapeCases.ts, recorded with BENCH_TAPE=3 npm run bench:unity -- --record .
//   npm run bench:tapes -- odds-life    only cases that match
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';

const only = new RegExp(process.argv[2] ?? '.'), from = new URL('../unity-bench/Bench/record/', import.meta.url);
const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
let bad = 0, all = 0;
try {
  const { tapeCases } = await vite.ssrLoadModule('/src/bench/tapeCases.ts'), { parseCapture } = await vite.ssrLoadModule('/src/compare/playback.ts');
  const { checkSteps, checkOdds } = await vite.ssrLoadModule('/src/compare/tapes.ts'), { matchLayers } = await vite.ssrLoadModule('/src/compare/tools.ts');
  for (const c of tapeCases().filter(c => only.test(c.id))) {
    const file = new URL(c.id + '-play.bin', from);
    if (!existsSync(file)) { console.log(`？ ${c.id} 沒有錄製檔`); bad++; continue; }
    const b = readFileSync(file), { tape, notes } = parseCapture(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), match = matchLayers(c.systems, notes.layers);
    if (c.copies) {
      const r = checkOdds(c.systems, tape, match), off = r.web / r.unity - 1, ok = Math.abs(off) <= 0.05 && Math.abs(r.web - r.unity) <= r.chance && !r.counts.length && !r.columns.length;
      all++; if (!ok) bad++;
      console.log(`${ok ? '✓' : '✗'} ${c.id} ${c.title}：平均 Web ${r.web.toFixed(3)}、Unity ${r.unity.toFixed(3)}（${(off * 100).toFixed(1)}%，誤差範圍 ±${(r.chance / r.unity * 100).toFixed(1)}%）${r.counts.length ? ' 粒子數分布 ' + r.counts.join('、') : ''}${r.columns.length ? ' 分布 ' + r.columns.join('、') : ''}`);
    } else {
      const list = checkSteps(c.systems, tape, match, c.systems.map(() => 1)), wrong = list.filter((r, i) => match[i] < 0 || r.count >= 0 || r.place >= 0);
      all += list.length; bad += wrong.length;
      console.log(`${wrong.length ? '✗' : '✓'} ${c.id} ${c.title}：${list.length - wrong.length} / ${list.length} 層，${tape.steps} 步全部相同`);
      for (const r of wrong.slice(0, 12)) console.log(`    ${r.name}：${r.count >= 0 ? `粒子數在第 ${r.count} 步不同（Web ${r.at[0]}、Unity ${r.at[1]}），共 ${r.wrong} 步` : `第 ${r.place} 步的 ${r.column} 差 ${r.off.toPrecision(3)}`}`);
    }
  }
} finally { await vite.close(); }
console.log(`${all - bad} / ${all} 通過`);
process.exit(bad ? 1 : 0);
