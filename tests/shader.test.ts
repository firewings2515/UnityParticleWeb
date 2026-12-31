import { beforeEach, describe, expect, it } from 'vitest';
import { constant, curve, defaultSystem, linearKeys, loadProblems, makeEffect, materialMaps, parseEffect, useEffect } from '../src/core/defaults';
import { IMAGE_REF, lookOf, withLook } from '../src/core/textureRef';
import { makeBuffers, ParticleSim } from '../src/core/simulation';
import type { EffectFile, VertexStream } from '../src/core/types';
import { layout } from '../src/render/customMaterial';
import { keywords, propertiesOf, propertyOf, reason, refuse, renderQueue, setShaders, shaderResult } from '../src/shader/registry';
import { choices, drawnPasses, keywordsOf, parseShader, renderState, switches } from '../src/shader/shaderlab';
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
const run = (source: string, on: string[] = [], files = new Map<string, string>()) => translate(parseShader(source), on, files).passes[0];

describe('Structs inside constant buffers', () => {
  const extra = `CBUFFER_START(UnityPerMaterial)
    float4 _Tint;
    struct Inner { float2 at; half k[2]; };
    #ifdef _WIDE
    struct Pair { float4 a : TEXCOORD0, b; };
    #else
    struct Pair { float2 a; float2 b; };
    #endif
    float _After;
    CBUFFER_END
    Pair make(float4 v) { Pair p; p.a = v; p.b = v * _After; return p; }
    float sum(Inner i) { return i.at.x + i.k[1]; }`;
  const body = 'Inner n; n.at = i.uv.xy; n.k[0] = 0; n.k[1] = 1; Pair p = make(i.uv); return _Tint * sum(n) + p.b.x;';
  it('reads them, and what comes before and after', () => {
    for (const on of [[], ['_WIDE']]) {
      const code = shader(body, { extra: `#pragma shader_feature _WIDE\n${on.length ? extra : extra.replace('p.a = v; p.b = v * _After', 'p.a = v.xy; p.b = v.xy * _After')}` });
      const { fragment } = run(code, on);
      expect(fragment).toContain('uniform vec4 h_Tint'); expect(fragment).toContain('uniform float h_After');
      expect(fragment).toMatch(on.length ? /vec4 hb/ : /vec2 hb/);
    }
  });
  it('may be what the entry points take', () => {
    const code = shader('return i.c;').replace(/struct A \{.*\n\s*struct V \{.*\n/, m => `cbuffer Mine {\n${m}}\n`);
    expect(code).toContain('cbuffer Mine'); expect(run(code).fragment).toContain('struct hV');
  });
  it('still says where one is broken', () => {
    expect(() => run(shader('return 1;', { extra: 'CBUFFER_START(M)\nstruct Bad { float2 1x; };\nCBUFFER_END' }))).toThrow('Bad');
  });
});

describe('What cannot be translated says why', () => {
  it('names Surface Shaders before anything in them fails', () => {
    expect(() => run(shader('return 1;', { extra: '#pragma surface surf Standard\nvoid surf(Input i, inout SurfaceOutputStandard o) {}' }))).toThrow('Surface Shader');
  });
  it('names Surface Shaders also when what they include is missing', () => {
    expect(() => run(shader('return 1;', { extra: '#pragma surface surf Standard\n#include "Not/There.cginc"' }))).toThrow('Surface Shader');
  });
  it('names functions that are in files of URP', () => {
    const lit = shader('return 1;').replace('vertex vert', 'vertex LitPassVertexSimple').replace('ShaderLibrary/Core.hlsl"', 'ShaderLibrary/Core.hlsl"\n#include "Packages/com.unity.render-pipelines.universal/Shaders/SimpleLitForwardPass.hlsl"');
    expect(() => run(lit)).toThrow('SimpleLitForwardPass.hlsl');
  });
  it('knows the Gradient of Shader Graph, also if the shader brings its own', () => {
    expect(run(file('Ramp')).fragment).toContain('Gradient');
    const own = 'struct Gradient { int type; int colorsLength; int alphasLength; float4 colors[8]; float2 alphas[8]; };\nGradient NewGradient(int type, int colorsLength, int alphasLength, float4 c0, float4 c1, float4 c2, float4 c3, float4 c4, float4 c5, float4 c6, float4 c7, float2 a0, float2 a1, float2 a2, float2 a3, float2 a4, float2 a5, float2 a6, float2 a7) { Gradient g; g.type = type; g.colorsLength = 1; g.alphasLength = 1; g.colors[0] = c0; g.alphas[0] = a0; return g; }';
    expect(run(file('Ramp').replace('CBUFFER_START', own + '\nCBUFFER_START')).fragment).toBeTruthy();
  });
});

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
    for (const n of ['Streams', 'Dissolve', 'Shield', 'Language', 'Passes', 'Coords', 'Classic', 'Shine']) {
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
  it('follows a macro that asks what is defined', () => {
    const s = shader('\n#define ON (defined(_FOO) && !defined(X))\n#if ON\nreturn half4(0.25, 0, 0, 1);\n#else\nreturn half4(0.75, 0, 0, 1);\n#endif\n', { extra: '#pragma shader_feature_local _FOO' });
    expect(run(s, ['_FOO']).fragment).toContain('0.25'); expect(run(s).fragment).toContain('0.75');
  });
  it('tells a surface shader from one that is written out', () => {
    const s = parseShader(file('Expanded').replace('#pragma multi_compile_fog', '// #pragma surface surf Standard'));
    expect(translate(s, ['MODE_STANDARD']).passes).toHaveLength(1);
  });
  it('takes the frame of a surface shader, for the first light and for further ones', () => {
    const add = file('Packed').replace('multi_compile_fwdbasealpha noshadow', 'multi_compile_fwdadd');
    const [first, further] = [file('Packed'), add].map(s => translate(parseShader(s), []).passes[0]);
    // Ambient light comes with the first only; the way to a point light with the others.
    expect([first, further].map(p => p.uniforms.some(u => u.name === 'unity_AmbientSky'))).toEqual([true, false]);
  });
  it('lets a shader write to what Unity sets, on a copy', () => {
    const p = run(shader('_Time.y *= 2; return _Time.y;'));
    expect(p.uniforms.map(u => [u.name, u.glsl])).toContainEqual(['_Time', 'w_h_Time']);
    expect(p.fragment).toContain('h_Time = w_h_Time;');
  });
  it('turns the depth over however it is read, and finds nothing outside of the picture', () => {
    expect(run(shader('return _CameraDepthTexture.Load(int3(i.p.xy, 0)).r;', { extra: 'TEXTURE2D(_CameraDepthTexture);' })).fragment).toMatch(/hz_depth\(hz_load\(h_CameraDepthTexture, .*vec4\(1\.0\)\)\)/);
  });
  it('names what it does not know instead of guessing', () => {
    expect(() => run(shader('return Mystery(1);'))).toThrow('Mystery');
    expect(() => run(shader('return nowhere;'))).toThrow('nowhere');
    expect(() => run(shader('return 1;', { extra: '#include "Own.hlsl"' }))).toThrow('Own.hlsl');
    expect(run(shader('return Half(i.c);', { extra: '#include "Own.hlsl"' }), [], new Map([['Own.hlsl', 'half4 Half(half4 a) { return a * 0.5; }']])).fragment).toContain('0.5');
  });
  it('goes by the target that the shader names', () => {
    const code = '\n#if SHADER_TARGET < 30\nreturn 0.25;\n#else\nreturn 0.75;\n#endif\n';
    expect(run(shader(code)).fragment).toContain('0.25'); expect(run(shader(code, { extra: '#pragma target 3.5' })).fragment).toContain('0.75');
  });
  it('knows the files of Unity itself, and says which may hold what is missing', () => {
    const extra = '#include "UnityStandardInput.cginc"';
    expect(run(shader('return FresnelTerm(0.04, 0.5).xyzz;', { extra })).fragment).toContain('FresnelTerm');
    expect(() => run(shader('return Mystery(1);', { extra }))).toThrow(/Mystery.*UnityStandardInput\.cginc/);
    expect(() => run(shader('return Mystery(1);', { extra: '#include "UnityCG.cginc"' }))).not.toThrow(/UnityCG/);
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

describe('Shaders written by hand', () => {
  const pass = (color: string, tags = '', extra = '') => `Pass { ${tags && `Tags { ${tags} }`} ${extra} HLSLPROGRAM
    #pragma vertex vert
    #pragma fragment frag
    float4 vert(float4 p : POSITION) : SV_POSITION { return p; }
    float4 frag() : SV_Target { return ${color}; }
    ENDHLSL }`;
  const whole = (...subs: string[]) => `Shader "T/T" { ${subs.join('\n')} }`;
  const drawn = (...subs: string[]) => translate(parseShader(whole(...subs)), []).passes.map(p => /0\.\d+/.exec(p.fragment.slice(p.fragment.indexOf('hfrag')))?.[0]);
  const mode = (m: string) => `"LightMode"="${m}"`;
  it('draws the passes that URP draws, in its order', () => {
    expect(drawn(`SubShader { ${pass('0.125', mode('UniversalForwardOnly'))} ${pass('0.25', mode('UniversalForward'))} ${pass('0.375', mode('UniversalForward'))} ${pass('0.5', mode('Mine'))} ${pass('0.625')} ${pass('0.75', mode('SRPDefaultUnlit'))} }`)).toEqual(['0.625', '0.25', '0.125']);
    expect(translate(parseShader(whole(`SubShader { ${pass('0.5', mode('Universal2D'))} }`)), []).notes.length).toBe(1);
    expect(drawn(`SubShader { GrabPass { "_Grab" } ${pass('0.5')} ${pass('0.25', mode('UniversalForward'))} }`)).toEqual(['0.25']);
    for (const m of ['ForwardBase', 'Always', 'Vertex']) expect(() => drawn(`SubShader { ${pass('0.5')} ${pass('0.25', mode(m))} }`), m).toThrow();
    expect(() => drawn(`SubShader { Tags { ${mode('ForwardBase')} } ${pass('0.5')} }`)).toThrow();
  });
  it('takes the SubShader that URP takes', () => {
    const sub = (color: string, tag: string) => `SubShader { ${tag && `Tags { "RenderPipeline"="${tag}" }`} ${pass(color)} }`;
    expect(drawn(sub('0.125', 'HDRenderPipeline'), sub('0.25', 'UniversalRenderPipeline'), sub('0.5', ''), sub('0.75', 'UniversalPipeline'))).toEqual(['0.5']);
    expect(drawn(sub('0.125', 'HDRenderPipeline'), sub('0.25', 'LightweightPipeline'))).toEqual(['0.125']);
  });
  it('reads a Category and what it hands down', () => {
    const s = parseShader(whole(`Category { Tags { "Queue"="Overlay" } Blend One One ZWrite Off Fog { Mode Off } SubShader { Cull Front ${pass('0.5', '', 'ZWrite On')} } }`));
    expect(s.queue).toBe(4000);
    expect(renderState(drawnPasses(s)[0], () => 0)).toMatchObject({ blend: [1, 1, 1, 1], cull: 1, zWrite: true });
  });
  it('lists the switches that no property has', () => {
    const s = parseShader(shader('return 1;', { props: '[Toggle(_A_ON)]_A("A", Float) = 0 [KeywordEnum(One, Two)]_K("K", Float) = 0', extra: '#pragma shader_feature_local _A_ON\n#pragma shader_feature_local _K_ONE _K_TWO\n#pragma shader_feature_local _FREE\n#pragma multi_compile_local _ X_1 X_2\n#pragma shader_feature Y_1 Y_2\n#pragma multi_compile_fog' }));
    expect(switches(s)).toEqual([{ names: ['_FREE'], blank: true }, { names: ['X_1', 'X_2'], blank: true }, { names: ['Y_1', 'Y_2'], blank: false }]);
  });
  it('lets a shader write to its globals', () => {
    const t = run(shader('_G *= 2; _H.x = 1; return _G * _H + _I;', { extra: 'float4 _G, _H, _I;' }));
    expect(t.fragment).toMatch(/uniform vec4 w_h_G;\s*vec4 h_G;/); expect(t.fragment).toContain('uniform vec4 h_I;');
    expect(t.uniforms.filter(u => u.kind === 'vector').map(u => u.glsl).sort()).toEqual(['h_I', 'w_h_G', 'w_h_H']);
  });
  it('keeps what goes into an "in out" parameter', () => {
    const f = run(shader('float4 c = i.c; Add(c); return c;', { extra: 'void Add(in out float4 c) { c.r += 1; } void Set(out float4 c) { c = 1; }' })).fragment;
    expect(f).toMatch(/hAdd_\d+\(inout vec4 hc\)/); expect(f).not.toMatch(/hc = vec4\(0/);
  });
  it('gives each particle a space of its own where Unity instances them', () => {
    const extra = '#pragma multi_compile_instancing\n#pragma instancing_options procedural:ParticleInstancingSetup', body = 'return float4(TransformWorldToObject(i.uv.xyz), 1);';
    const own = run(shader(body, { extra })), plain = run(shader(body, { extra: '#pragma multi_compile_instancing\n#pragma instancing_options renderinglayer' }));
    expect([own.instanced, plain.instanced]).toEqual([true, false]);
    expect(own.vertex).toContain('#define hunity_ObjectToWorld hz_object'); expect(own.vertex).toContain('v_hz_unobject = hz_unobject;');
    expect(own.fragment).toContain('flat in mat4 v_hz_unobject;'); expect(own.uniforms.some(u => /ObjectToWorld|WorldToObject/.test(u.name))).toBe(false);
    expect(plain.vertex + plain.fragment).not.toMatch(/#define hunity|v_hz_/);
  });
  it('finds includes by their name, but not those of Unity', () => {
    const own = new Map([['Core.hlsl', 'broken('], ['Tools.cg', 'float4 Tool() { return 0.375; }']]);
    expect(run(shader('return Tool();', { extra: '#include "../Some/Where/Tools.cg"' }), [], own).fragment).toContain('0.375');
  });
  it('has the keywords of the material, also after saving', () => {
    const e = makeEffect('E', [defaultSystem()]), m = e.systems[0].renderer.material;
    e.shaders = [{ name: 'Test/One', source: shader('\n#ifdef _FREE\nreturn 0.375;\n#else\nreturn 0.625;\n#endif\n', { extra: '#pragma shader_feature_local _FREE' }) }];
    Object.assign(m, { shader: 'Test/One', keywords: ['_FREE'] });
    useEffect(e);
    expect(shaderResult(m).ok!.passes[0].fragment).toContain('0.375');
    expect(parseEffect(JSON.stringify(e)).systems[0].renderer.material.keywords).toEqual(['_FREE']);
    const raw = JSON.parse(JSON.stringify(e)); raw.systems[0].renderer.material.keywords = ['_OK', 'not ok', 3, '_OK'];
    expect(parseEffect(JSON.stringify(raw)).systems[0].renderer.material.keywords).toEqual(['_OK']);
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
    expect(refuse('#version 300 es\n' + shaderResult(m).ok!.passes[0].fragment, 'no such thing')).toBe(true);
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

describe('What shaders include', () => {
  const HEAD = '#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"', use = (path: string) => shader('return one();', { extra: `#include "${path}"` });
  const effect = (shaders: EffectFile['shaders']) => { const s = defaultSystem('A'); s.renderer.material.shader = 'Test/One'; return parseEffect(JSON.stringify({ ...makeEffect('E', [s]), shaders })); };
  const said = (shaders: EffectFile['shaders']) => { const e = effect(shaders); useEffect(e); const r = shaderResult(e.systems[0].renderer.material); return r.error === undefined ? '' : reason(r); };
  it('goes along them, however the path is written', () => {
    const files = new Map([['A.hlsl', '#pragma once\n#include "..\\\\Deep\\\\B.cginc"\nfloat4 one() { return two(); }'], ['B.cginc', '#include "./A.hlsl"\nfloat4 two() { return 1; }']]);
    expect(run(use('Sub/A.hlsl'), [], files).fragment).toContain('hone');
    expect(HEAD).toContain('Core.hlsl');
  });
  it('tells a circle without a guard, and which way it goes', () => {
    const files = new Map([['A.hlsl', '#include "B.hlsl"'], ['B.hlsl', '#include "A.hlsl"']]);
    expect(() => run(use('A.hlsl'), [], files)).toThrow(/循環引用：(A\.hlsl → B\.hlsl → A\.hlsl|B\.hlsl → A\.hlsl → B\.hlsl)/);
  });
  it('tells what is missing, how deep, and where it was lost, without folders or sources', () => {
    const top = { name: 'Test/One', source: use('Some/Where/A.hlsl') }, a = (lost?: { path: string; why: 'missing' | 'unity' | 'unreadable' }[]) => ({ name: 'A.hlsl', source: 'float4 secret() { return 1; }\n#include "Private/Place/B.hlsl"', ...(lost ? { lost } : {}) });
    const all = [said([top, a([{ path: 'Private/Place/B.hlsl', why: 'missing' }])]), said([top, a([])]), said([top, a()]), said([top, a([{ path: 'Private/Place/B.hlsl', why: 'unity' }])]), said([top, a([{ path: 'Private/Place/B.hlsl', why: 'unreadable' }])])];
    ['Unity 專案裡就找不到', '匯出時漏掉了', '特效檔裡沒有它', 'Unity 自己的檔案', '打不開'].forEach((text, i) => { expect(all[i]).toContain(text); expect(all[i]).toContain('第 2 層：shader → A.hlsl → B.hlsl'); expect(all[i]).not.toMatch(/Private|Where|secret/); expect(all[i]).toContain('缺少檔案'); });
    expect(said([top])).toContain('第 1 層：shader → A.hlsl');
    expect(said([{ name: 'Test/One', source: use('Packages/com.unity.visualeffectgraph/X.hlsl') }])).toContain('Unity 自己的檔案');
  });
  it('takes many files, and says so where it stops', () => {
    const many = (n: number) => effect([{ name: 'Test/One', source: use('A.hlsl') }, ...Array.from({ length: n }, (_, i) => ({ name: `F${i}.hlsl`, source: '' }))]).shaders.length;
    expect(many(200)).toBe(201); expect(loadProblems()).toEqual([]);
    expect(many(1100)).toBe(1024); expect(loadProblems()[0]).toContain('1101');
  });
  it('tells whose limit it is', () => {
    expect(said([{ name: 'Test/One', source: '', kind: 'graph' }])).toMatch(/網頁還不支援.*Shader Graph/); expect(said([{ name: 'Test/One', source: '', kind: 'none' }])).toMatch(/網頁還不支援.*拿不到原始碼/);
    expect(said([{ name: 'Test/One', source: shader('return 1;').replace('Pass {', 'Pass { Tags { "LightMode"="ForwardBase" }') }])).toMatch(/URP 也不能用.*ForwardBase/);
    expect(said([{ name: 'Test/One', source: shader('return 1;').replace('vertex vert', 'vertex NotThere') }])).toMatch(/網頁還不支援.*找不到頂點函式 NotThere/);
  });
});

describe('Which side is seen', () => {
  const ask = (face: string, body = 'return face ? 1 : 0;') => run(shader('return 1;').replace('half4 frag(V i) : SV_Target { return 1; }', `half4 frag(V i, ${face}) : SV_Target { ${body} }`)).fragment;
  it('comes from one place for every way to ask, turned over with the winding order', () => {
    for (const f of ['bool face : SV_IsFrontFace', 'FRONT_FACE_TYPE face : FRONT_FACE_SEMANTIC']) expect(ask(f)).toMatch(/= hz_front;/);
    expect(ask('half face : VFACE', 'return face;')).toContain('hz_front ? 1.0 : -1.0');
    expect(ask('half face : VFACE', 'return IS_FRONT_VFACE(face > 0, 1, 0);')).toMatch(/#ifdef FLIP_SIDED\n#define hz_front \(!gl_FrontFacing\)\n#else\n#define hz_front gl_FrontFacing/);
  });
});

describe('Cube maps', () => {
  it('are read by a direction', () => {
    const t = run(shader('return _Sky.Sample(sampler_Sky, i.uv.xyz) + SAMPLE_TEXTURECUBE_LOD(_Sky, sampler_Sky, i.uv.xyz, 2) * _Sky_HDR.x;', { props: '_Sky ("Sky", Cube) = "white" {}', extra: 'TEXTURECUBE(_Sky); SAMPLER(sampler_Sky); float4 _Sky_HDR;' }));
    expect(t.fragment).toContain('uniform samplerCube h_Sky'); expect(t.fragment).toMatch(/texture\(h_Sky, \(?hi\.huv\)?\.xyz\)/); expect(t.fragment).toContain('textureLod(h_Sky'); expect(t.uniforms.find(u => u.name === '_Sky')?.kind).toBe('cube');
    const old = run(shader('return texCUBE(_Sky, i.uv.xyz) + texCUBElod(_Sky, i.uv);', { extra: 'samplerCUBE _Sky;' })).fragment;
    expect(old).toContain('samplerCube'); expect(old).toMatch(/textureLod\(h_Sky, .*\.xyz, .*\.w\)/);
  });
  it('are not taken for flat ones', () => { expect(() => run(shader('return tex2D(_Map, i.uv.xy) + f(_Map);', { extra: 'sampler2D _Map; float4 f(samplerCUBE s) { return texCUBE(s, 1); }' }))).toThrow('參數對不上'); });
  it('are six pictures in a row, by their reference', () => {
    const ref = 'data:image/png;filter=point;cube=1;base64,AAAA';
    expect(lookOf(ref)).toMatchObject({ cube: true, filter: 'Point' }); expect(withLook('data:image/png;base64,AAAA', { cube: true, filter: 'Point' })).toBe(ref); expect(IMAGE_REF.test(ref)).toBe(true);
  });
});
