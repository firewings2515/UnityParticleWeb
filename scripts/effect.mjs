// Effect files without a browser:
//   node scripts/effect.mjs list                      the built-in examples
//   node scripts/effect.mjs new <file> [example]      a short file to start from
//   node scripts/effect.mjs check <file> ...          what the web cannot take from it: wrong names, values, shaders
//   node scripts/effect.mjs slim <file> [to]          only what differs from a new particle system
//   node scripts/effect.mjs fields [module ...]       the fields of a module (shape, main, renderer.material ...) with their defaults and what they take
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createServer } from 'vite';

const [what, ...args] = process.argv.slice(2);
const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error' });
try {
  const { parseEffect, loadProblems, loadIgnored, useEffect, defaultSystem, ENUMS, LIMITS } = await vite.ssrLoadModule('/src/core/defaults.ts'), { ENTRIES, slim } = await vite.ssrLoadModule('/src/core/slim.ts');
  const { PRESETS } = await vite.ssrLoadModule('/src/core/presets.ts'), { isCustom, reason, shaderResult } = await vite.ssrLoadModule('/src/shader/registry.ts');
  // PowerShell puts a mark before the text that JSON does not know.
  const read = file => { const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), raw = JSON.parse(text); if (raw.savedModels) throw new Error('裡面有角色模型，請在編輯器裡處理'); return { e: parseEffect(text), notes: Array.isArray(raw.notes) ? raw.notes : [] }; };
  const write = (file, e, notes = []) => { mkdirSync(dirname(file), { recursive: true }); const text = JSON.stringify({ ...slim(e), ...(notes.length ? { notes } : {}) }, null, 1); writeFileSync(file, text + '\n'); console.log(`${file}：${e.systems.length} 個物件，${text.length} 字`); };
  if (what === 'list') console.log(Object.keys(PRESETS).join('\n'));
  else if (what === 'new' && args[0]) {
    const name = args[1] ? Object.keys(PRESETS).find(k => k.toLowerCase().includes(args[1].toLowerCase())) : Object.keys(PRESETS)[0];
    if (!name) throw new Error(`沒有「${args[1]}」；有：${Object.keys(PRESETS).join('、')}`);
    if (existsSync(args[0])) throw new Error(`${args[0]} 已經存在`);
    write(args[0], PRESETS[name]());
  } else if (what === 'slim' && args[0]) {
    const { e, notes } = read(args[0]), lost = [...loadProblems().filter(p => !notes.includes(p)), ...loadIgnored()];
    for (const line of lost) console.log(`  ${line}`);
    // What was not read is not in the new file either.
    if (lost.length && (!args[1] || args[1] === args[0])) throw new Error(`${args[0]} 有 ${lost.length} 項讀不進來，精簡後會消失，所以沒有改檔案。請先修正，或指定另一個檔案存放`);
    write(args[1] ?? args[0], e, notes);
  }
  else if (what === 'fields') {
    const plain = defaultSystem(), kinds = await vite.ssrLoadModule('/src/core/types.ts');
    const own = { colliders: { shape: kinds.TRIGGER_SHAPES }, items: { type: kinds.SUB_EMITTER_TYPES } };
    const show = (v, name, pad, top = false, within = '') => {
      if (Array.isArray(v)) { console.log(`${pad}${name}: ${ENTRIES[name] ? '清單，每一項：' : JSON.stringify(v)}`); if (ENTRIES[name]) for (const [k, x] of Object.entries(ENTRIES[name]())) show(x, k, pad + '  ', false, name); return; }
      if (v && typeof v === 'object') {
        if ('constantMax' in v) { console.log(`${pad}${name}: 曲線，預設 ${v.mode} ${v.mode === 'Constant' ? v.constantMax : v.mode === 'Curve' ? `${v.curveMax.map(k => `${k.time}→${k.value * v.curveMultiplier}`).join('、')}` : `${v.constantMin}～${v.constantMax}`}`); return; }
        if ('colorMax' in v) { console.log(`${pad}${name}: 顏色，預設 ${v.mode}`); return; }
        const plainNumbers = Object.values(v).every(x => typeof x === 'number');
        if (plainNumbers) { console.log(`${pad}${name}: ${JSON.stringify(v)}`); return; }
        console.log(`${pad}${name}:`); for (const [k, x] of Object.entries(v)) if (top && /aterial$/.test(k)) console.log(`${pad}  ${k}: 見 fields renderer.${k}`); else show(x, k, pad + '  '); return;
      }
      const l = LIMITS[name], all = name === 'mode' ? '' : (own[within]?.[name] ?? ENUMS[name])?.join(' | ');
      console.log(`${pad}${name}: ${JSON.stringify(v)}${all ? `　← ${all}` : l ? `　← ${l[0]}～${l[1]}` : ''}`);
    };
    if (!args.length) {
      console.log(`模組：${Object.keys(plain).join('、')}\n`);
      console.log(`最小的檔案：{ "format": "unity-particle-web", "version": ${kinds.FILE_VERSION}, "name": "名稱", "systems": [{ "name": "Sparks", "main": { "startLifetime": { "constantMax": 1 } } }] }`);
      console.log(`曲線：{ "constantMax": 2 }；兩個常數 { "mode": "TwoConstants", "constantMin": 1, "constantMax": 2 }；
  曲線 { "mode": "Curve", "curveMultiplier": 3, "curveMax": [{ "time": 0, "value": 0, "inTangent": 0, "outTangent": 1 }, { "time": 1, "value": 1, "inTangent": 1, "outTangent": 0 }] }；mode 有 ${kinds.CURVE_MODES.join(' | ')}
顏色：{ "colorMax": { "r": 1, "g": 0.5, "b": 0.2, "a": 1 } }（sRGB，0～1）；
  漸層 { "mode": "Gradient", "gradientMax": { "mode": "Blend", "colorKeys": [{ "time": 0, "r": 1, "g": 1, "b": 1 }], "alphaKeys": [{ "time": 0, "alpha": 1 }, { "time": 1, "alpha": 0 }] } }；mode 有 ${kinds.GRADIENT_MODES.join(' | ')}
curveMultiplier 只乘曲線（Curve、TwoCurves），常數不用寫。單一數值的模式讀 Max 那一個，和 Unity 相同。沒寫的欄位用預設值。`);
    }
    for (const path of args) {
      const v = path.split('.').reduce((o, k) => o?.[k], plain);
      if (v === undefined) { console.log(`沒有 ${path}；有：${Object.keys(plain).join('、')}`); process.exitCode = 1; } else show(v, path, '', path === 'renderer');
    }
  } else if (what === 'check' && args.length) for (const file of args) try {
    const { e } = read(file), said = [...loadProblems(), ...loadIgnored()];
    useEffect(e);
    for (const s of e.systems) if (s.particles) for (const m of s.trails.enabled ? [s.renderer.material, s.renderer.trailMaterial] : [s.renderer.material]) if (isCustom(m)) { const r = shaderResult(m); if (r.error !== undefined) said.push(`${s.name}：shader「${m.shader}」${reason(r)}`); }
    console.log(`${file}：${said.length ? `${said.length} 項要看` : '沒有問題'}`);
    for (const line of new Set(said)) console.log(`  ${line}`);
    if (said.length) process.exitCode = 1;
  } catch (e) { console.log(`${file}：無法讀取，${e.message}`); process.exitCode = 1; } else { console.log('用法：effect.mjs list | fields [模組] | new <檔案> [範例] | check <檔案> … | slim <檔案> [存到]'); process.exitCode = 1; }
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { await vite.close(); }
