// Tries what the compare page says about the numbers of particles on recordings whose answer is known (docs/BENCH.md):
// without random numbers all are the same, with them all are within what other seeds give.
//   node scripts/check-numbers.mjs fix-kinds    cases of src/bench/tapeCases.ts that match, recorded with BENCH_TAPE=3 npm run bench:unity -- --record .
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';

const only = new RegExp(process.argv[2] ?? '.'), from = new URL('../unity-bench/Bench/record/', import.meta.url);
const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
const sum = {};
try {
  const load = path => vite.ssrLoadModule(path), { tapeCases } = await load('/src/bench/tapeCases.ts'), { parseCapture } = await load('/src/compare/playback.ts'), { apart, GROUPS } = await load('/src/compare/numbers.ts');
  const { processorOf } = await load('/src/compare/births.ts'), { placeAll } = await load('/src/core/hierarchy.ts'), { matchLayers } = await load('/src/compare/tools.ts'), { setProcessor } = await load('/src/core/reciprocal.ts');
  for (const c of tapeCases().filter(c => only.test(c.id))) {
    const file = new URL(`${c.id}-play.bin`, from);
    if (!existsSync(file)) continue;
    const b = readFileSync(file), { tape, notes } = parseCapture(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), match = matchLayers(c.systems, notes.layers);
    setProcessor(processorOf(tape, c.systems, match, notes.cpu) ?? 'amd');
    const run = apart(c.systems, placeAll(c.systems), c.systems.map((_, i) => i + 1), tape, match);
    let r; do r = run.next(); while (!r.done);
    const told = {};
    r.value.forEach((l, i) => l?.forEach((a, g) => { const k = GROUPS[g] + ' ' + a.verdict; told[k] = (told[k] ?? 0) + 1; sum[a.verdict] = (sum[a.verdict] ?? 0) + 1; if (['wrong', 'outside'].includes(a.verdict) && !told.shown) { told.shown = `${c.systems[i].name}: ${GROUPS[g]} ${a.verdict} ${a.off.toFixed(4)} @${a.step}`; } }));
    console.log(c.id, JSON.stringify(told));
  }
} finally { await vite.close(); }
console.log(JSON.stringify(sum));
