// Packs shaders by others into external/samples.json, which stays out of the repository. The bench draws them one by one.
//   node scripts/pack-samples.mjs <folder that holds one folder per repository>
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const root = process.argv[2];
if (!root) { console.error('用法：node scripts/pack-samples.mjs <資料夾，裡面每個 repo 一個子資料夾>'); process.exit(1); }
const walk = d => readdirSync(d).filter(n => n !== '.git').flatMap(n => { const p = `${d}/${n}`; return statSync(p).isDirectory() ? walk(p) : [p]; });
const seen = new Set(), base = p => p.split('/').pop();
const out = readdirSync(root).filter(n => statSync(`${root}/${n}`).isDirectory()).map(repo => {
  const mine = walk(`${root}/${repo}`);
  return {
    repo,
    inc: mine.filter(p => /\.(hlsl|cginc|glslinc|cg)$/.test(p)).map(p => [base(p), readFileSync(p, 'utf8')]),
    files: mine.filter(p => p.endsWith('.shader')).map(p => [base(p), readFileSync(p, 'utf8')]).filter(([, s]) => !seen.has(s) && seen.add(s)),
  };
});
const at = new URL('../external/', import.meta.url);
mkdirSync(at, { recursive: true });
writeFileSync(new URL('samples.json', at), JSON.stringify(out));
console.log(out.map(o => `${o.repo} ${o.files.length}`).join('、'));
