import { beforeEach, describe, expect, it } from 'vitest';
import { constant, curve, defaultSystem, linearKeys, makeEffect, materialMaps, parseEffect, useEffect } from '../src/core/defaults';
import { makeBuffers, ParticleSim } from '../src/core/simulation';
import type { EffectFile, VertexStream } from '../src/core/types';
import { layout } from '../src/render/customMaterial';
import { keywords, propertiesOf, propertyOf, refuse, renderQueue, setShaders, shaderResult } from '../src/shader/registry';
import { choices, keywordsOf, parseShader, renderState } from '../src/shader/shaderlab';
import { translate } from '../src/shader/translate';
import { packShaders } from '../src/unity/exportUnity';

const files = import.meta.glob<string>('../src/bench/shaders/*.shader', { query: '?raw', import: 'default', eager: true });
const file = (name: string) => files[`../src/bench/shaders/${name}.shader`];
const shader = (body: string, { props = '', state = '', extra = '', name = 'Test/One' } = {}) => `Shader "${name}" {
  Properties { ${props} }
  SubShader { Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent+10" }
    Pass { ${state}
      HLSLPROGRAM
      #pragma vertex vert
      #pragma fragment frag
      #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
      ${extra}
      struct A { float4 p : POSITION; float4 c : COLOR; float4 uv : TEXCOORD0; };
      struct V { float4 p : SV_POSITION; float4 c : COLOR; float4 uv : TEXCOORD0; };
      V vert(A i) { V o; o.p = TransformObjectToHClip(i.p.xyz); o.c = i.c; o.uv = i.uv; return o; }
      half4 frag(V i) : SV_Target { ${body} }
      ENDHLSL
    } } }`;
const run = (source: string, on: string[] = [], files = new Map<string, string>()) => translate(parseShader(source), on, files);

describe('ShaderLab', () => {
  it('reads properties with their attributes, starts and ranges', () => {
    const { props, queue, name } = parseShader(shader('return 1;', { props: `
      [HDR]_Tint("Tint (x)", Color) = (1, 0.5, 0, 2) // a comment
      _Amount("Amount", Range(-1, 2)) = -.5
      [NoScaleOffset][Normal]_Bump("Bump", 2D) = "bump" {}
      [KeywordEnum(A, Two Words)]_Kind("Kind", Float) = 1
      [Toggle(_FOO)]_Foo("Foo", Float) = 0  [Toggle]_Bar("Bar", Float) = 1` }));
    expect(name).toBe('Test/One');
    expect(queue).toBe(3010);
    expect(props.map(p => [p.name, p.kind, p.value])).toEqual([['_Tint', 'Color', [1, 0.5, 0, 2]], ['_Amount', 'Range', -0.5], ['_Bump', '2D', 'bump'], ['_Kind', 'Float', 1], ['_Foo', 'Float', 0], ['_Bar', 'Float', 1]]);
    expect([props[1].min, props[1].max]).toEqual([-1, 2]);
    expect(props[0].attributes).toEqual(['HDR']);
    expect(choices(props[3])).toEqual([{ label: 'A', value: 0 }, { label: 'Two Words', value: 1 }]);
    expect(keywordsOf(props, p => p.value as number)).toEqual(['_KIND_TWO_WORDS', '_BAR_ON']);
  });
  it('reads several commands of the render state from one line, and those that name properties', () => {
    const [pass] = parseShader(shader('return 1;', { state: 'Blend [_Src] One, Zero OneMinusSrcAlpha Cull Off ZWrite Off\nZTest Always' })).passes;
    expect(renderState(pass, n => (n === '_Src' ? 5 : 0))).toMatchObject({ blend: [5, 1, 0, 10], cull: 0, zWrite: false, zTest: 8 });
  });
  it('refuses what is not a shader', () => {
    for (const bad of ['', 'hello', 'Shader', 'Shader "x" {', 'Shader "x" { SubShader { Pass {', 'Shader "x" { }', '{'.repeat(1e5)]) expect(() => parseShader(bad), bad.slice(0, 40)).toThrow();
  });
});

