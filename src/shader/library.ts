// What Unity and URP offer to every shader: the names are theirs, for compatibility; what they do is written for this
// project, for a camera and a scene as the web page has them (no fog, no shadows, one directional light, flat ambient light).

export const DEFINES = `
UNITY_VERSION 60000300
SHADER_API_D3D11 1
SHADER_TARGET 45
UNITY_REVERSED_Z 1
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
UNITY_INITIALIZE_OUTPUT(type, name) name = (type)0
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
UNITY_DECLARE_SCREENSPACE_TEXTURE(name) sampler2D name
TRANSFORM_TEX(uv, name) ((uv).xy * name##_ST.xy + name##_ST.zw)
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

export const LIBRARY = /* hlsl */ `
float4 _Time, _SinTime, _CosTime, unity_DeltaTime, _TimeParameters, _LastTimeParameters;
float3 _WorldSpaceCameraPos;
float4 _ProjectionParams, _ScreenParams, _ScaledScreenParams, _ZBufferParams, unity_OrthoParams;
float4x4 UNITY_MATRIX_V, UNITY_MATRIX_P, UNITY_MATRIX_VP, UNITY_MATRIX_I_V, UNITY_MATRIX_I_P, UNITY_MATRIX_I_VP;
static const float4x4 unity_ObjectToWorld = { 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1 };
static const float4x4 unity_WorldToObject = { 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1 };
static const float4 unity_WorldTransformParams = { 0, 0, 0, 1 };
static const float4 unity_FogColor = { 0, 0, 0, 0 };
static const float4 unity_FogParams = { 0, 0, 0, 0 };
float4 _MainLightPosition, _MainLightColor, unity_AmbientSky, unity_AmbientEquator, unity_AmbientGround;
sampler2D _CameraDepthTexture, _CameraOpaqueTexture;

struct appdata_base { float4 vertex : POSITION; float3 normal : NORMAL; float4 texcoord : TEXCOORD0; };
struct appdata_full { float4 vertex : POSITION; float4 tangent : TANGENT; float3 normal : NORMAL; float4 texcoord : TEXCOORD0; float4 texcoord1 : TEXCOORD1; float4 texcoord2 : TEXCOORD2; float4 texcoord3 : TEXCOORD3; float4 color : COLOR; };
struct VertexPositionInputs { float3 positionWS; float3 positionVS; float4 positionCS; float4 positionNDC; };
struct VertexNormalInputs { float3 tangentWS; float3 bitangentWS; float3 normalWS; };
struct Light { float3 direction; float3 color; float distanceAttenuation; float shadowAttenuation; uint layerMask; };

float4x4 GetObjectToWorldMatrix() { return unity_ObjectToWorld; }
float4x4 GetWorldToObjectMatrix() { return unity_WorldToObject; }
float4x4 GetWorldToViewMatrix() { return UNITY_MATRIX_V; }
float4x4 GetWorldToHClipMatrix() { return UNITY_MATRIX_VP; }
float4x4 GetViewToHClipMatrix() { return UNITY_MATRIX_P; }
float3 GetAbsolutePositionWS(float3 p) { return p; }
float3 GetCameraRelativePositionWS(float3 p) { return p; }
float GetOddNegativeScale() { return 1.0; }

// The vertices of particles arrive in the world already.
float3 TransformObjectToWorld(float3 p) { return p; }
float3 TransformWorldToObject(float3 p) { return p; }
float3 TransformWorldToView(float3 p) { return mul(UNITY_MATRIX_V, float4(p, 1.0)).xyz; }
float4 TransformWorldToHClip(float3 p) { return mul(UNITY_MATRIX_VP, float4(p, 1.0)); }
float4 TransformObjectToHClip(float3 p) { return mul(UNITY_MATRIX_VP, float4(p, 1.0)); }
float4 TransformWViewToHClip(float3 p) { return mul(UNITY_MATRIX_P, float4(p, 1.0)); }
float3 SafeNormalize(float3 v) { return v * rsqrt(max(1.175494351e-38, dot(v, v))); }
float3 TransformObjectToWorldDir(float3 d, bool unit = true) { return unit ? SafeNormalize(d) : d; }
float3 TransformWorldToObjectDir(float3 d, bool unit = true) { return unit ? normalize(d) : d; }
float3 TransformWorldToViewDir(float3 d, bool unit = false) { float3 v = mul((float3x3)UNITY_MATRIX_V, d); return unit ? normalize(v) : v; }
float3 TransformWorldToHClipDir(float3 d, bool unit = false) { float3 v = mul((float3x3)UNITY_MATRIX_VP, d); return unit ? normalize(v) : v; }
float3 TransformObjectToWorldNormal(float3 n, bool unit = true) { return unit ? SafeNormalize(n) : n; }
float3 TransformWorldToObjectNormal(float3 n, bool unit = true) { return unit ? SafeNormalize(n) : n; }
float3x3 CreateTangentToWorld(float3 n, float3 t, float way) { return float3x3(t, cross(n, t) * way, n); }
float3 TransformTangentToWorld(float3 d, float3x3 m, bool unit = false) { float3 v = mul(d, m); return unit ? SafeNormalize(v) : v; }

