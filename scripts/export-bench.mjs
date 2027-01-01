// Writes unity-bench/Bench/cases.json and its textures from src/bench/cases.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';

const out = new URL('../unity-bench/Bench/', import.meta.url), tune = process.env.BENCH_TUNE;
mkdirSync(new URL('textures/', out), { recursive: true });
if (tune) mkdirSync(new URL('tune/', out), { recursive: true });

// The package is read through the same code the page uses, from disk instead of the dev server.
globalThis.fetch = async url => new Response(readFileSync(new URL('..' + url, import.meta.url)));
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { buildCases, pixelfxCases, PIXELFX_CASES, SIZE, FOV, SORTING_LAYERS, LIGHT } = await vite.ssrLoadModule('/src/bench/cases.ts');
  const lib = await vite.ssrLoadModule('/src/pixelfx/library.ts'), { builtin } = await vite.ssrLoadModule('/src/render/textures.ts'), { encodePNG } = await vite.ssrLoadModule('/src/core/png.ts');
  // Three's FBX loader makes picture elements; no pictures are needed here.
  globalThis.self ??= globalThis; globalThis.HTMLImageElement ??= class {};
  globalThis.document ??= { createElementNS: () => ({ addEventListener(name, f) { if (name === 'error') setTimeout(() => f.call(this, new Error('no pictures'))); }, removeEventListener() {} }) };
  const { loadCharacters } = await vite.ssrLoadModule('/src/bench/models.ts');
  const local = async path => { const at = new URL('../' + path, import.meta.url); if (!existsSync(at)) return null; const b = readFileSync(at); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  await loadCharacters(local);
  const { benchShaders, loadSamples, loadShaders } = await vite.ssrLoadModule('/src/bench/shaderCases.ts'), { isInclude, setShaders } = await vite.ssrLoadModule('/src/shader/registry.ts');
  await loadShaders(local);
  if (process.env.BENCH_SAMPLES) await loadSamples(local);
  setShaders(benchShaders());
  // Unity sets _Time by the clock of the editor just before it draws; Bench.cs sets this one by the step.
  const shaders = benchShaders().map(s => ({ ...s, source: s.source.replace(/\b_Time(Parameters)?\b/g, '_BenchTime$1').replace(/^([ \t]*(?:HLSL|CG)(?:PROGRAM|INCLUDE))\b/gm, '$1\n#ifndef BENCH_TIME\n#define BENCH_TIME\nfloat4 _BenchTime, _BenchTimeParameters;\n#endif') }));
  // For the experiment in docs/history/TUNE-SPEED.md, its rounds and nothing else.
  const portal = tune && await vite.ssrLoadModule('/src/bench/portal.ts');
  if (tune) shaders.length = 0;
  const cases = tune ? portal.ROUNDS.map((_, i) => portal.portalCase(i + 1)) : process.env.BENCH_TAPE ? (await vite.ssrLoadModule('/src/bench/tapeCases.ts')).tapeCases() : buildCases();
  if (!tune && !process.env.BENCH_TAPE) for (const id of PIXELFX_CASES) { const { fx, layout } = await lib.loadEffect(id); cases.push(...pixelfxCases(id, () => lib.effectSystem(fx, layout))); }
  // Only what this run asks for: all of them at once may be longer than a string can be.
  const only = new RegExp(process.env.BENCH_ONLY || '.');
  if (!tune) cases.splice(0, cases.length, ...cases.filter(c => only.test(c.id)));
  // Unity compiles every shader it is given, which takes far longer than drawing: none that no case uses.
  const used = new Set(cases.flatMap(c => c.systems.flatMap(s => [s.renderer.material.shader, s.renderer.trailMaterial.shader])));
  shaders.splice(0, shaders.length, ...shaders.filter(s => isInclude(s) || used.has(s.name)));
  const files = new Map();
  for (const c of cases) for (const s of c.systems) for (const ref of [s.renderer.material, s.renderer.trailMaterial].flatMap(m => [m.baseMap, m.emissionMap, m.normalMap, m.specularMap, ...m.properties.map(p => p.texture)]).concat(s.shape.texture, s.shape.sprite, s.textureSheetAnimation.spriteSheet, s.source.kind === 'None' ? [] : [s.source.baseMap, s.source.sprite])) {
    if (!ref) continue;
    if (!files.has(ref)) {
      const name = createHash('md5').update(ref).digest('hex').slice(0, 12) + (ref.startsWith('pixelfx:') ? '.point' : '') + (/^data:[^;,]+((?:;(?!base64)[\w=]+)*)/.exec(ref)?.[1] ?? '') + '.png';
      let bytes;
      if (ref.startsWith('data:')) bytes = Buffer.from(ref.split(',')[1], 'base64');
      else if (ref.startsWith('builtin:')) { const p = builtin(ref.slice(8)); bytes = await encodePNG(p.size, p.size, p.data); }
      else { const { w, h, data } = await lib.loadSheet(ref.slice(8)); bytes = await encodePNG(w, h, data); }
      writeFileSync(new URL('textures/' + name, out), bytes);
      files.set(ref, name);
    }
  }
  // JsonUtility has no null: a stepped tangent travels as a huge number.
  const { packMeshes, packModels, packOutlines } = await vite.ssrLoadModule('/src/unity/exportUnity.ts');
  const json = JSON.stringify({ shaders, meshes: packMeshes(cases.flatMap(c => c.systems)), models: packModels(cases.flatMap(c => c.systems), true), outlines: packOutlines(cases.flatMap(c => c.systems)).map(o => ({ ...o, ref: files.get(o.ref) })), sortingLayers: SORTING_LAYERS, size: SIZE, fov: FOV, light: LIGHT, cases }, (k, v) => (k === 'baseMap' || k === 'emissionMap' || k === 'normalMap' || k === 'specularMap' || k === 'texture' || k === 'sprite' || k === 'spriteSheet' || k === 'map' ? files.get(v) ?? '' : v === null ? 1e30 : v));
  writeFileSync(new URL(tune ? 'tune/cases.json' : 'cases.json', out), json);
  console.log(`${cases.length} 個案例，${files.size} 張貼圖`);
} finally { await vite.close(); }
