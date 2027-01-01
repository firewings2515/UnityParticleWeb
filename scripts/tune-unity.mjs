// Times Unity on the rounds of docs/history/TUNE-SPEED.md. First: BENCH_TUNE=1 node scripts/export-bench.mjs
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const hub = 'C:/Program Files/Unity/Hub/Editor/', project = fileURLToPath(new URL('../unity-bench', import.meta.url)), dir = `${project}/Bench/tune/`;
const exe = process.env.UNITY_EXE ?? `${hub}${readdirSync(hub).filter(v => v.startsWith('6000.')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop()}/Editor/Unity.exe`;
const ids = JSON.parse(readFileSync(dir + 'cases.json', 'utf8')).cases.map(c => c.id), wait = ms => new Promise(r => setTimeout(r, ms));
const open = (method, env = {}) => { const p = spawn(exe, ['-batchmode', '-projectPath', project, '-executeMethod', `Bench.${method}`, '-logFile', `${project}/Logs/${method}.log`], { env: { ...process.env, ...env } }); return { ended: new Promise(r => p.on('exit', r)), over: () => p.exitCode !== null }; };
const appears = async (f, p) => { while (!existsSync(dir + f)) { if (p.over()) throw new Error('Unity 已結束'); await wait(10); } };
const clean = () => { for (const f of ['ready', 'request', 'done', 'done.tmp']) rmSync(dir + f, { force: true }); };
clean();
let t = performance.now();
const since = () => ((performance.now() - t) / 1000).toFixed(2) + ' s';
if (process.argv[2] === 'cold') for (const id of ids) {
  t = performance.now();
  const code = await open('TuneOnce', { TUNE_ID: id }).ended;
  console.log('重開', id, since(), '結束碼', code);
} else {
  const p = open('TuneWatch');
  await appears('ready', p);
  console.log('開啟編輯器', since());
  // As if each round were a change to a script of the editor, which has to be compiled.
  const compile = process.argv[2] === 'compile', script = `${project}/Assets/Editor/TuneEdit.cs`;
  for (let n = 1; n <= (compile ? 1 : 3); n++) for (const id of ids) {
    t = performance.now();
    if (compile) writeFileSync(script, `static class TuneEdit { public const string Round = "${id} ${Date.now()}"; }\n`);
    writeFileSync(dir + 'request.tmp', (compile ? 'compile ' : '') + id); renameSync(dir + 'request.tmp', dir + 'request');
    await appears('done', p);
    console.log(`${compile ? '改腳本' : '開著'} 第 ${n} 次`, id, since(), '｜', readFileSync(dir + 'done', 'utf8'));
    rmSync(dir + 'done');
  }
  if (compile) for (const f of [script, script + '.meta']) rmSync(f, { force: true });
  writeFileSync(dir + 'request', 'exit');
  console.log('結束碼', await p.ended);
}
clean();