float3 GetCameraPositionWS() { return _WorldSpaceCameraPos; }
float3 GetCurrentViewPosition() { return _WorldSpaceCameraPos; }
bool IsPerspectiveProjection() { return unity_OrthoParams.w == 0.0; }
float3 GetWorldSpaceViewDir(float3 p) { return _WorldSpaceCameraPos - p; }
float3 GetWorldSpaceNormalizeViewDir(float3 p) { return SafeNormalize(_WorldSpaceCameraPos - p); }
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

float LinearEyeDepth(float d, float4 z) { return 1.0 / (z.z * d + z.w); }
float LinearEyeDepth(float d) { return 1.0 / (_ZBufferParams.z * d + _ZBufferParams.w); }
float Linear01Depth(float d, float4 z) { return 1.0 / (z.x * d + z.y); }
float Linear01Depth(float d) { return 1.0 / (_ZBufferParams.x * d + _ZBufferParams.y); }
float SampleSceneDepth(float2 uv) { return tex2Dlod(_CameraDepthTexture, float4(uv, 0, 0)).r; }
float3 SampleSceneColor(float2 uv) { return tex2D(_CameraOpaqueTexture, uv).rgb; }

float ComputeFogFactor(float z) { return 0.0; }
float InitializeInputDataFog(float4 p, float f) { return 0.0; }
float3 MixFog(float3 c, float f) { return c; }
float3 MixFogColor(float3 c, float3 k, float f) { return c; }

Light GetMainLight() { Light l; l.direction = _MainLightPosition.xyz; l.color = _MainLightColor.rgb; l.distanceAttenuation = 1.0; l.shadowAttenuation = 1.0; l.layerMask = 1; return l; }
Light GetMainLight(float4 shadow) { return GetMainLight(); }
int GetAdditionalLightsCount() { return 0; }
float3 SampleSH(float3 n) { return unity_AmbientSky.rgb; }
float3 LightingLambert(float3 c, float3 l, float3 n) { return c * saturate(dot(n, l)); }

float3 UnpackNormal(float4 c) { float3 n; n.xy = c.xy * 2.0 - 1.0; n.z = max(1.0e-16, sqrt(1.0 - saturate(dot(n.xy, n.xy)))); return n; }
float3 UnpackNormalScale(float4 c, float s) { float3 n = UnpackNormal(c); n.xy *= s; return n; }
float3 UnpackNormalmapRGorAG(float4 c, float s = 1.0) { return UnpackNormalScale(c, s); }
float3 UnpackScaleNormal(float4 c, float s) { return UnpackNormalScale(c, s); }
float3 BlendNormal(float3 a, float3 b) { return normalize(float3(a.xy * b.z + b.xy * a.z, a.z * b.z)); }

float Luminance(float3 c) { return dot(c, float3(0.2126729, 0.7151522, 0.0721750)); }
float Luminance(float4 c) { return Luminance(c.rgb); }
float3 SRGBToLinear(float3 c) { return c <= 0.04045 ? c / 12.92 : pow((max(c, 0.0) + 0.055) / 1.055, 2.4); }
float3 LinearToSRGB(float3 c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(max(c, 0.0), 1.0 / 2.4) - 0.055; }
float PositivePow(float a, float b) { return pow(abs(a), b); }
float2 PositivePow(float2 a, float2 b) { return pow(abs(a), b); }
float3 PositivePow(float3 a, float3 b) { return pow(abs(a), b); }
float4 PositivePow(float4 a, float4 b) { return pow(abs(a), b); }
float Pow4(float v) { return v * v * v * v; }
float Sq(float v) { return v * v; }
float3 HsvToRgb(float3 c) { return c.z * lerp(1.0, saturate(abs(frac(c.x + float3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0), c.y); }
float3 RgbToHsv(float3 c) {
  float most = max(c.r, max(c.g, c.b)), d = most - min(c.r, min(c.g, c.b)), h = 0.0;
  if (d > 0.0) { if (most == c.r) h = (c.g - c.b) / d; else if (most == c.g) h = 2.0 + (c.b - c.r) / d; else h = 4.0 + (c.r - c.g) / d; }
  return float3(frac(h / 6.0 + 1.0), most > 0.0 ? d / most : 0.0, most);
}

// Names of the Built-in Render Pipeline that found their way into shaders for URP.
float4 UnityObjectToClipPos(float3 p) { return TransformObjectToHClip(p); }
float4 UnityObjectToClipPos(float4 p) { return TransformObjectToHClip(p.xyz); }
float4 UnityWorldToClipPos(float3 p) { return TransformWorldToHClip(p); }
float3 UnityObjectToViewPos(float3 p) { return TransformWorldToView(p); }
float3 UnityObjectToWorldNormal(float3 n) { return SafeNormalize(n); }
float3 UnityObjectToWorldDir(float3 d) { return SafeNormalize(d); }
float3 UnityWorldSpaceViewDir(float3 p) { return _WorldSpaceCameraPos - p; }
float3 WorldSpaceViewDir(float4 p) { return _WorldSpaceCameraPos - p.xyz; }
`;
