// What the shaders that Unity writes for a Shader Graph ask for besides the usual: the names are Unity's, the code is written for this project.
// Nodes are functions within the shader itself; all that is missing there is how the graph gets its inputs, and what becomes of its outputs.

export const GRAPH_DEFINES = `
UNITY_TEXTURE_STREAMING_DEBUG_VARS
UNITY_TEXTURE_STREAMING_DEBUG_VARS_FOR_TEX(name)
SAMPLER_CMP(name) SamplerState name
UnityBuildSamplerStateStruct(n) UnityBuildSamplerStateStructInternal(n)
UnityBuildTexture2DStruct(n) UnityBuildTexture2DStructInternal(n, sampler##n, n##_TexelSize, n##_ST, float4(0, 0, 0, 0))
UnityBuildTexture2DStructNoScale(n) UnityBuildTexture2DStructInternal(n, sampler##n, n##_TexelSize, float4(1, 1, 0, 0), float4(0, 0, 0, 0))
UnityBuildTexture2DStructNoTexelSize(n) UnityBuildTexture2DStructInternal(n, sampler##n, float4(1, 1, 1, 1), n##_ST, float4(0, 0, 0, 0))
UnityBuildTexture2DStructNoScaleNoTexelSize(n) UnityBuildTexture2DStructInternal(n, sampler##n, float4(1, 1, 1, 1), float4(1, 1, 0, 0), float4(0, 0, 0, 0))
UnityBuildTextureCubeStruct(n) UnityBuildTextureCubeStructInternal(n, sampler##n, float4(0, 0, 0, 0))
SHADERGRAPH_BAKED_GI(p, n, screen, uv, moving, scaled) SampleSH(n)
SHADERGRAPH_REFLECTION_PROBE(view, n, lod) unity_SpecCube0.SampleLevel(samplerunity_SpecCube0, reflect(-(view), n), lod).rgb
SHADERGRAPH_FOG(p, c, d) Hz_GraphFog(c, d)
SHADERGRAPH_AMBIENT_SKY unity_AmbientSky
SHADERGRAPH_AMBIENT_EQUATOR unity_AmbientEquator
SHADERGRAPH_AMBIENT_GROUND unity_AmbientGround
SHADERGRAPH_OBJECT_POSITION GetAbsolutePositionWS(UNITY_MATRIX_M._m03_m13_m23)
SHADERGRAPH_MAIN_LIGHT_DIRECTION() (-_MainLightPosition.xyz)
`.trim().split('\n');

/** The noise of Shader Graph: a hash of whole numbers, the same on every graphics card. One set of functions for each kind of number asked for. */
const hashed = (name: string, from: number, to: number, body: string) => { const v = `uint${from}`, o = to > 1 ? `uint${to}` : 'uint', out = to > 1 ? `float${to}` : 'float'; return `
void Hash_Tchou_${name}_uint(${v} v, out ${o} o) { ${body} }
${['float', 'half'].map(k => `void Hash_Tchou_${name}_${k}(float${from} i, out ${out} o) { ${o} r; Hash_Tchou_${name}_uint((${v})(int${from})round(i), r); o = (r >> 8) * (1.0 / 16777215.0); }`).join('\n')}`; };
const TWO = 'v.y ^= 1103515245u; v.x += v.y; v.x *= v.y; v.x ^= v.x >> 5u; v.x *= 668265261u;', THREE = 'v.x ^= 1103515245u; v.y ^= v.x + v.z; v.y *= 134775813u; v.z += v.x ^ v.y; v.y += v.x ^ v.z; v.x += v.y * v.z; v.x *= 668265261u;';
const HASHES = [hashed('2_1', 2, 1, `${TWO} o = v.x;`), hashed('2_2', 2, 2, `${TWO} v.y ^= v.x << 3u; o = v;`), hashed('2_3', 2, 3, `${TWO} v.y ^= v.x << 3u; o = uint3(v.x, v.y, v.x ^ (v.y << 5u));`), hashed('3_1', 3, 1, `${THREE} o = v.x;`), hashed('3_3', 3, 3, `${THREE} v.z ^= v.x << 3u; v.y += v.z << 3u; o = v;`),
  ...['float', 'half'].map(k => `
void Hash_LegacySine_2_1_${k}(float2 i, out float o) { o = frac(sin(dot(i, float2(12.9898, 78.233))) * 43758.5453); }
void Hash_BetterSine_2_1_${k}(float2 i, out float o) { o = frac(sin(dot(i, float2(0.0129898, 0.078233))) * 43758.5453); }
void Hash_LegacySine_2_2_${k}(float2 i, out float2 o) { o = frac(sin(float2(dot(i, float2(15.27, 99.41)), dot(i, float2(47.63, 89.98))))); }
void Hash_LegacyMod_2_1_${k}(float2 i, out float o) { i = i % 289.0; float x = (34.0 * i.x + 1.0) * i.x % 289.0 + i.y; x = (34.0 * x + 1.0) * x % 289.0; o = frac(x / 41.0) * 2.0 - 1.0; }`)].join('\n');

