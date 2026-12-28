// Stands in for the .cginc files of the Built-in Render Pipeline. The names are Unity's, for compatibility; what they do
// is written for this project. Some differ from what URP has under the same name (measured, docs/BENCH.md), so they only
// come in with an #include, as in Unity. URP sets none of the lights that these files know of: they stay 0.

const CG = /* hlsl */ `
#ifndef HZ_CG
#define HZ_CG
#define SAMPLE_DEPTH_TEXTURE(s, uv) (tex2D(s, uv).r)
#define SAMPLE_DEPTH_TEXTURE_PROJ(s, uv) (tex2Dproj(s, uv).r)
#define SAMPLE_DEPTH_TEXTURE_LOD(s, uv) (tex2Dlod(s, uv).r)
#define UNITY_SAMPLE_SCREENSPACE_TEXTURE(s, uv) tex2D(s, uv)
#define SHADOW_COORDS(n)
#define UNITY_SHADOW_COORDS(n)
#define LIGHTING_COORDS(a, b)
#define UNITY_LIGHTING_COORDS(a, b)
#define TRANSFER_SHADOW(o)
#define TRANSFER_SHADOW_WPOS(o, p)
#define UNITY_TRANSFER_SHADOW(o, uv)
#define UNITY_TRANSFER_LIGHTING(o, uv)
#define TRANSFER_VERTEX_TO_FRAGMENT(o)
#define SHADOW_ATTENUATION(i) 1.0
#define LIGHT_ATTENUATION(i) 1.0
#define UNITY_SHADOW_ATTENUATION(i, p) 1.0
#define UNITY_LIGHT_ATTENUATION(name, i, p) float name = 1.0;
#define TANGENT_SPACE_ROTATION float3 binormal = cross(normalize(v.normal), normalize(v.tangent.xyz)) * v.tangent.w; float3x3 rotation = float3x3(v.tangent.xyz, binormal, v.normal)
#define unity_ColorSpaceDouble float4(4.59479380, 4.59479380, 4.59479380, 2.0)
#define unity_ColorSpaceGrey float4(0.214041144, 0.214041144, 0.214041144, 0.5)
#define unity_ColorSpaceDielectricSpec float4(0.04, 0.04, 0.04, 0.96)
#define unity_ColorSpaceLuminance float4(0.0396819152, 0.458021790, 0.00609653955, 1.0)
static const float4 _LightColor0 = { 0, 0, 0, 0 };
static const float4 _WorldSpaceLightPos0 = { 0, 0, 0, 0 };
struct appdata_tan { float4 vertex : POSITION; float4 tangent : TANGENT; float3 normal : NORMAL; float4 texcoord : TEXCOORD0; };
struct appdata_img { float4 vertex : POSITION; float2 texcoord : TEXCOORD0; };
struct v2f_img { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
v2f_img vert_img(appdata_img v) { v2f_img o; o.pos = TransformObjectToHClip(v.vertex.xyz); o.uv = v.texcoord; return o; }

float4 UnityViewToClipPos(float3 p) { return TransformWViewToHClip(p); }
float3 UnityWorldToViewPos(float3 p) { return TransformWorldToView(p); }
float3 UnityWorldToObjectDir(float3 d) { return TransformWorldToObjectDir(d); }
float3 ObjSpaceViewDir(float4 p) { return TransformWorldToObject(_WorldSpaceCameraPos) - p.xyz; }
float3 UnityWorldSpaceLightDir(float3 p) { return float3(0, 0, 0); }
float3 WorldSpaceLightDir(float4 p) { return float3(0, 0, 0); }
float3 ObjSpaceLightDir(float4 p) { return float3(0, 0, 0); }
float3 ShadeSH9(float4 n) { return max(0.0, unity_AmbientSky.rgb); }
float2 TransformViewToProjection(float2 v) { return mul((float2x2)UNITY_MATRIX_P, v); }
float3 TransformViewToProjection(float3 v) { return mul((float3x3)UNITY_MATRIX_P, v); }
float4 ComputeNonStereoScreenPos(float4 p) { return ComputeScreenPos(p); }
float2 MultiplyUV(float4x4 m, float2 uv) { return mul((float2x2)m, uv); }


float Luminance(float3 c) { return dot(c, unity_ColorSpaceLuminance.rgb); }
float LinearRgbToLuminance(float3 c) { return dot(c, float3(0.2126729, 0.7151522, 0.0721750)); }
float3 GammaToLinearSpace(float3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
float3 LinearToGammaSpace(float3 c) { return max(1.055 * pow(max(c, 0.0), 0.416666667) - 0.055, 0.0); }
float GammaToLinearSpaceExact(float v) { return v <= 0.04045 ? v / 12.92 : v < 1.0 ? pow((v + 0.055) / 1.055, 2.4) : pow(v, 2.2); }
float LinearToGammaSpaceExact(float v) { return v <= 0.0 ? 0.0 : v <= 0.0031308 ? 12.92 * v : v < 1.0 ? 1.055 * pow(v, 0.4166667) - 0.055 : pow(v, 0.45454545); }
float2 ParallaxOffset(float h, float height, float3 view) { float3 v = normalize(view); v.z += 0.42; return (h * height - height / 2.0) * (v.xy / v.z); }
float3 UnpackNormalWithScale(float4 c, float s) { return UnpackNormalScale(c, s); }
float3 UnpackNormalDXT5nm(float4 c) { float3 n; n.xy = c.wy * 2.0 - 1.0; n.z = sqrt(1.0 - saturate(dot(n.xy, n.xy))); return n; }
float3 BlendNormals(float3 a, float3 b) { return normalize(float3(a.xy + b.xy, a.z * b.z)); }
float4 EncodeFloatRGBA(float v) { float4 e = frac(float4(1.0, 255.0, 65025.0, 16581375.0) * v); return e - e.yzww * (1.0 / 255.0); }
float DecodeFloatRGBA(float4 e) { return dot(e, float4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0)); }
float2 EncodeFloatRG(float v) { float2 e = frac(float2(1.0, 255.0) * v); e.x -= e.y / 255.0; return e; }
float DecodeFloatRG(float2 e) { return dot(e, float2(1.0, 1.0 / 255.0)); }
float UnityGet2DClipping(float2 p, float4 r) { float2 inside = step(r.xy, p) * step(p, r.zw); return inside.x * inside.y; }
#endif
`;

/** By the name of the file. Those that hold nothing for particles still bring the rest in, as Unity's do. */
export const BUILTIN_FILES = new Map(['UnityCG', 'Lighting', 'AutoLight', 'UnityUI', 'UnityPBSLighting', 'UnityLightingCommon', 'UnityStandardUtils', 'UnityStandardBRDF', 'UnityGlobalIllumination'].map(n => [`${n}.cginc`, CG]));
