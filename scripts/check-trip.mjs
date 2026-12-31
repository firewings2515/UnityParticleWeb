// Compares the settings of the bench cases with what comes back from Unity (npm run bench:unity -- --trip <pattern>).
//   node scripts/check-trip.mjs [pattern]
// Pictures and meshes come back under other names, so those are looked at by /bench.html?trip instead.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';

const root = new URL('../unity-bench/Bench/', import.meta.url), only = new RegExp(process.argv[2] ?? '');
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { parseEffect, loadProblems, defaultSystem } = await vite.ssrLoadModule('/src/core/defaults.ts'), { SHADERS } = await vite.ssrLoadModule('/src/core/types.ts');
  const cases = JSON.parse(readFileSync(new URL('cases.json', root), 'utf8').replace(/"(inTangent|outTangent)":1e\+?30/g, '"$1":null')).cases;
  const plain = defaultSystem(), said = new Map(), notes = new Map();
  let same = 0, all = 0;
  for (const c of cases) {
    const file = new URL(`trip/${c.id}.json`, root);
    // Characters do not come along.
    if (!only.test(c.id) || !existsSync(file) || c.systems.some(s => s.source.kind === 'SkinnedMeshRenderer')) continue;
    all++;
    const back = parseEffect(readFileSync(file, 'utf8')).systems, wrong = new Set();
    for (const n of loadProblems()) notes.set(n.replace(/^[^：]*：/, ''), c.id);
    const nodes = c.systems.filter((s, i) => s.particles || s.source.kind !== 'None' || c.systems.slice(i + 1).some((t, k, rest) => t.depth > s.depth && !rest.slice(0, k).some(u => u.depth <= s.depth)));
    if (back.length !== nodes.length) wrong.add(`物件 ${nodes.length} → ${back.length}`);
    const diff = (a, b, path) => {
      const name = path.split('.').at(-1);
      if (/(?:^|\.)rotation\.[xyz]$/.test(path)) { if (Math.abs(((a - b) % 360 + 540) % 360 - 180) < 1e-3) return; }
      if (/(?:^|\.)path$/.test(path)) return; // What Unity adds, so that recordings find it.
      if (/keywords$/.test(path)) return; // Those that properties switch come along too.
      if (/^(baseMap|emissionMap|normalMap|specularMap|texture|sprite|spriteSheet|mesh)$/.test(name) && typeof a === 'string') { if (!a !== !b) wrong.add(`${path}: ${a ? '有' : '無'} → ${b ? '有' : '無'}`); return; }
      if (typeof a === 'number' && typeof b === 'number') { if (Math.abs(a - b) > 1e-4 * Math.max(1, Math.abs(a))) wrong.add(`${path}: ${a} → ${b}`); return; }
      if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { if (a !== b) wrong.add(`${path}: ${JSON.stringify(a)?.slice(0, 60)} → ${JSON.stringify(b)?.slice(0, 60)}`); return; }
      if ('constantMax' in a || 'colorMax' in a) {
        // Unity wants the axes of a group in one mode, so the importer makes flat curves of constants.
        const flat = { Constant: ['Curve', 'TwoConstants', 'TwoCurves'], TwoConstants: ['TwoCurves'], Curve: ['TwoCurves'] }[a.mode]?.includes(b.mode);
        if (flat) return;
        // Only what the mode uses is kept in Unity.
        const used = { Constant: ['constantMax'], TwoConstants: ['constantMin', 'constantMax'], Curve: ['curveMultiplier', 'curveMax'], TwoCurves: ['curveMultiplier', 'curveMin', 'curveMax'], Color: ['colorMax'], TwoColors: ['colorMin', 'colorMax'], Gradient: ['gradientMax'], RandomColor: ['gradientMax'], TwoGradients: ['gradientMin', 'gradientMax'] }[a.mode];
        for (const k of ['mode', ...used]) diff(a[k], b[k], `${path}.${k}`);
        return;
      }
      if (Array.isArray(a) && a.length !== b.length) { wrong.add(`${path}: ${a.length} 項 → ${b.length} 項`); return; }
      // What the Inspector hides does not come along: axes that are not in use, the object of another shape.
      const hidden = [...(a.separateAxes === false ? ['y', 'z', 'limitY', 'limitZ', 'strengthY', 'strengthZ', 'remapY', 'remapZ'].filter(k => path !== 'rotationOverLifetime' && path !== 'rotationBySpeed' || k !== 'z').concat(/^rotation/.test(path) ? ['x'] : []) : []),
        ...(a.startSize3D === false ? ['startSizeY', 'startSizeZ'] : []), ...(a.startRotation3D === false ? ['startRotationX', 'startRotationY'] : []), ...(a.shapeType && !a.shapeType.endsWith('Renderer') ? ['source', 'sourceMesh'] : []), ...(a.customTrailStreams === false ? ['trailVertexStreams'] : [])];
      for (const k of Object.keys(a)) if (!hidden.includes(k) && k in b) diff(a[k], b[k], `${path}.${k}`);
    };
    nodes.forEach((s, i) => {
      const b = back[i];
      if (!b) return;
      for (const k of ['name', 'depth', 'particles', 'active', 'transform']) diff(s[k], b[k], k);
      if (!s.particles) { 
        const of = { None: ['kind'], MeshRenderer: ['kind', 'visible', 'mesh', 'color', 'baseMap'], SpriteRenderer: ['kind', 'visible', 'sprite', 'color', 'flipX', 'flipY', 'pixelsPerUnit', 'pivot', 'sortingLayer', 'sortingOrder', 'maskInteraction'], SpriteMask: ['kind', 'visible', 'sprite', 'pixelsPerUnit', 'pivot', 'alphaCutoff', 'customRange'] }[s.source.kind];
        for (const k of of) diff(s.source[k], b.source[k], `source.${k}`);
        return;
      }
      for (const k of Object.keys(plain)) {
        if (['name', 'depth', 'particles', 'active', 'transform', 'source'].includes(k) || typeof s[k] !== 'object') continue;
        if (s[k].enabled === false && k !== 'renderer') { if (b[k].enabled) wrong.add(`${k}: 關 → 開`); continue; }
        if (k === 'renderer') {
          const { material: m, trailMaterial: t, ...r } = s.renderer;
          diff(r, b.renderer, k); diff(SHADERS.includes(m.shader) ? m : { shader: m.shader, keywords: m.keywords, queueOffset: m.queueOffset }, b.renderer.material, 'material');
          if (s.trails.enabled) diff(SHADERS.includes(t.shader) ? t : { shader: t.shader }, b.renderer.trailMaterial, 'trailMaterial');
        } else diff(s[k], b[k], k);
      }
    });
    if (!wrong.size) same++;
    for (const w of wrong) { const k = w.replace(/: .*/, '').replace(/\.\d+/g, '.n'), e = said.get(k) ?? { n: 0, first: `${c.id} ${w}` }; e.n++; said.set(k, e); }
  }
  for (const [k, e] of [...said].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(e.n).padStart(4)} 個案例 ${k}，例：${e.first.slice(0, 170)}`);
  for (const [n, id] of [...notes].slice(0, 40)) console.log(`提醒：${id} ${n.slice(0, 160)}`);
  console.log(`${same} / ${all} 個案例全部相同`);
} finally { await vite.close(); }
