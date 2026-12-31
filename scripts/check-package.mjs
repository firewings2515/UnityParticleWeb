// Compiles unity-package against every Unity installed under the Hub's default folder, without starting any of them:
// what a newer version has must not be taken for granted in an older one.
//   npm run check:package
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = 'C:/Program Files/Unity/Hub/Editor/', from = fileURLToPath(new URL('../unity-package/Editor/', import.meta.url));
const sources = readdirSync(from).filter(f => f.endsWith('.cs')).map(f => join(from, f)), out = mkdtempSync(join(tmpdir(), 'upw-'));
const dlls = folder => (existsSync(folder) ? readdirSync(folder).filter(f => f.endsWith('.dll')).map(f => join(folder, f)) : []);
let bad = 0, seen = 0;
for (const version of existsSync(hub) ? readdirSync(hub).sort() : []) {
  const data = `${hub}${version}/Editor/Data`, dotnet = `${data}/NetCoreRuntime/dotnet.exe`, csc = `${data}/DotNetSdkRoslyn/csc.dll`;
  if (!existsSync(csc) || !existsSync(dotnet)) { console.log(`${version}：找不到編譯器，略過`); continue; }
  const [year, minor] = version.split('.').map(Number), define = ['UNITY_EDITOR', 'UNITY_EDITOR_WIN'];
  // As Unity defines them, for the versions that the package asks about.
  for (const [y, m] of [[2021, 3], [2022, 1], [2022, 2], [2022, 3], [2023, 1], [2023, 2], [6000, 0], [6000, 1], [6000, 2], [6000, 3], [6000, 4]]) if (year > y || (year === y && minor >= m)) define.push(`UNITY_${y}_${m}_OR_NEWER`);
  const api = `${data}/UnityReferenceAssemblies/unity-4.8-api`, list = join(out, `${version}.rsp`);
  const refs = [...dlls(api), ...dlls(`${api}/Facades`), ...dlls(`${data}/Managed/UnityEngine`)];
  writeFileSync(list, ['-nologo', '-utf8output', '-preferreduilang:en', '-noconfig', '-nostdlib', '-target:library', '-langversion:9.0', '-nowarn:0649,0414,0618,1701,1702', `-define:${define.join(';')}`, `-out:"${join(out, `${version}.dll`)}"`, ...refs.map(r => `-r:"${r}"`), ...sources.map(s => `"${s}"`)].join('\n'));
  const run = spawnSync(dotnet, [csc, `@${list}`], { encoding: 'utf8' }), errors = [...new Set(run.stdout.split('\n').filter(l => /error CS/.test(l)))];
  seen++; if (run.status) bad++;
  console.log(`${version}：${run.status ? `${errors.length} 個錯誤\n${errors.slice(0, 15).join('\n') || run.stdout + run.stderr}` : '可以編譯'}`);
}
rmSync(out, { recursive: true, force: true });
if (!seen) console.log('沒有可以檢查的 Unity');
process.exit(bad || !seen ? 1 : 0);