/** Read together with the library. */
export const GRAPH_LIBRARY = /* hlsl */ `
void Hz_GraphFog(out float4 c, out float d) { c = unity_FogColor; d = 0.0; }
float4 DecodeHDRSample(float4 c, float4 how) { return float4(how.x * PositivePow(how.w * (c.a - 1.0) + 1.0, how.y) * c.rgb, 1.0); }
float4 LinearToSRGB(float4 c) { return float4(LinearToSRGB(c.rgb), c.a); }
float4 SRGBToLinear(float4 c) { return float4(SRGBToLinear(c.rgb), c.a); }
// Oklab, the colour space by Björn Ottosson: gradients in the mode Perceptual Blend are mixed there.
float3 LinearToOklab(float3 c) {
  float3 k = pow(float3(dot(c, float3(0.4122214708, 0.5363325363, 0.0514459929)), dot(c, float3(0.2119034982, 0.6806995451, 0.1073969566)), dot(c, float3(0.0883024619, 0.2817188376, 0.6299787005))), 0.333333);
  return float3(dot(k, float3(0.2104542553, 0.7936177850, -0.0040720468)), dot(k, float3(1.9779984951, -2.4285922050, 0.4505937099)), dot(k, float3(0.0259040371, 0.7827717662, -0.8086757660)));
}
float3 OklabToLinear(float3 c) {
  float3 k = c.x + float3(dot(c.yz, float2(0.3963377774, 0.2158037573)), -dot(c.yz, float2(0.1055613458, 0.0638541728)), -dot(c.yz, float2(0.0894841775, 1.2914855480))); k = k * k * k;
  return float3(dot(k, float3(4.0767416621, -3.3077115913, 0.2309699292)), dot(k, float3(-1.2684380046, 2.6097574011, -0.3413193965)), dot(k, float3(-0.0041960863, -0.7034186147, 1.7076147010)));
}
float IorToFresnel0(float to, float from) { float r = (to - from) / (to + from); return r * r; }
float IorToFresnel0(float to) { return IorToFresnel0(to, 1.0); }
float F_Transm_Schlick(float f0, float u) { return (1.0 - f0) * (1.0 - pow(max(1.0 - u, 0.0), 5.0)); }
float3 F_Transm_Schlick(float3 f0, float u) { return (1.0 - f0) * (1.0 - pow(max(1.0 - u, 0.0), 5.0)); }
float F_FresnelDielectric(float ior, float u) {
  float g = sqrt(ior * ior + u * u - 1.0), a = (g - u) / (g + u), b = ((g + u) * u - 1.0) / ((g - u) * u + 1.0);
  return saturate(0.5 * a * a * (1.0 + b * b));
}
float Remap01(float x, float k, float start) { return saturate(x * k - start); }
float Remap10(float x, float k, float end) { return saturate(end - x * k); }
int GetPerObjectLightIndex(uint i) { return 0; }
Light GetAdditionalPerObjectLight(int i, float3 p) { return (Light)0; }
float AdditionalLightRealtimeShadow(int i, float3 p, float3 to) { return 1.0; }
float3 SampleAdditionalLightCookie(int i, float3 p) { return 1.0; }
float LinearEyeDepth(float3 p, float4x4 view) { return abs(mul(view, float4(p, 1.0)).z); }
float Eps_float() { return 5.960464478e-8; }
float Min_float() { return 1.175494351e-38; }
float Eps_half() { return 9.765625e-4; }
float Min_half() { return 6.103515625e-5; }
float SafePositivePow_float(float a, float b) { return SafePositivePow(a, b); }
float SafePositivePow_half(float a, float b) { return pow(max(abs(a), 9.765625e-4), b); }
float2 SafePositivePow_float(float2 a, float2 b) { return SafePositivePow(a, b); }
float2 SafePositivePow_half(float2 a, float2 b) { return pow(max(abs(a), 9.765625e-4), b); }
float3 SafePositivePow_float(float3 a, float3 b) { return SafePositivePow(a, b); }
float3 SafePositivePow_half(float3 a, float3 b) { return pow(max(abs(a), 9.765625e-4), b); }
float4 SafePositivePow_float(float4 a, float4 b) { return SafePositivePow(a, b); }
float4 SafePositivePow_half(float4 a, float4 b) { return pow(max(abs(a), 9.765625e-4), b); }
float2 ParallaxMappingChannel(Texture2D t, SamplerState s, float3 view, float a, float2 uv, int channel) { return ParallaxOffset1Step(t.Sample(s, uv)[channel], a, view); }
float2 ParallaxMapping(Texture2D t, SamplerState s, float3 view, float a, float2 uv) { return ParallaxOffset1Step(t.Sample(s, uv).g, a, view); }
${HASHES}
`;

