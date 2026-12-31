// Is the simulation slower than it was? Runs the 10,000 particles of tests/perf.test.ts in another version and in this one, in turns, on the same computer.
//   npm run bench:speed                 against main
//   npm run bench:speed -- d5207f9      against any commit
// Works on a copy in node_modules/.cache; the repository stays as it is.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url)), git = (...a) => execFileSync('git', a, { cwd: root, maxBuffer: 1 << 28 });
const commit = git('rev-parse', '--short', '--verify', `${process.argv[2] ?? 'main'}^{commit}`).toString().trim(), old = `${root}node_modules/.cache/speed-${commit}`;
rmSync(old, { recursive: true, force: true });
mkdirSync(old, { recursive: true });
execFileSync('git', ['archive', '--format=tar', '-o', `${old}/src.tar`, commit, 'src'], { cwd: root });
execFileSync('tar', ['-xf', 'src.tar'], { cwd: old });

const servers = [], frame = async dir => {
  const vite = await createServer({ root: dir, configFile: false, server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
  servers.push(vite);
  const [{ constant }, { PRESETS }, { makeBuffers, ParticleSim }] = await Promise.all(['defaults', 'presets', 'simulation'].map(m => vite.ssrLoadModule(`/src/core/${m}.ts`)));
  const s = PRESETS['煙霧 Smoke']().systems[0];
  s.main.maxParticles = 10000; s.main.startLifetime = constant(5); s.emission.rateOverTime = constant(3000); s.renderer.sortMode = 'Distance';
  const sim = new ParticleSim(s, 1), out = makeBuffers(10000);
  sim.seek(4);
  return () => { const t = performance.now(); sim.step(); sim.write(out, { x: 0, y: 2, z: -6 }); return performance.now() - t; };
};
try {
  const versions = [await frame(old), await frame(root)], times = [[], []];
  for (let i = 0; i < 400; i++) for (const k of i % 2 ? [1, 0] : [0, 1]) { const t = versions[k](); if (i >= 40) times[k].push(t); }
  const [a, b] = times.map(l => l.sort((x, y) => x - y)[l.length >> 1]);
  console.log(`一萬顆粒子，每格的中位時間：${commit} ${a.toFixed(2)} ms，目前 ${b.toFixed(2)} ms（${b > a ? '+' : ''}${((b / a - 1) * 100).toFixed(1)}%）`);
} finally { for (const v of servers) await v.close(); rmSync(old, { recursive: true, force: true }); }
