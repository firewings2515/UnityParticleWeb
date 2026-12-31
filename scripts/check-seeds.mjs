import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';

// The random systems of the odds-* recordings, simulated with the very seeds that Unity had: every particle has to be the same in all 181 steps.
//   node scripts/check-seeds.mjs [regular expression for the cases]
const only = new RegExp(process.argv[2] ?? '.'), from = new URL('../unity-bench/Bench/record/', import.meta.url);
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
let all = 0, good = 0;
try {
  const load = path => vite.ssrLoadModule(path);
  const { tapeCases } = await load('/src/bench/tapeCases.ts'), { parseCapture } = await load('/src/compare/playback.ts'), { checkSteps } = await load('/src/compare/tapes.ts');
  const { processorOf } = await load('/src/compare/births.ts'), { setProcessor } = await load('/src/core/reciprocal.ts');
  for (const c of tapeCases().filter(c => c.copies && only.test(c.id))) {
    const file = new URL(`${c.id}-play.bin`, from);
    if (!existsSync(file)) { console.log(`？ ${c.id} 沒有錄製檔`); continue; }
    const b = readFileSync(file), { tape, notes } = parseCapture(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const one = c.systems[0], layers = notes.layers.map((l, i) => i).filter(i => notes.layers[i].name !== 'Bench'), systems = layers.map(() => one);
    setProcessor(processorOf(tape, systems, layers, notes.cpu) ?? 'amd');
    const list = checkSteps(systems, tape, layers, layers.map(i => notes.layers[i].seed)), bad = list.filter(r => r.count >= 0 || r.place >= 0), r = bad[0];
    all += list.length; good += list.length - bad.length;
    console.log(`${bad.length ? '✗' : '✓'} ${c.id} ${c.title}：${list.length - bad.length} / ${list.length} 個系統逐顆相同${!r ? '' : r.count >= 0 ? `；例如第 ${r.count} 步 Web ${r.at[0]} 顆、Unity ${r.at[1]} 顆` : `；例如第 ${r.place} 步的 ${r.column} 差 ${r.off.toPrecision(3)}`}`);
  }
  console.log(`${good} / ${all}`);
} finally { await vite.close(); }