/** Which pass it is, by number; and that inputs of the fragment shader are wanted, such as the side that is seen. */
const PASSES = ['FORWARD', 'GBUFFER', 'DEPTHONLY', 'SHADOWCASTER', 'META', '2D', 'UNLIT', 'SPRITELIT', 'SPRITENORMAL', 'SPRITEFORWARD', 'SPRITEUNLIT', 'DEPTHNORMALSONLY'].map((n, i) => `#define SHADERPASS_${n} (${i})`).join('\n') + `
#ifndef SHADER_STAGE_FRAGMENT
#define SHADER_STAGE_FRAGMENT 1
#endif
`;

const VARYINGS = /* hlsl */ `
Varyings BuildVaryings(Attributes a) {
  Varyings o = (Varyings)0;
#ifdef FEATURES_GRAPH_VERTEX
  VertexDescription d = VertexDescriptionFunction(BuildVertexDescriptionInputs(a));
#ifdef CUSTOMINTERPOLATOR_VARYPASSTHROUGH_FUNC
  CustomInterpolatorPassThroughFunc(o, d);
#endif
  a.positionOS = d.Position;
#if defined(ATTRIBUTES_NEED_NORMAL) && defined(FEATURES_GRAPH_VERTEX_NORMAL_OUTPUT)
  a.normalOS = d.Normal;
#endif
#if defined(ATTRIBUTES_NEED_TANGENT) && defined(FEATURES_GRAPH_VERTEX_TANGENT_OUTPUT)
  a.tangentOS.xyz = d.Tangent.xyz;
#endif
#endif
  float3 place = TransformObjectToWorld(a.positionOS);
  o.positionCS = TransformWorldToHClip(place);
#ifdef VARYINGS_NEED_POSITION_WS
  o.positionWS = place;
#endif
#ifdef VARYINGS_NEED_NORMAL_WS
  o.normalWS = TransformObjectToWorldNormal(a.normalOS);
#endif
#ifdef VARYINGS_NEED_TANGENT_WS
  o.tangentWS = float4(TransformObjectToWorldDir(a.tangentOS.xyz), a.tangentOS.w);
#endif
${[0, 1, 2, 3, 4, 5, 6, 7].map(n => `#ifdef VARYINGS_NEED_TEXCOORD${n}\n  o.texCoord${n} = a.uv${n};\n#endif`).join('\n')}
#ifdef VARYINGS_NEED_COLOR
  o.color = a.color;
#endif
#ifdef VARYINGS_NEED_SCREENPOSITION
  o.screenPosition = ComputeScreenPos(o.positionCS, _ProjectionParams.x);
