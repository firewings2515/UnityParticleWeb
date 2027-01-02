// What Unity and URP offer to every shader: the names are theirs, for compatibility; what they do is written for this
// project, for a camera and a scene as the web page has them (no fog, no shadows, one directional light, flat ambient light).

export const DEFINES = `
UNITY_VERSION 60000300
SHADER_API_D3D11 1
SHADER_TARGET 45
UNITY_REVERSED_Z 1
UNITY_UV_STARTS_AT_TOP 1
UNITY_NEAR_CLIP_VALUE 1.0
UNITY_RAW_FAR_CLIP_VALUE 0.0
UNITY_COLORSPACE_GAMMA_OFF 1
UNIVERSAL_PIPELINE_CORE_INCLUDED 1
REQUIRE_DEPTH_TEXTURE 1
CBUFFER_START(name) cbuffer name {
CBUFFER_END };
UNITY_INSTANCING_BUFFER_START(name)
UNITY_INSTANCING_BUFFER_END(name)
UNITY_INSTANCING_CBUFFER_START(name)
UNITY_INSTANCING_CBUFFER_END
UNITY_DEFINE_INSTANCED_PROP(type, name) type name;
UNITY_ACCESS_INSTANCED_PROP(buffer, name) name
UNITY_VERTEX_INPUT_INSTANCE_ID
UNITY_VERTEX_OUTPUT_STEREO
UNITY_SETUP_INSTANCE_ID(v)
UNITY_TRANSFER_INSTANCE_ID(a, b)
UNITY_INITIALIZE_OUTPUT(type, name) name = (type)0;
UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o)
UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(i)
UNITY_BRANCH
UNITY_FLATTEN
UNITY_UNROLL
UNITY_UNROLLX(n)
UNITY_LOOP
ZERO_INITIALIZE(type, name) name = (type)0
TEXTURE2D(name) Texture2D name
TEXTURE2D_X(name) Texture2D name
TEXTURE2D_FLOAT(name) Texture2D name
TEXTURE2D_HALF(name) Texture2D name
TEXTURE2D_X_FLOAT(name) Texture2D name
SAMPLER(name) SamplerState name
TEXTURE2D_PARAM(t, s) Texture2D t, SamplerState s
TEXTURE2D_ARGS(t, s) t, s
SAMPLE_TEXTURE2D(t, s, uv) t.Sample(s, uv)
SAMPLE_TEXTURE2D_X(t, s, uv) t.Sample(s, uv)
SAMPLE_TEXTURE2D_LOD(t, s, uv, lod) t.SampleLevel(s, uv, lod)
SAMPLE_TEXTURE2D_X_LOD(t, s, uv, lod) t.SampleLevel(s, uv, lod)
SAMPLE_TEXTURE2D_BIAS(t, s, uv, bias) t.SampleBias(s, uv, bias)
SAMPLE_TEXTURE2D_GRAD(t, s, uv, x, y) t.SampleGrad(s, uv, x, y)
SAMPLE_DEPTH_TEXTURE(t, s, uv) t.Sample(s, uv).r
SAMPLE_DEPTH_TEXTURE_LOD(t, s, uv, lod) t.SampleLevel(s, uv, lod).r
LOAD_TEXTURE2D(t, p) t.Load(int3(p, 0))
LOAD_TEXTURE2D_LOD(t, p, lod) t.Load(int3(p, lod))
UNITY_DECLARE_TEX2D(name) Texture2D name; SamplerState sampler##name
UNITY_DECLARE_TEX2D_NOSAMPLER(name) Texture2D name
UNITY_SAMPLE_TEX2D(name, uv) name.Sample(sampler##name, uv)
UNITY_SAMPLE_TEX2D_SAMPLER(name, s, uv) name.Sample(sampler##s, uv)
UNITY_DECLARE_DEPTH_TEXTURE(name) sampler2D name
UNITY_DECLARE_SCREENSPACE_TEXTURE(name) sampler2D name;
TRANSFORM_TEX(uv, name) ((uv).xy * name##_ST.xy + name##_ST.zw)
TEXTURE2D_ARRAY(name) Texture2DArray name
TEXTURE2D_ARRAY_FLOAT(name) Texture2DArray name
TEXTURE3D(name) Texture3D name
TEXTURE3D_FLOAT(name) Texture3D name
TEXTURECUBE(name) TextureCube name
TEXTURECUBE_FLOAT(name) TextureCube name
TEXTURECUBE_HALF(name) TextureCube name
SAMPLE_TEXTURECUBE_BIAS(t, s, uv, bias) t.SampleBias(s, uv, bias)
UNITY_DECLARE_TEXCUBE(name) TextureCube name; SamplerState sampler##name
UNITY_DECLARE_TEXCUBE_NOSAMPLER(name) TextureCube name
UNITY_ARGS_TEXCUBE(name) TextureCube name, SamplerState sampler##name
UNITY_PASS_TEXCUBE(name) name, sampler##name
UNITY_SAMPLE_TEXCUBE(name, uv) name.Sample(sampler##name, uv)
UNITY_SAMPLE_TEXCUBE_LOD(name, uv, lod) name.SampleLevel(sampler##name, uv, lod)
UNITY_SAMPLE_TEXCUBE_SAMPLER(name, other, uv) name.Sample(sampler##other, uv)
UNITY_SAMPLE_TEXCUBE_SAMPLER_LOD(name, other, uv, lod) name.SampleLevel(sampler##other, uv, lod)
UNITY_PASS_TEXCUBE_SAMPLER(name, other) name, sampler##other
TEXTURE2D_ARRAY_PARAM(t, s) Texture2DArray t, SamplerState s
TEXTURE3D_PARAM(t, s) Texture3D t, SamplerState s
TEXTURECUBE_PARAM(t, s) TextureCube t, SamplerState s
TEXTURE2D_ARRAY_ARGS(t, s) t, s
TEXTURE3D_ARGS(t, s) t, s
TEXTURECUBE_ARGS(t, s) t, s
SAMPLE_TEXTURE2D_ARRAY(t, s, uv, i) t.Sample(s, float3(uv, i))
SAMPLE_TEXTURE2D_ARRAY_LOD(t, s, uv, i, lod) t.SampleLevel(s, float3(uv, i), lod)
SAMPLE_TEXTURE3D(t, s, uv) t.Sample(s, uv)
SAMPLE_TEXTURE3D_LOD(t, s, uv, lod) t.SampleLevel(s, uv, lod)
SAMPLE_TEXTURECUBE(t, s, uv) t.Sample(s, uv)
SAMPLE_TEXTURECUBE_LOD(t, s, uv, lod) t.SampleLevel(s, uv, lod)
UnityStereoTransformScreenSpaceTex(uv) uv
UNITY_VPOS_TYPE float4
FRONT_FACE_TYPE bool
FRONT_FACE_SEMANTIC SV_IsFrontFace
IS_FRONT_VFACE(v, front, back) ((v) ? (front) : (back))
DECLARE_LIGHTMAP_OR_SH(lm, sh, n) float3 sh : TEXCOORD##n
OUTPUT_LIGHTMAP_UV(uv, st, o)
OUTPUT_SH(n, o) o.xyz = SampleSH(n)
OUTPUT_SH4(p, n, v, o, q) o.xyz = SampleSH(n)
SAMPLE_GI(lm, sh, n) SampleSH(n)
SAMPLE_SHADOWMASK(uv) float4(1, 1, 1, 1)
LIGHT_LOOP_BEGIN(n) for (uint lightIndex = 0; lightIndex < n; ++lightIndex) {
LIGHT_LOOP_END }
SHADERGRAPH_SAMPLE_SCENE_DEPTH(uv) SampleSceneDepth(uv)
SHADERGRAPH_SAMPLE_SCENE_COLOR(uv) SampleSceneColor(uv)
UNITY_SAMPLE_DEPTH(v) (v).r
UNITY_PROJ_COORD(v) v
COMPUTE_EYEDEPTH(o) o = -TransformWorldToView(TransformObjectToWorld(v.vertex.xyz)).z
UNITY_FOG_COORDS(n)
UNITY_TRANSFER_FOG(o, p)
UNITY_APPLY_FOG(f, c)
UNITY_APPLY_FOG_COLOR(f, c, k)
UNITY_MATRIX_M unity_ObjectToWorld
UNITY_MATRIX_I_M unity_WorldToObject
UNITY_MATRIX_MVP UNITY_MATRIX_VP
UNITY_MATRIX_MV UNITY_MATRIX_V
UNITY_MATRIX_T_MV transpose(UNITY_MATRIX_MV)
UNITY_MATRIX_IT_MV transpose(UNITY_MATRIX_I_V)
UNITY_LIGHTMODEL_AMBIENT float4(0, 0, 0, 0)
unity_MatrixVP UNITY_MATRIX_VP
unity_MatrixV UNITY_MATRIX_V
_Object2World unity_ObjectToWorld
_World2Object unity_WorldToObject
PI 3.14159265359
TWO_PI 6.28318530718
HALF_PI 1.57079632679
INV_PI 0.31830988618
UNITY_PI 3.14159265359
UNITY_TWO_PI 6.28318530718
UNITY_HALF_PI 1.57079632679
UNITY_INV_PI 0.31830988618
FLT_EPS 5.960464478e-8
FLT_MIN 1.175494351e-38
FLT_MAX 3.402823466e+38
HALF_MIN 6.103515625e-5
HALF_MAX 65504.0
`.trim().split('\n');

