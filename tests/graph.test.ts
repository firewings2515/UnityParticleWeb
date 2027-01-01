import { describe, expect, it } from 'vitest';
import { parseShader } from '../src/shader/shaderlab';
import { translate } from '../src/shader/translate';
import { keywords, propertyOf, setShaders, loaded } from '../src/shader/registry';
import { defaultSystem } from '../src/core/defaults';
import text from '../src/bench/shaders/Graph.shader?raw';

const pass = (source = text, on: string[] = []) => translate(parseShader(source), on).passes[0];
const lit = text.replace('GRAPH_KIND 0', 'GRAPH_KIND 1');
/** The bench's shader with another body of its surface function. */
const surface = (body: string, more = '') => text.replace(/SurfaceDescription SurfaceDescriptionFunction\([^)]*\)\s*\{[\s\S]*?return surface;\s*\}/, () => `${more}\nSurfaceDescription SurfaceDescriptionFunction(SurfaceDescriptionInputs IN) { SurfaceDescription surface = (SurfaceDescription)0; float4 Color = 1; ${body} surface.BaseColor = Color.rgb; surface.Alpha = 1; return surface; }`);

describe('the code that Unity writes for a Shader Graph', () => {
  it('gets its entry points, unlit and lit', () => {
    for (const s of [text, lit]) { const p = pass(s); expect(p.vertex).toContain('hVertexDescriptionFunction'); expect(p.fragment).toContain('SurfaceDescriptionFunction'); }
    expect(pass(lit).fragment).toContain('UniversalFragmentPBR'); expect(pass().fragment).not.toContain('UniversalFragmentPBR');
  });
  it('hands pictures through functions, with their numbers, and never keeps them in a struct', () => {
    const f = pass().fragment;
    expect(f).toMatch(/sampler2D hMap, vec4 hMap_size, vec4 hMap_st, vec4 hMap_hdr/);
    expect(f).not.toMatch(/struct hUnityTexture2D/);
  });
  it('keeps the sampler that was chosen, however many functions lie between', () => {
    const f = pass().fragment, inner = [...f.matchAll(/void (hSG_Inner_\d+\w*)\([^)]*\) \{([\s\S]*?)\n\}/g)];
    // One that clamps and one that does not.
    expect(inner.length).toBeGreaterThan(1);
    expect(inner.some(m => m[2].includes('hz_clamp('))).toBe(true); expect(inner.some(m => !m[2].includes('hz_clamp('))).toBe(true);
  });
  it('repeats where the sampler says so, whatever the picture does, and says what it leaves out', () => {
    expect(pass().fragment).toMatch(/= hz_again\(\w+, /);
    expect(pass(lit.replace(/HLSLPROGRAM/g, 'HLSLPROGRAM\n#define _CLEARCOAT 1')).notes.join()).toContain('Clear Coat'); expect(pass(lit).notes.join()).not.toContain('Clear Coat');
    expect(pass(surface('Color = float4(UnpackNormalRGB(IN.uv0), 1);')).fragment).toContain('UnpackNormalRGB');
  });
  it('follows a sampler through the function that chooses it', () => {
    const chosen = (name: string) => pass(surface('Color = SAMPLE_TEXTURE2D(_Base, Chosen(), IN.uv0.xy);', `SAMPLER(${name}); SamplerState Chosen() { return ${name}; }`)).fragment;
    expect(chosen('SamplerState_Linear_Mirror2')).toContain('hz_mirror('); expect(chosen('SamplerState_Linear_Mirror2')).not.toMatch(/Chosen/);
    expect(() => pass(surface('Color = SAMPLE_TEXTURE2D(_Base, Chosen(IN.uv0.x), IN.uv0.xy);', 'SAMPLER(sampler_A1); SAMPLER(sampler_B1); SamplerState Chosen(float x) { if (x > 0) return sampler_A1; return sampler_B1; }'))).toThrow('取樣器');
  });
  it('says so where a picture is of a kind that is missing here', () => {
    expect(() => pass(surface('Pick(UnityBuildTexture2DStruct(_Base), Color);', 'void Pick(UnityTexture3D t, out float4 c) { c = 1; }'))).toThrow();
    expect(() => pass(surface('UnityTexture2D t = UnityBuildTexture2DStruct(_Base); t = UnityBuildTexture2DStruct(_Node_Texture); Color = SAMPLE_TEXTURE2D(t.tex, t.samplerstate, IN.uv0.xy);'))).toThrow('重新指定貼圖');
  });
  it('knows cubes, gradients of colour spaces and what is asked of an object', () => {
    expect(pass(surface('UnityTextureCube c = UnityBuildTextureCubeStruct(_Around); Color = SAMPLE_TEXTURECUBE_LOD(c.tex, c.samplerstate, float3(0, 1, 0), 1.0);', 'TEXTURECUBE(_Around); SAMPLER(sampler_Around);')).fragment).toContain('samplerCube');
    expect(pass(surface('Color.rgb = SHADERGRAPH_OBJECT_POSITION + SHADERGRAPH_MAIN_LIGHT_DIRECTION() + SHADERGRAPH_AMBIENT_SKY.rgb; Color = LinearToSRGB(Color);')).fragment).toContain('SurfaceDescriptionFunction');
  });
  it('cuts out only with the keyword', () => { expect(pass(text, ['_ALPHATEST_ON']).fragment).toContain('AlphaDiscard'); expect(pass().fragment).not.toContain('AlphaDiscard'); });
  it('works out the blending of a new material from its surface, and leaves one alone that has its own', () => {
    const props = '_Surface ("", Float) = 1 _Blend ("", Float) = 2 _AlphaClip ("", Float) = 1 _SrcBlend ("", Float) = 1 _DstBlend ("", Float) = 0 _ZWrite ("", Float) = 1 _QueueControl ("", Float) = -1';
    setShaders([{ name: 'UPW/Bench/Graph', source: text.replace('_Base ("Base", 2D)', () => props + '\n_Base ("Base", 2D)') }]);
    const m = { ...defaultSystem().renderer.material, shader: 'UPW/Bench/Graph', properties: [], keywords: [] as string[] }, at = (x: typeof m, n: string) => propertyOf(x, loaded(m.shader)!.shader!.props.find(p => p.name === n)!).value[0];
    expect(['_SrcBlend', '_DstBlend', '_ZWrite'].map(n => at(m, n))).toEqual([5, 1, 0]); expect(keywords(m)).toEqual(['_SURFACE_TYPE_TRANSPARENT', '_ALPHATEST_ON']);
    const own = { ...m, properties: [{ name: '_SrcBlend', value: [1], texture: '', linear: false }] } as unknown as typeof m;
    expect(['_SrcBlend', '_DstBlend', '_ZWrite'].map(n => at(own, n))).toEqual([1, 0, 1]); expect(keywords(own)).toEqual([]);
  });
});
