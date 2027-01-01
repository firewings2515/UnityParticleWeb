// Exports the cases, has Unity render them, and leaves the results where /bench.html reads them.
//   npm run bench:unity                 with the newest Unity 6 under the Hub's default folder
//   UNITY_EXE=<path to Unity.exe>       to use another editor
//   npm run bench:unity -- stretch      only cases whose id matches this regular expression (results.json then holds only those)
//   npm run bench:unity -- --record fire  tries the recorder of unity-package on these cases: Bench/record/*.bin
//   npm run bench:unity -- --trip mesh    from the web to Unity and back with the exporter of unity-package: Bench/trip/*.json, then /bench.html?trip
//   UNITY_ARGS=-force-d3d11             further arguments for Unity, such as another graphics API
//   BENCH_SAMPLES=1                     also the shaders of others in external/samples.json (docs/BENCH.md)
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const hub = 'C:/Program Files/Unity/Hub/Editor/', project = fileURLToPath(new URL('../unity-bench', import.meta.url));
const newest = existsSync(hub) ? readdirSync(hub).filter(v => v.startsWith('6000.')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop() : undefined;
const exe = process.env.UNITY_EXE ?? (newest && `${hub}${newest}/Editor/Unity.exe`);
if (!exe || !existsSync(exe)) { console.error('找不到 Unity 6，請用 UNITY_EXE 指定 Unity.exe'); process.exit(1); }
const run = (cmd, args, env = {}) => spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 1;
const own = { '--record': 'Record', '--trip': 'Trip' }[process.argv[2]], only = process.argv[own ? 3 : 2] ?? '';
if (only.startsWith('-')) { console.error(`不認得 ${only}；可用：--record、--trip，或案例名稱的正規式`); process.exit(1); }
if (run(process.execPath, [fileURLToPath(new URL('export-bench.mjs', import.meta.url))], { BENCH_ONLY: only })) process.exit(1);
const unity = (method, env) => {
  const log = `${project}/Logs/${method}.log`, code = run(exe, ['-batchmode', ...(method === 'Setup' ? ['-quit'] : []), ...(process.env.UNITY_ARGS?.split(' ') ?? []), '-projectPath', project, '-executeMethod', `Bench.${method}`, '-logFile', log], env);
  const lines = readFileSync(log, 'utf8').split('\n').filter(l => /error CS|^BENCH/.test(l));
  console.log(`${method}：結束碼 ${code}\n${[...new Set(lines)].slice(0, 20).join('\n')}`);
  if (code) { console.error(`失敗，記錄檔在 ${log}`); process.exit(code); }
};
if (!existsSync(`${project}/Assets/Settings/URP.asset`)) unity('Setup');
unity(own ?? 'Run', { BENCH_ONLY: only });
if (own) process.exit(0);
console.log('完成。開發伺服器啟動後開 /bench.html 看結果');