describe('HLSL to GLSL', () => {
  it('translates the shaders of the bench without a note', () => {
    for (const n of ['Streams', 'Dissolve', 'Shield', 'Language']) {
      const t = run(file(n));
      expect(t.notes, n).toEqual([]);
      expect(t.vertex).toContain('void hz_run()');
    }
  });
  it('follows the switches of the material', () => {
    const s = shader('\n#if defined(_FOO) && !defined(X)\nreturn half4(0.25, 0, 0, 1);\n#else\nreturn half4(0.75, 0, 0, 1);\n#endif\n', { extra: '#pragma shader_feature_local _FOO' });
    expect(run(s, ['_FOO']).fragment).toContain('0.25'); expect(run(s, ['_FOO']).fragment).not.toContain('0.75');
    expect(run(s).fragment).toContain('0.75');
  });
  it('names what it does not know instead of guessing', () => {
    expect(() => run(shader('return Mystery(1);'))).toThrow('Mystery');
    expect(() => run(shader('return nowhere;'))).toThrow('nowhere');
    expect(() => run(shader('return 1;', { extra: '#include "Own.hlsl"' }))).toThrow('Own.hlsl');
    expect(run(shader('return Half(i.c);', { extra: '#include "Own.hlsl"' }), [], new Map([['Own.hlsl', 'half4 Half(half4 a) { return a * 0.5; }']])).fragment).toContain('0.5');
  });
  it('comes to an end with files that try to keep it busy', () => {
    const start = performance.now();
    const loop = new Map([['A.hlsl', '#include "B.hlsl"'], ['B.hlsl', '#include "A.hlsl"']]);
    try { run(shader('return 1;', { extra: '#include "A.hlsl"' }), [], loop); } catch { /* either way */ }
    const doubling = Array.from({ length: 40 }, (_, i) => `#define M${i + 1} M${i} M${i}`).join('\n');
    expect(() => run(shader('return 1;', { extra: `#define M0 x\n${doubling}\nfloat q = M40;` }))).toThrow();
    expect(() => run(shader(`return ${'('.repeat(2e4)}1${')'.repeat(2e4)};`))).toThrow();
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe('Vertex Streams', () => {
  it('packs them into TEXCOORDs like Unity', () => {
    const list: VertexStream[] = ['Position', 'Normal', 'Color', 'UV', 'Custom1XYZW', 'AgePercent'];
    expect(layout(list)).toEqual(['POSITION', 'NORMAL', 'COLOR', 'TEXCOORD0.xy', 'TEXCOORD0.zw|TEXCOORD1.xy', 'TEXCOORD1.z']);
  });
});

describe('Custom Data', () => {
  const played = (steps: number, edit: (s: ReturnType<typeof defaultSystem>) => void) => {
    const s = defaultSystem();
    Object.assign(s.main, { useAutoRandomSeed: false, startLifetime: constant(1), loop: false });
    s.emission.rateOverTime = constant(0); s.emission.bursts = [{ time: 0, count: constant(2), cycleCount: 1, repeatInterval: 0.01, probability: 1 }];
    s.customData.enabled = true; edit(s);
    const sim = new ParticleSim(s, 7), out = makeBuffers(2, true);
    for (let i = 0; i < steps; i++) sim.step();
    sim.write(out, { x: 0, y: 0, z: -5 });
    return out;
  };
  it('runs one step behind the age, as measured in Unity', () => {
    const b = played(30, s => { Object.assign(s.customData.custom1, { customMode: 'Vector', components: 2, x: curve(linearKeys(0, 1)), y: constant(3), z: constant(9) }); });
    expect(b.life![0]).toBeCloseTo(0.5, 5);
    expect(b.custom1![0]).toBeCloseTo(29 / 60, 5);
    expect([...b.custom1!.slice(1, 4)]).toEqual([3, 0, 0]);
    expect([...b.custom2!.slice(0, 4)]).toEqual([0, 0, 0, 0]);
  });
  it('gives nothing while it is off', () => {
    const b = played(5, s => { s.customData.enabled = false; Object.assign(s.customData.custom1, { customMode: 'Vector', x: constant(3) }); });
    expect(b.custom1![0]).toBe(0);
  });
});

describe('Shaders of an effect', () => {
  let e: EffectFile;
  const source = shader('return i.c * _Tint * tex2D(_Map, i.uv.xy * _Map_ST.xy);', { props: '[HDR]_Tint("T", Color) = (1,1,1,1) _Map("M", 2D) = "white" {} [Normal]_Bump("B", 2D) = "bump" {}', extra: 'float4 _Tint, _Map_ST; sampler2D _Map;' });
  beforeEach(() => {
    e = makeEffect('E', [defaultSystem()]);
    e.shaders = [{ name: 'Test/One', source }];
    Object.assign(e.systems[0].renderer.material, { shader: 'Test/One', queueOffset: 2, properties: [{ name: '_Map', value: [2, 2, 0, 0], texture: 'builtin:Noise', linear: false }, { name: '_Gone', value: [1], texture: '', linear: false }, { name: '_Bump', value: [1, 1, 0, 0], texture: 'builtin:Noise', linear: false }] });
    useEffect(e);
  });
  it('survives saving and opening', () => {
    const back = parseEffect(JSON.stringify(e));
    expect(back).toEqual(e);
    expect(JSON.stringify(parseEffect(JSON.stringify(back)))).toBe(JSON.stringify(back));
  });
  it('opens files from before there were any', () => {
    const old = JSON.parse(JSON.stringify(makeEffect('E', [defaultSystem()])));
    old.version = 6; delete old.shaders; delete old.systems[0].customData; delete old.systems[0].renderer.material.properties; delete old.systems[0].renderer.vertexStreams; delete old.systems[0].renderer.customStreams;
    expect(parseEffect(JSON.stringify(old))).toEqual(makeEffect('E', [defaultSystem()]));
  });
  it('keeps only what is well formed', () => {
    const raw = JSON.parse(JSON.stringify(e));
    raw.shaders.push({ name: 'Universal Render Pipeline/Particles/Unlit', source: 'x' }, { name: 5, source: 'x' }, null, { name: 'Test/One', source: 'last' }, { name: 'big', source: 'x'.repeat(5e6) });
    raw.systems[0].renderer.vertexStreams = ['Position', 'toString', 'Position', 3, 'UV'];
    raw.systems[0].renderer.trailMaterial.shader = 'Not/There';
    raw.systems[0].renderer.material.properties = [{ name: '_A', value: ['x', Infinity, 1, 2, 3], texture: 'http://example.com/x.png' }, { name: 'a b' }, 7];
    raw.systems[0].customData.custom1 = { customMode: 'Wrong', components: 99 };
    const back = parseEffect(JSON.stringify(raw)), r = back.systems[0].renderer;
    expect(back.shaders).toEqual([{ name: 'Test/One', source: 'last' }]);
    expect(r.vertexStreams).toEqual(['Position', 'UV']);
    expect(r.trailMaterial.shader).toBe('Universal Render Pipeline/Particles/Unlit');
    expect(r.material.properties).toEqual([{ name: '_A', value: [0, 0, 1, 2], texture: '', linear: false }]);
    expect(back.systems[0].customData.custom1).toMatchObject({ customMode: 'Disabled', components: 4 });
  });
  it('fills in what the material does not say, and leaves normal maps alone', () => {
    const m = e.systems[0].renderer.material;
    expect(propertiesOf(m).map(p => p.at.value)).toEqual([[1, 1, 1, 1], [2, 2, 0, 0], [1, 1, 0, 0]]);
    expect(propertyOf(m, propertiesOf(m)[2].prop).linear).toBe(true);
    expect(materialMaps(e.systems[0]).filter(Boolean)).toEqual(['builtin:Noise', 'builtin:Noise']);
    expect(renderQueue(m)).toBe(3012);
    expect(keywords(m)).toEqual([]);
  });
  it('says why one cannot be used', () => {
    const m = e.systems[0].renderer.material;
    expect(shaderResult(m).ok).toBeTruthy();
    expect(refuse('#version 300 es\n' + shaderResult(m).ok!.fragment, 'no such thing')).toBe(true);
    expect(shaderResult(m).error).toContain('no such thing');
    setShaders([]);
    expect(shaderResult(m).error).toContain('Test/One');
  });
  it('sends Unity the shaders in use with their properties, and no others', () => {
    e.shaders.push({ name: 'Test/Idle', source: shader('return 1;', { name: 'Test/Idle' }) }, { name: 'Own.hlsl', source: '' });
    useEffect(e);
    const p = packShaders(e);
    expect(p.shaders.map(s => s.name)).toEqual(['Test/One', 'Own.hlsl']);
    expect(p.systems[0].renderer.material.properties.map(x => x.name)).toEqual(['_Map', '_Bump']);
    e.systems[0].renderer.material.shader = 'Universal Render Pipeline/Particles/Unlit';
    expect(packShaders(e).shaders).toEqual([]);
  });
});