/** With GPU instancing every particle has a space of its own, as a mesh has. */
export const INSTANCED = `
HZ_INSTANCED 1
UNITY_MATRIX_MVP mul(UNITY_MATRIX_VP, unity_ObjectToWorld)
UNITY_MATRIX_MV mul(UNITY_MATRIX_V, unity_ObjectToWorld)
UNITY_MATRIX_IT_MV transpose(mul(unity_WorldToObject, UNITY_MATRIX_I_V))
`.trim().split('\n');

export const LIBRARY = /* hlsl */ `
float4 _Time, _SinTime, _CosTime, unity_DeltaTime, _TimeParameters, _LastTimeParameters;
float3 _WorldSpaceCameraPos;
float4 _ProjectionParams, _ScreenParams, _ScaledScreenParams, _ZBufferParams, unity_OrthoParams;
float4x4 UNITY_MATRIX_V, UNITY_MATRIX_P, UNITY_MATRIX_VP, UNITY_MATRIX_I_V, UNITY_MATRIX_I_P, UNITY_MATRIX_I_VP;
#ifdef HZ_INSTANCED
float4x4 unity_ObjectToWorld, unity_WorldToObject;
#else
static const float4x4 unity_ObjectToWorld = { 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1 };
static const float4x4 unity_WorldToObject = { 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1 };
#endif
float4 unity_WorldTransformParams;
float4x4 unity_CameraProjection, unity_CameraInvProjection, unity_CameraToWorld, unity_WorldToCamera;
static const float4 unity_FogColor = { 0.2140411, 0.2140411, 0.2140411, 1 };
static const float4 unity_FogParams = { 0, 0, 0, 0 };
float4 _MainLightPosition, _MainLightColor, unity_AmbientSky, unity_AmbientEquator, unity_AmbientGround, _GlossyEnvironmentColor;
float4 unity_SHAr, unity_SHAg, unity_SHAb, unity_SHBr, unity_SHBg, unity_SHBb, unity_SHC;
TextureCube unity_SpecCube0, unity_SpecCube1, _GlossyEnvironmentCubeMap; SamplerState samplerunity_SpecCube0, samplerunity_SpecCube1, sampler_GlossyEnvironmentCubeMap;
// Their brightness is undone already.
static const float4 unity_SpecCube0_HDR = { 1, 1, 0, 0 }, unity_SpecCube1_HDR = { 1, 1, 0, 0 }, _GlossyEnvironmentCubeMap_HDR = { 1, 1, 0, 0 };
sampler2D _CameraDepthTexture, _CameraOpaqueTexture;

struct appdata_base { float4 vertex : POSITION; float3 normal : NORMAL; float4 texcoord : TEXCOORD0; };
struct appdata_full { float4 vertex : POSITION; float4 tangent : TANGENT; float3 normal : NORMAL; float4 texcoord : TEXCOORD0; float4 texcoord1 : TEXCOORD1; float4 texcoord2 : TEXCOORD2; float4 texcoord3 : TEXCOORD3; float4 color : COLOR; };
struct VertexPositionInputs { float3 positionWS; float3 positionVS; float4 positionCS; float4 positionNDC; };
struct VertexNormalInputs { float3 tangentWS; float3 bitangentWS; float3 normalWS; };
struct InputData { float3 positionWS; float4 positionCS; float3 normalWS; float3 viewDirectionWS; float4 shadowCoord; float fogCoord; float3 vertexLighting; float3 bakedGI; float2 normalizedScreenSpaceUV; float4 shadowMask; float3x3 tangentToWorld; };
struct SurfaceData { float3 albedo; float3 specular; float metallic; float smoothness; float3 normalTS; float3 emission; float occlusion; float alpha; float clearCoatMask; float clearCoatSmoothness; };
struct Gradient { int type; int colorsLength; int alphasLength; float4 colors[8]; float2 alphas[8]; };
struct Light { float3 direction; float3 color; float distanceAttenuation; float shadowAttenuation; uint layerMask; };

Gradient NewGradient(int type, int colorsLength, int alphasLength, float4 c0, float4 c1, float4 c2, float4 c3, float4 c4, float4 c5, float4 c6, float4 c7, float2 a0, float2 a1, float2 a2, float2 a3, float2 a4, float2 a5, float2 a6, float2 a7) {
  Gradient g; g.type = type; g.colorsLength = colorsLength; g.alphasLength = alphasLength;
  g.colors[0] = c0; g.colors[1] = c1; g.colors[2] = c2; g.colors[3] = c3; g.colors[4] = c4; g.colors[5] = c5; g.colors[6] = c6; g.colors[7] = c7;
  g.alphas[0] = a0; g.alphas[1] = a1; g.alphas[2] = a2; g.alphas[3] = a3; g.alphas[4] = a4; g.alphas[5] = a5; g.alphas[6] = a6; g.alphas[7] = a7;
  return g;
}
float4x4 GetObjectToWorldMatrix() { return unity_ObjectToWorld; }
float4x4 GetWorldToObjectMatrix() { return unity_WorldToObject; }
float4x4 GetWorldToViewMatrix() { return UNITY_MATRIX_V; }
float4x4 GetWorldToHClipMatrix() { return UNITY_MATRIX_VP; }
float4x4 GetViewToHClipMatrix() { return UNITY_MATRIX_P; }
float3 GetAbsolutePositionWS(float3 p) { return p; }
float3 GetCameraRelativePositionWS(float3 p) { return p; }
float GetOddNegativeScale() { return unity_WorldTransformParams.w; }

#ifdef HZ_INSTANCED
float3 TransformObjectToWorld(float3 p) { return mul(unity_ObjectToWorld, float4(p, 1.0)).xyz; }
float3 TransformWorldToObject(float3 p) { return mul(unity_WorldToObject, float4(p, 1.0)).xyz; }
float3 hzDir(float3 d) { return mul((float3x3)unity_ObjectToWorld, d); }
float3 hzDirBack(float3 d) { return mul((float3x3)unity_WorldToObject, d); }
float3 hzNormal(float3 n) { return mul(n, (float3x3)unity_WorldToObject); }
float3 hzNormalBack(float3 n) { return mul(n, (float3x3)unity_ObjectToWorld); }
#else
// The vertices of particles arrive in the world already.
float3 TransformObjectToWorld(float3 p) { return p; }
float3 TransformWorldToObject(float3 p) { return p; }
float3 hzDir(float3 d) { return d; }
float3 hzDirBack(float3 d) { return d; }
float3 hzNormal(float3 n) { return n; }
float3 hzNormalBack(float3 n) { return n; }
#endif
float3 TransformWorldToView(float3 p) { return mul(UNITY_MATRIX_V, float4(p, 1.0)).xyz; }
float4 TransformWorldToHClip(float3 p) { return mul(UNITY_MATRIX_VP, float4(p, 1.0)); }
float4 TransformObjectToHClip(float3 p) { return mul(UNITY_MATRIX_VP, float4(TransformObjectToWorld(p), 1.0)); }
float4 TransformWViewToHClip(float3 p) { return mul(UNITY_MATRIX_P, float4(p, 1.0)); }
float3 SafeNormalize(float3 v) { return v * rsqrt(max(1.175494351e-38, dot(v, v))); }
float3 TransformObjectToWorldDir(float3 d, bool unit = true) { float3 v = hzDir(d); return unit ? SafeNormalize(v) : v; }
float3 TransformWorldToObjectDir(float3 d, bool unit = true) { float3 v = hzDirBack(d); return unit ? normalize(v) : v; }
float3 TransformWorldToViewDir(float3 d, bool unit = false) { float3 v = mul((float3x3)UNITY_MATRIX_V, d); return unit ? normalize(v) : v; }
float3 TransformWorldToHClipDir(float3 d, bool unit = false) { float3 v = mul((float3x3)UNITY_MATRIX_VP, d); return unit ? normalize(v) : v; }
float3 TransformObjectToWorldNormal(float3 n, bool unit = true) { float3 v = hzNormal(n); return unit ? SafeNormalize(v) : v; }
float3 TransformWorldToObjectNormal(float3 n, bool unit = true) { float3 v = hzNormalBack(n); return unit ? SafeNormalize(v) : v; }
float3x3 CreateTangentToWorld(float3 n, float3 t, float way) { return float3x3(t, cross(n, t) * way, n); }
float3 TransformTangentToWorld(float3 d, float3x3 m, bool unit = false) { float3 v = mul(d, m); return unit ? SafeNormalize(v) : v; }

float3 GetCameraPositionWS() { return _WorldSpaceCameraPos; }
float3 GetCurrentViewPosition() { return _WorldSpaceCameraPos; }
bool IsPerspectiveProjection() { return unity_OrthoParams.w == 0.0; }
float3 GetWorldSpaceViewDir(float3 p) { return IsPerspectiveProjection() ? _WorldSpaceCameraPos - p : UNITY_MATRIX_V[2].xyz; }
float3 GetWorldSpaceNormalizeViewDir(float3 p) { return IsPerspectiveProjection() ? SafeNormalize(_WorldSpaceCameraPos - p) : UNITY_MATRIX_V[2].xyz; }
float3 GetViewForwardDir() { return -UNITY_MATRIX_V[2].xyz; }

float4 ComputeScreenPos(float4 p) { return float4((p.x + p.w) * 0.5, (p.y * _ProjectionParams.x + p.w) * 0.5, p.zw); }
float4 ComputeScreenPos(float4 p, float way) { return float4((p.x + p.w) * 0.5, (p.y * way + p.w) * 0.5, p.zw); }
float4 ComputeGrabScreenPos(float4 p) { return ComputeScreenPos(p); }
float2 GetNormalizedScreenSpaceUV(float2 p) { return p / _ScreenParams.xy; }
float2 GetNormalizedScreenSpaceUV(float4 p) { return p.xy / _ScreenParams.xy; }
VertexPositionInputs GetVertexPositionInputs(float3 p) {
  VertexPositionInputs o;
  o.positionWS = p; o.positionVS = TransformWorldToView(p); o.positionCS = TransformWorldToHClip(p); o.positionNDC = ComputeScreenPos(o.positionCS);
  return o;
}
VertexNormalInputs GetVertexNormalInputs(float3 n) { VertexNormalInputs o; o.tangentWS = float3(1, 0, 0); o.bitangentWS = float3(0, 1, 0); o.normalWS = SafeNormalize(n); return o; }
VertexNormalInputs GetVertexNormalInputs(float3 n, float4 t) { VertexNormalInputs o; o.normalWS = SafeNormalize(n); o.tangentWS = SafeNormalize(t.xyz); o.bitangentWS = cross(o.normalWS, o.tangentWS) * t.w; return o; }

float4 ComputeClipSpacePosition(float2 uv, float d) { return float4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0); }
float3 ComputeViewSpacePosition(float2 uv, float d, float4x4 m) { float4 p = mul(m, ComputeClipSpacePosition(uv, d)); p.z = -p.z; return p.xyz / p.w; }
float3 ComputeWorldSpacePosition(float2 uv, float d, float4x4 m) { float4 p = mul(m, ComputeClipSpacePosition(uv, d)); return p.xyz / p.w; }
float3 NormalizeNormalPerPixel(float3 n) { return SafeNormalize(n); }
float3 NormalizeNormalPerVertex(float3 n) { return SafeNormalize(n); }
float3 Unity_SafeNormalize(float3 v) { return v * rsqrt(max(0.001, dot(v, v))); }

float LinearEyeDepth(float d, float4 z) { return 1.0 / (z.z * d + z.w); }
float LinearEyeDepth(float d) { return 1.0 / (_ZBufferParams.z * d + _ZBufferParams.w); }
float Linear01Depth(float d, float4 z) { return 1.0 / (z.x * d + z.y); }
float Linear01Depth(float d) { return 1.0 / (_ZBufferParams.x * d + _ZBufferParams.y); }
float SampleSceneDepth(float2 uv) { return tex2Dlod(_CameraDepthTexture, float4(uv, 0, 0)).r; }
float3 SampleSceneColor(float2 uv) { return tex2D(_CameraOpaqueTexture, uv).rgb; }

float3 DecodeHDREnvironment(float4 c, float4 how) { return how.x * pow(abs(max(how.w * (c.a - 1.0) + 1.0, 0.0)), how.y) * c.rgb; }
float3 DecodeHDR(float4 c, float4 how) { return DecodeHDREnvironment(c, how); }

float ComputeFogFactor(float z) { return 0.0; }
float InitializeInputDataFog(float4 p, float f) { return 0.0; }
float3 MixFog(float3 c, float f) { return c; }
float3 MixFogColor(float3 c, float3 k, float f) { return c; }

Light GetMainLight() { Light l; l.direction = _MainLightPosition.xyz; l.color = _MainLightColor.rgb; l.distanceAttenuation = 1.0; l.shadowAttenuation = 1.0; l.layerMask = 1; return l; }
Light GetMainLight(float4 shadow) { return GetMainLight(); }
Light GetMainLight(float4 shadow, float3 p, float4 mask) { return GetMainLight(); }
int GetAdditionalLightsCount() { return 0; }
Light GetAdditionalLight(uint i, float3 p) { return (Light)0; }
Light GetAdditionalLight(uint i, float3 p, float4 mask) { return (Light)0; }
float3 VertexLighting(float3 p, float3 n) { return float3(0, 0, 0); }
float4 TransformWorldToShadowCoord(float3 p) { return float4(p, 0); }
float4 GetShadowCoord(VertexPositionInputs p) { return float4(p.positionWS, 0); }
float MainLightRealtimeShadow(float4 c) { return 1.0; }
float3 LightingSpecular(float3 c, float3 l, float3 n, float3 v, float4 specular, float smoothness) { float3 h = SafeNormalize(l + v); return c * specular.rgb * pow(saturate(dot(n, h)), smoothness); }
float3 SampleSHVertex(float3 n) { return SampleSH(n); }
float3 SampleSHPixel(float3 sh, float3 n) { return SampleSH(n); }
float3 GetViewDirectionTangentSpace(float4 t, float3 n, float3 v) {
  float3 unit = rcp(length(n)) * n, side = cross(n, t.xyz) * (t.w > 0.0 ? 1.0 : -1.0);
  return mul(float3x3(rcp(length(n)) * t.xyz, rcp(length(n)) * side, unit), v);
}
float2 ParallaxOffset1Step(float h, float a, float3 view) { float3 v = normalize(view); v.z += 0.42; return (h * a - a / 2.0) * (v.xy / v.z); }
float3 SHEvalLinearL0L1(float4 n) { return float3(dot(unity_SHAr, n), dot(unity_SHAg, n), dot(unity_SHAb, n)); }
float3 SHEvalLinearL2(float4 n) { float4 b = n.xyzz * n.yzzx; return float3(dot(unity_SHBr, b), dot(unity_SHBg, b), dot(unity_SHBb, b)) + unity_SHC.rgb * (n.x * n.x - n.y * n.y); }
// Below 0 where the light from one side outweighs the rest; URP leaves it so.
float3 SampleSH(float3 n) { return SHEvalLinearL0L1(float4(n, 1.0)) + SHEvalLinearL2(float4(n, 1.0)); }
float3 LightingLambert(float3 c, float3 l, float3 n) { return c * saturate(dot(n, l)); }

float3 UnpackNormal(float4 c) { float3 n; n.xy = float2(c.x * c.w, c.y) * 2.0 - 1.0; n.z = max(1.0e-16, sqrt(1.0 - saturate(dot(n.xy, n.xy)))); return n; }
float3 UnpackNormalRGB(float4 c, float s = 1.0) { float3 n = c.rgb * 2.0 - 1.0; n.xy *= s; return n; }
float3 UnpackNormalScale(float4 c, float s) { float3 n = UnpackNormal(c); n.xy *= s; return n; }
float3 UnpackNormalmapRGorAG(float4 c, float s = 1.0) { return UnpackNormalScale(c, s); }
float3 UnpackScaleNormal(float4 c, float s) { return UnpackNormalScale(c, s); }
float3 BlendNormal(float3 a, float3 b) { return normalize(float3(a.xy * b.z + b.xy * a.z, a.z * b.z)); }

float Luminance(float3 c) { return dot(c, float3(0.2126729, 0.7151522, 0.0721750)); }
float Luminance(float4 c) { return Luminance(c.rgb); }
float3 SRGBToLinear(float3 c) { return c <= 0.04045 ? c / 12.92 : pow((max(c, 0.0) + 0.055) / 1.055, 2.4); }
float3 LinearToSRGB(float3 c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(max(c, 0.0), 1.0 / 2.4) - 0.055; }
float SafePositivePow(float a, float b) { return pow(max(abs(a), 1.192092896e-07), b); }
float2 SafePositivePow(float2 a, float2 b) { return pow(max(abs(a), 1.192092896e-07), b); }
float3 SafePositivePow(float3 a, float3 b) { return pow(max(abs(a), 1.192092896e-07), b); }
float4 SafePositivePow(float4 a, float4 b) { return pow(max(abs(a), 1.192092896e-07), b); }
float PositivePow(float a, float b) { return pow(abs(a), b); }
float2 PositivePow(float2 a, float2 b) { return pow(abs(a), b); }
float3 PositivePow(float3 a, float3 b) { return pow(abs(a), b); }
float4 PositivePow(float4 a, float4 b) { return pow(abs(a), b); }
float Pow4(float v) { return v * v * v * v; }
float Sq(float v) { return v * v; }
bool IsGammaSpace() { return false; }
float3 HsvToRgb(float3 c) { return c.z * lerp(1.0, saturate(abs(frac(c.x + float3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0), c.y); }
float3 RgbToHsv(float3 c) {
  float most = max(c.r, max(c.g, c.b)), d = most - min(c.r, min(c.g, c.b)), h = 0.0;
  if (d > 0.0) { if (most == c.r) h = (c.g - c.b) / d; else if (most == c.g) h = 2.0 + (c.b - c.r) / d; else h = 4.0 + (c.r - c.g) / d; }
  return float3(frac(h / 6.0 + 1.0), most > 0.0 ? d / most : 0.0, most);
}

float LinearDepthToEyeDepth(float d) { return _ProjectionParams.z - (_ProjectionParams.z - _ProjectionParams.y) * d; }
float3 GetObjectSpaceNormalizeViewDir(float3 p) { return IsPerspectiveProjection() ? SafeNormalize(_WorldSpaceCameraPos - p) : UNITY_MATRIX_V[2].xyz; }
float4x4 GetViewToWorldMatrix() { return UNITY_MATRIX_I_V; }
float3 TransformViewToWorld(float3 p) { return mul(UNITY_MATRIX_I_V, float4(p, 1.0)).xyz; }
float3 TransformViewToWorldDir(float3 d, bool unit = false) { float3 v = mul((float3x3)UNITY_MATRIX_I_V, d); return unit ? normalize(v) : v; }
float3 TransformViewToWorldNormal(float3 n, bool unit = false) { return TransformViewToWorldDir(n, unit); }
float3 TransformWorldToViewNormal(float3 n, bool unit = false) { return TransformWorldToViewDir(n, unit); }
float3x3 Hz_Cofactors(float3x3 m) { return float3x3(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1])); }
float3 TransformTangentToWorldDir(float3 d, float3x3 m, bool unit = false) { float3x3 c = Hz_Cofactors(m); float k = dot(m[0], c[0]); float3 v = mul(d, c); return unit ? SafeNormalize(k < 0.0 ? -v : v) : v / k; }
float3 TransformWorldToTangent(float3 n, float3x3 m, bool unit = true) { float3x3 c = Hz_Cofactors(m); float k = dot(m[0], c[0]); float3 v = mul(c, n); return unit ? SafeNormalize(k < 0.0 ? -v : v) : v / k; }
float3 TransformWorldToTangentDir(float3 d, float3x3 m, bool unit = false) { float3 v = mul(m, d); return unit ? SafeNormalize(v) : v; }
float3 TransformTangentToObject(float3 d, float3x3 m) { return TransformWorldToObjectNormal(TransformTangentToWorld(d, m)); }
float3 TransformObjectToTangent(float3 d, float3x3 m) { return TransformWorldToTangent(d, m); }
float3 Orthonormalize(float3 t, float3 n) { return normalize(t - dot(t, n) * n); }

float DegToRad(float a) { return a * (3.14159265 / 180.0); }
float RadToDeg(float a) { return a * (180.0 / 3.14159265); }
float Length2(float3 v) { return dot(v, v); }
float Remap(float a, float b, float c, float d, float v) { return lerp(c, d, (v - a) / (b - a)); }
float3 NLerp(float3 a, float3 b, float t) { return normalize(lerp(a, b, t)); }
float SafeDiv(float a, float b) { return a != b ? a / b : 1.0; }
float SafeSqrt(float v) { return sqrt(max(0.0, v)); }
float SinFromCos(float c) { return sqrt(saturate(1.0 - c * c)); }
float FastACosPos(float v) { float x = abs(v); return ((0.0468878 * x - 0.203471) * x + 1.570796) * sqrt(1.0 - x); }
float FastACos(float v) { float a = FastACosPos(v); return v >= 0.0 ? a : 3.14159265 - a; }
float FastASin(float v) { return 1.57079633 - FastACos(v); }
float FastATanPos(float x) { float t = x < 1.0 ? x : 1.0 / x, q = t * t, p = (1.0 + (-0.301895 + 0.0872929 * q) * q) * t; return x < 1.0 ? p : 1.57079633 - p; }
float FastATan(float x) { float t = FastATanPos(abs(x)); return x < 0.0 ? -t : t; }
float FastAtan2(float y, float x) { return FastATan(y / x) + (x < 0.0 ? (y >= 0.0 ? 3.14159265 : -3.14159265) : 0.0); }
float RotateHue(float v, float low, float high) { return v < low ? v + high : v > high ? v - high : v; }
float3 SoftLight(float3 a, float3 b) { float3 p = 2.0 * a * b + a * a * (1.0 - 2.0 * b), q = sqrt(a) * (2.0 * b - 1.0) + 2.0 * a * (1.0 - b); return lerp(p, q, step(0.5, b)); }
float Smoothstep01(float x) { return x * x * (3.0 - 2.0 * x); }
float2 Smoothstep01(float2 x) { return x * x * (3.0 - 2.0 * x); }
float3 Smoothstep01(float3 x) { return x * x * (3.0 - 2.0 * x); }
float4 Smoothstep01(float4 x) { return x * x * (3.0 - 2.0 * x); }
float Smootherstep01(float x) { return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
float2 Smootherstep01(float2 x) { return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
float3 Smootherstep01(float3 x) { return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
float4 Smootherstep01(float4 x) { return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
float Gamma20ToLinear(float c) { return c * c; }
float2 Gamma20ToLinear(float2 c) { return c * c; }
float3 Gamma20ToLinear(float3 c) { return c * c; }
float4 Gamma20ToLinear(float4 c) { return c * c; }
float LinearToGamma20(float c) { return sqrt(c); }
float2 LinearToGamma20(float2 c) { return sqrt(c); }
float3 LinearToGamma20(float3 c) { return sqrt(c); }
float4 LinearToGamma20(float4 c) { return sqrt(c); }
float Gamma22ToLinear(float c) { return PositivePow(c, float(2.2)); }
float2 Gamma22ToLinear(float2 c) { return PositivePow(c, float2(2.2, 2.2)); }
float3 Gamma22ToLinear(float3 c) { return PositivePow(c, float3(2.2, 2.2, 2.2)); }
float4 Gamma22ToLinear(float4 c) { return PositivePow(c, float4(2.2, 2.2, 2.2, 2.2)); }
float LinearToGamma22(float c) { return PositivePow(c, float(0.4545454545)); }
float2 LinearToGamma22(float2 c) { return PositivePow(c, float2(0.4545454545, 0.4545454545)); }
float3 LinearToGamma22(float3 c) { return PositivePow(c, float3(0.4545454545, 0.4545454545, 0.4545454545)); }
float4 LinearToGamma22(float4 c) { return PositivePow(c, float4(0.4545454545, 0.4545454545, 0.4545454545, 0.4545454545)); }
float FastSRGBToLinear(float c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
float2 FastSRGBToLinear(float2 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
float3 FastSRGBToLinear(float3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
float4 FastSRGBToLinear(float4 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
float Smootherstep(float a, float b, float t) { return Smootherstep01(saturate((t - a) / (b - a))); }

// Names of the Built-in Render Pipeline that found their way into shaders for URP.
float4 UnityObjectToClipPos(float3 p) { return TransformObjectToHClip(p); }
float4 UnityObjectToClipPos(float4 p) { return TransformObjectToHClip(p.xyz); }
float4 UnityWorldToClipPos(float3 p) { return TransformWorldToHClip(p); }
float3 UnityObjectToViewPos(float3 p) { return TransformWorldToView(TransformObjectToWorld(p)); }
float3 UnityObjectToWorldNormal(float3 n) { return TransformObjectToWorldNormal(n); }
float3 UnityObjectToWorldDir(float3 d) { return TransformObjectToWorldDir(d); }
float3 UnityWorldSpaceViewDir(float3 p) { return _WorldSpaceCameraPos - p; }
float3 WorldSpaceViewDir(float4 p) { return _WorldSpaceCameraPos - TransformObjectToWorld(p.xyz); }
`;