#endif
  return o;
}
`;

const START = /* hlsl */ `
PackedVaryings vert(Attributes a) { return PackVaryings(BuildVaryings(a)); }
float Hz_GraphAlpha(SurfaceDescription s) {
#if defined(_ALPHATEST_ON)
  return AlphaDiscard(s.Alpha, s.AlphaClipThreshold);
#elif defined(_SURFACE_TYPE_TRANSPARENT)
  return s.Alpha;
#else
  return 1.0;
#endif
}
float Hz_GraphShown(float a) {
#ifdef _SURFACE_TYPE_TRANSPARENT
  return a;
#else
  return 1.0;
#endif
}
`;
const UNLIT = /* hlsl */ `${START}
float4 frag(PackedVaryings packed) : SV_Target0 {
  SurfaceDescription s = SurfaceDescriptionFunction(BuildSurfaceDescriptionInputs(UnpackVaryings(packed)));
  float a = Hz_GraphAlpha(s);
  return float4(AlphaModulate(s.BaseColor, a), Hz_GraphShown(a));
}
`;
const LIT = /* hlsl */ `${START}
float4 frag(PackedVaryings packed) : SV_Target0 {
  Varyings v = UnpackVaryings(packed);
  SurfaceDescription s = SurfaceDescriptionFunction(BuildSurfaceDescriptionInputs(v));
  float a = saturate(Hz_GraphAlpha(s));
  SurfaceData o = (SurfaceData)0;
  o.albedo = AlphaModulate(s.BaseColor, a); o.smoothness = saturate(s.Smoothness); o.occlusion = s.Occlusion; o.emission = s.Emission; o.alpha = a;
#ifdef _SPECULAR_SETUP
  o.specular = s.Specular; o.metallic = 1.0;
#else
  o.metallic = saturate(s.Metallic);
#endif
  InputData i = (InputData)0;
  i.positionWS = v.positionWS; i.viewDirectionWS = GetWorldSpaceNormalizeViewDir(v.positionWS);
  float3 n = v.normalWS;
#ifdef _NORMALMAP
#if defined(_NORMAL_DROPOFF_OS)
  n = TransformObjectToWorldNormal(s.NormalOS);
#elif defined(_NORMAL_DROPOFF_WS)
  n = s.NormalWS;
#else
  n = mul(s.NormalTS, float3x3(v.tangentWS.xyz, cross(v.normalWS, v.tangentWS.xyz) * ((v.tangentWS.w > 0.0 ? 1.0 : -1.0) * GetOddNegativeScale()), v.normalWS));
#endif
#endif
  i.normalWS = SafeNormalize(n);
  i.bakedGI = SampleSH(i.normalWS);
  return float4(UniversalFragmentPBR(i, o).rgb, Hz_GraphShown(a));
}
`;

/** Parallax occlusion mapping: along the view into a field of heights by even steps, then closer by the secant. Every use is a function of its own, for which macros say how heights are read. */
const DEEP = /* hlsl */ `
#ifndef POM_USER_DATA_PARAMETERS
#define POM_USER_DATA_PARAMETERS
#endif
#ifndef POM_USER_DATA_ARGUMENTS
#define POM_USER_DATA_ARGUMENTS
#endif
#ifndef HZ_JOIN
#define HZ_JOIN2(a, b) a##b
#define HZ_JOIN(a, b) HZ_JOIN2(a, b)
#endif
#ifndef POM_NAME_ID
#define POM_NAME_ID
#endif
float2 HZ_JOIN(ParallaxOcclusionMapping, POM_NAME_ID)(float lod, float fade, int steps, float3 view, PerPixelHeightDisplacementParam at, out float height POM_USER_DATA_PARAMETERS) {
  float down = 1.0 / (float)steps; float2 whole = view.xy / -view.z, shift = 0.0; float ray = 1.0 - down;
  float before = ComputePerPixelHeightDisplacement(shift, lod, at POM_USER_DATA_ARGUMENTS); shift += whole * down;
  height = ComputePerPixelHeightDisplacement(shift, lod, at POM_USER_DATA_ARGUMENTS);
  for (int i = 0; i < steps; i++) {
    if (height > ray) break;
    before = height; ray -= down; shift += whole * down;
    height = ComputePerPixelHeightDisplacement(shift, lod, at POM_USER_DATA_ARGUMENTS);
  }
  float high = ray + down, low = ray, over = high - before, under = low - height;
  for (int k = 0; k < 3; k++) {
    float meet = (high * under - low * over) / (under - over);
    shift = (1.0 - meet) * whole;
    height = ComputePerPixelHeightDisplacement(shift, lod, at POM_USER_DATA_ARGUMENTS);
    float miss = meet - height;
    if (abs(miss) <= 0.01) break;
    if (miss < 0.0) { under = miss; low = meet; } else { over = miss; high = meet; }
  }
  return shift * (1.0 - saturate(lod - fade));
}
`;

const HOME = 'Packages/com.unity.render-pipelines.universal/Editor/ShaderGraph/Includes/';
/** Files that Unity's generator refers to, by their whole path. */
export const GRAPH_FILES = new Map([[`${HOME}ShaderPass.hlsl`, PASSES], [`${HOME}Varyings.hlsl`, VARYINGS], [`${HOME}UnlitPass.hlsl`, UNLIT], [`${HOME}PBRForwardPass.hlsl`, LIT], ['Packages/com.unity.render-pipelines.core/ShaderLibrary/PerPixelDisplacement.hlsl', DEEP]]);