/** What depends on the keywords of the pass. Read together with it, but its own functions of the same name come first. */
export const LATE = /* hlsl */ `
bool IsSurfaceTypeTransparent(float type) { return type == 1.0; }
float OutputAlpha(float a, bool transparent) { return transparent ? a : 1.0; }
float AlphaDiscard(float a, float cutoff, float offset = 0.0) {
#ifdef _ALPHATEST_ON
  a = a >= cutoff + offset ? a : 0.0;
  clip(a - 0.0001);
#endif
  return a;
}
float3 GlossyEnvironmentReflection(float3 r, float rough, float occlusion) {
#ifdef _ENVIRONMENTREFLECTIONS_OFF
  return _GlossyEnvironmentColor.rgb * occlusion;
#else
  return unity_SpecCube0.SampleLevel(samplerunity_SpecCube0, r, rough * (1.7 - 0.7 * rough) * 6.0).rgb * occlusion;
#endif
}
float3 GlossyEnvironmentReflection(float3 r, float3 p, float rough, float occlusion) { return GlossyEnvironmentReflection(r, rough, occlusion); }
float3 GlossyEnvironmentReflection(float3 r, float3 p, float rough, float occlusion, float2 screen) { return GlossyEnvironmentReflection(r, rough, occlusion); }
// One directional light and what comes from everywhere: as the materials of URP are drawn here (particleMaterial.ts).
float4 UniversalFragmentPBR(InputData i, SurfaceData s) {
#ifdef _SPECULAR_SETUP
  float3 mirror = s.specular, diffuse = s.albedo * (1.0 - max(s.specular.r, max(s.specular.g, s.specular.b)));
#else
  float3 mirror = lerp(float3(0.04, 0.04, 0.04), s.albedo, s.metallic), diffuse = s.albedo * 0.96 * (1.0 - s.metallic);
#endif
#ifdef _ALPHAPREMULTIPLY_ON
  diffuse *= s.alpha;
#endif
  float3 l = _MainLightPosition.xyz, h = SafeNormalize(l + i.viewDirectionWS);
  float nl = saturate(dot(i.normalWS, l)), nh = saturate(dot(i.normalWS, h)), lh = saturate(dot(l, h));
  float rough = max((1.0 - s.smoothness) * (1.0 - s.smoothness), 0.0078125), d = nh * nh * (rough * rough - 1.0) + 1.00001;
  float shine = rough * rough / (d * d * max(0.1, lh * lh) * (rough * 4.0 + 2.0));
#ifdef _SPECULARHIGHLIGHTS_OFF
  shine = 0.0;
#endif
  float3 around = diffuse * i.bakedGI;
  float rim = 1.0 - saturate(dot(i.normalWS, i.viewDirectionWS));
  rim *= rim; rim *= rim;
#ifdef _SPECULAR_SETUP
  float most = max(s.specular.r, max(s.specular.g, s.specular.b));
#else
  float most = 1.0 - 0.96 * (1.0 - s.metallic);
#endif
  around += GlossyEnvironmentReflection(reflect(-i.viewDirectionWS, i.normalWS), 1.0 - s.smoothness, 1.0) / (rough * rough + 1.0) * lerp(mirror, saturate(s.smoothness + most).xxx, rim);
  return float4(around * s.occlusion + (diffuse + mirror * shine) * _MainLightColor.rgb * nl + s.emission, s.alpha);
}
float4 UniversalFragmentPBR(InputData i, float3 albedo, float metallic, float3 specular, float smoothness, float occlusion, float3 emission, float alpha) {
  SurfaceData s = (SurfaceData)0;
  s.albedo = albedo; s.metallic = metallic; s.specular = specular; s.smoothness = smoothness; s.occlusion = occlusion; s.emission = emission; s.alpha = alpha;
  return UniversalFragmentPBR(i, s);
}
float4 UniversalFragmentBlinnPhong(InputData i, SurfaceData s) {
  float3 l = _MainLightPosition.xyz, lit = LightingLambert(_MainLightColor.rgb, l, i.normalWS);
#ifdef _ALPHAPREMULTIPLY_ON
  lit *= s.alpha;
#endif
  float3 c = s.albedo * (i.bakedGI + lit);
#if defined(_SPECGLOSSMAP) || defined(_SPECULAR_COLOR)
  c += LightingSpecular(_MainLightColor.rgb, l, i.normalWS, i.viewDirectionWS, float4(s.specular, 1.0), exp2(10.0 * s.smoothness + 1.0));
#endif
  return float4(c + s.emission, s.alpha);
}
float4 UniversalFragmentBlinnPhong(InputData i, float3 diffuse, float4 gloss, float smoothness, float3 emission, float alpha, float3 bump) {
  SurfaceData s = (SurfaceData)0;
  s.albedo = diffuse; s.specular = gloss.rgb; s.smoothness = smoothness; s.emission = emission; s.alpha = alpha;
  return UniversalFragmentBlinnPhong(i, s);
}
float4 UniversalFragmentUnlit(InputData i, SurfaceData s) { return float4(s.albedo + s.emission, s.alpha); }
float4 UniversalFragmentUnlit(InputData i, float3 c, float a) { return float4(c, a); }
float3 AlphaModulate(float3 c, float a) {
#ifdef _ALPHAMODULATE_ON
  return lerp(float3(1, 1, 1), c, a);
#else
  return c;
#endif
}
`;
