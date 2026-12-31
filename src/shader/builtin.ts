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
#define DECLARE_LIGHT_COORDS(n)
#define COMPUTE_LIGHT_COORDS(o)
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
#define UNITY_FOUR_PI 12.56637061436
#define UNITY_INV_TWO_PI 0.15915494309
#define UNITY_INV_FOUR_PI 0.07957747155
#define UNITY_INV_HALF_PI 0.636619772367
#define DECODE_EYEDEPTH(i) LinearEyeDepth(i)
#define COMPUTE_DEPTH_01 -(TransformWorldToView(TransformObjectToWorld(v.vertex.xyz)).z * _ProjectionParams.w)
#define COMPUTE_VIEW_NORMAL normalize(mul((float3x3)UNITY_MATRIX_IT_MV, v.normal))
#define UNITY_OPAQUE_ALPHA(a) a = 1.0
#define SCALED_NORMAL v.normal
#define UnityStereoScreenSpaceUVAdjust(uv, st) uv
#define UnityStereoClamp(uv, st) uv
#define UNITY_SHOULD_SAMPLE_SH (defined(LIGHTPROBE_SH) && !defined(UNITY_PASS_FORWARDADD))
#define UNITY_SAMPLE_FULL_SH_PER_PIXEL 0
#define UNITY_TRANSFER_FOG_COMBINED_WITH_TSPACE(o, p)
#define UNITY_TRANSFER_FOG_COMBINED_WITH_WORLD_POS(o, p)
#define UNITY_EXTRACT_FOG(i)
// The rows that turn a normal of the texture into the world, as the vertex shader has packed them.
#define UNITY_EXTRACT_TBN_0(i) float3 _unity_tbn_0 = i.tSpace0.xyz
#define UNITY_EXTRACT_TBN_1(i) float3 _unity_tbn_1 = i.tSpace1.xyz
#define UNITY_EXTRACT_TBN_2(i) float3 _unity_tbn_2 = i.tSpace2.xyz
#define UNITY_EXTRACT_TBN(i) UNITY_EXTRACT_TBN_0(i); UNITY_EXTRACT_TBN_1(i); UNITY_EXTRACT_TBN_2(i)
#define UNITY_RECONSTRUCT_TBN(i) UNITY_EXTRACT_TBN(i)
#define UNITY_POSITION(p) float4 p : SV_POSITION
#define UNITY_VPOS_TYPE float4
#define UNITY_EXTRACT_FOG_FROM_TSPACE(i)
#define UNITY_EXTRACT_FOG_FROM_WORLD_POS(i)
#define UNITY_EXTRACT_FOG_FROM_EYE_VEC(i)
static const float4 unity_SpecCube0_HDR = { 1, 1, 0, 0 }, unity_SpecCube1_HDR = { 1, 1, 0, 0 };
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
// A light that has a place is at the origin then: there is a way to it, though nothing comes from there.
#if defined(POINT) || defined(SPOT) || defined(POINT_COOKIE)
float3 UnityWorldSpaceLightDir(float3 p) { return -p; }
float3 ObjSpaceLightDir(float4 p) { return -p.xyz; }
#else
float3 UnityWorldSpaceLightDir(float3 p) { return float3(0, 0, 0); }
float3 ObjSpaceLightDir(float4 p) { return float3(0, 0, 0); }
#endif
float3 WorldSpaceLightDir(float4 p) { return UnityWorldSpaceLightDir(TransformObjectToWorld(p.xyz)); }
float3 ShadeSH9(float4 n) { return max(0.0, unity_AmbientSky.rgb); }
float2 TransformViewToProjection(float2 v) { return mul((float2x2)UNITY_MATRIX_P, v); }
float3 TransformViewToProjection(float3 v) { return mul((float3x3)UNITY_MATRIX_P, v); }
float4 ComputeNonStereoScreenPos(float4 p) { return ComputeScreenPos(p); }
float4 UnityPixelSnap(float4 p) { float2 half_ = _ScreenParams.xy * 0.5; p.xy = round(p.xy / p.w * half_) / half_ * p.w; return p; }
// None of the lights that these ask for are there.
float3 Shade4PointLights(float4 x, float4 y, float4 z, float3 a, float3 b, float3 c, float3 d, float4 fall, float3 p, float3 n) { return float3(0, 0, 0); }
float3 ShadeVertexLights(float4 v, float3 n) { return float3(0, 0, 0); }
float3 ShadeVertexLightsFull(float4 v, float3 n, int count, bool spots) { return float3(0, 0, 0); }
float3 SHEvalLinearL0L1(float4 n) { return unity_AmbientSky.rgb; }
float3 SHEvalLinearL2(float4 n) { return float3(0, 0, 0); }
float2 EncodeViewNormalStereo(float3 n) { return n.xy / (n.z + 1.0) / 1.7777 * 0.5 + 0.5; }
float3 DecodeViewNormalStereo(float4 e) { float2 p = (e.xy * 2.0 - 1.0) * 1.7777; float g = 2.0 / (dot(p, p) + 1.0); return float3(g * p, g - 1.0); }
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
float4 EncodeDepthNormal(float d, float3 n) { return float4(EncodeViewNormalStereo(n), EncodeFloatRG(d)); }
void DecodeDepthNormal(float4 e, out float d, out float3 n) { d = DecodeFloatRG(e.zw); n = DecodeViewNormalStereo(e); }
float3 UIGammaToLinear(float3 c) { float3 low = 0.0849710 * c - 0.000163029, high = c * (c * (c * 0.265885 + 0.736584) - 0.00980184) + 0.00319697; return float3(c.r < 0.0725490 ? low.r : high.r, c.g < 0.0725490 ? low.g : high.g, c.b < 0.0725490 ? low.b : high.b); }
float UnityGet2DClipping(float2 p, float4 r) { float2 inside = step(r.xy, p) * step(p, r.zw); return inside.x * inside.y; }
#endif
`;

/** Shading by the book: what the files of the Standard shader offer to others. */
const STANDARD = /* hlsl */ `
#ifndef HZ_STANDARD
#define HZ_STANDARD
float Pow5(float x) { float s = x * x; return s * s * x; }
float2 Pow5(float2 x) { float2 s = x * x; return s * s * x; }
float3 Pow5(float3 x) { float3 s = x * x; return s * s * x; }
float4 Pow5(float4 x) { float4 s = x * x; return s * s * x; }
float PerceptualRoughnessToRoughness(float p) { return p * p; }
float RoughnessToPerceptualRoughness(float r) { return sqrt(r); }
float SmoothnessToRoughness(float s) { return (1.0 - s) * (1.0 - s); }
float SmoothnessToPerceptualRoughness(float s) { return 1.0 - s; }
float3 FresnelTerm(float3 f0, float c) { return f0 + (1.0 - f0) * Pow5(1.0 - c); }
float3 FresnelLerp(float3 f0, float3 f90, float c) { return lerp(f0, f90, Pow5(1.0 - c)); }
float3 FresnelLerpFast(float3 f0, float3 f90, float c) { float s = (1.0 - c) * (1.0 - c); return lerp(f0, f90, s * s); }
float DisneyDiffuse(float nv, float nl, float lh, float rough) { float edge = 2.0 * lh * lh * rough - 0.5; return (1.0 + edge * Pow5(1.0 - nl)) * (1.0 + edge * Pow5(1.0 - nv)); }
float SmithVisibilityTerm(float nl, float nv, float k) { return 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k) + 1e-5); }
float SmithJointGGXVisibilityTerm(float nl, float nv, float a) { return 0.5 / (nl * (nv * (1.0 - a) + a) + nv * (nl * (1.0 - a) + a) + 1e-5); }
float GGXTerm(float nh, float a) { float s = a * a, d = (nh * s - nh) * nh + 1.0; return 0.31830988618 * s / (d * d + 1e-7); }
float PerceptualRoughnessToSpecPower(float p) { float m = p * p; return max(2.0 / max(1e-4, m * m) - 2.0, 1e-4); }
float NDFBlinnPhongNormalizedTerm(float nh, float n) { return (n + 2.0) * 0.15915494309 * pow(nh, n); }
float DotClamped(float3 a, float3 b) { return saturate(dot(a, b)); }
float LambertTerm(float3 n, float3 l) { return saturate(dot(n, l)); }
float BlinnTerm(float3 n, float3 h) { return saturate(dot(n, h)); }
// Measured: only red counts below target 3.0, which is where shaders are that do not say.
#if SHADER_TARGET < 30
float SpecularStrength(float3 s) { return s.r; }
#else
float SpecularStrength(float3 s) { return max(max(s.r, s.g), s.b); }
#endif
float3 EnergyConservationBetweenDiffuseAndSpecular(float3 albedo, float3 specular, out float rest) { rest = 1.0 - SpecularStrength(specular); return albedo * rest; }
float OneMinusReflectivityFromMetallic(float m) { return 0.96 * (1.0 - m); }
float3 DiffuseAndSpecularFromMetallic(float3 albedo, float m, out float3 specular, out float rest) { specular = lerp(float3(0.04, 0.04, 0.04), albedo, m); rest = OneMinusReflectivityFromMetallic(m); return albedo * rest; }
float3 PreMultiplyAlpha(float3 diffuse, float alpha, float rest, out float shown) {
#ifdef _ALPHAPREMULTIPLY_ON
  shown = 1.0 - rest + alpha * rest; return diffuse * alpha;
#else
  shown = alpha; return diffuse;
#endif
}
float LerpOneTo(float b, float t) { return 1.0 - t + b * t; }
float3 LerpWhiteTo(float3 b, float t) { return 1.0 - t + b * t; }
float3x3 CreateTangentToWorldPerVertex(float3 n, float3 t, float s) { return float3x3(t, cross(n, t) * s, n); }
#endif
`;

/** What a lit shader calls once its surface function is written out: the names and fields are Unity's, which such code spells out. */
const SURFACES = /* hlsl */ `
#ifndef HZ_SURFACES
#define HZ_SURFACES
#ifdef DIRECTIONAL
#define USING_DIRECTIONAL_LIGHT
#endif
float4 _SpecColor;
struct UnityLight { float3 color; float3 dir; float ndotl; };
struct UnityIndirect { float3 diffuse; float3 specular; };
struct UnityGI { UnityLight light; UnityIndirect indirect; };
struct UnityGIInput { UnityLight light; float3 worldPos; float3 worldViewDir; float atten; float3 ambient; float4 lightmapUV; float4 probeHDR[2]; };
struct Unity_GlossyEnvironmentData { float roughness; float3 reflUVW; };
struct SurfaceOutput { float3 Albedo; float3 Normal; float3 Emission; float Specular; float Gloss; float Alpha; };
struct SurfaceOutputStandard { float3 Albedo; float3 Normal; float3 Emission; float Metallic; float Smoothness; float Occlusion; float Alpha; };
struct SurfaceOutputStandardSpecular { float3 Albedo; float3 Specular; float3 Normal; float3 Emission; float Smoothness; float Occlusion; float Alpha; };

float3 ShadeSHPerVertex(float3 n, float3 so_far) {
#if SHADER_TARGET < 30
  return so_far + ShadeSH9(float4(n, 1.0));
#else
  return so_far + SHEvalLinearL2(float4(n, 1.0));
#endif
}
float3 ShadeSHPerPixel(float3 n, float3 so_far, float3 p) {
#if SHADER_TARGET < 30
  return so_far;
#else
  return max(0.0, so_far + SHEvalLinearL0L1(float4(n, 1.0)));
#endif
}
Unity_GlossyEnvironmentData UnityGlossyEnvironmentSetup(float smoothness, float3 view, float3 n, float3 f0) { Unity_GlossyEnvironmentData g; g.roughness = 1.0 - smoothness; g.reflUVW = reflect(-view, n); return g; }
UnityGI UnityGlobalIllumination(UnityGIInput d, float occlusion, float3 n) {
  UnityGI g = (UnityGI)0; g.light = d.light; g.light.color *= d.atten;
#if UNITY_SHOULD_SAMPLE_SH
  g.indirect.diffuse = ShadeSHPerPixel(n, d.ambient, d.worldPos);
#endif
  g.indirect.diffuse *= occlusion; return g;
}
// Nothing is mirrored: URP leaves the cube map that these files read empty.
float3 UnityGI_IndirectSpecular(UnityGIInput d, float occlusion, Unity_GlossyEnvironmentData e) { return float3(0, 0, 0); }
UnityGI UnityGlobalIllumination(UnityGIInput d, float occlusion, float3 n, Unity_GlossyEnvironmentData e) { UnityGI g = UnityGlobalIllumination(d, occlusion, n); g.indirect.specular = UnityGI_IndirectSpecular(d, occlusion, e); return g; }

float4 BRDF1_Unity_PBS(float3 diffuse, float3 specular, float rest, float smoothness, float3 n, float3 view, UnityLight light, UnityIndirect around) {
  float rough = 1.0 - smoothness, a = max(rough * rough, 0.002);
  float3 h = Unity_SafeNormalize(light.dir + view);
  float nv = abs(dot(n, view)), nl = saturate(dot(n, light.dir)), nh = saturate(dot(n, h)), lh = saturate(dot(light.dir, h));
  float shine = SmithJointGGXVisibilityTerm(nl, nv, a) * GGXTerm(nh, a) * 3.14159265359;
#ifdef UNITY_COLORSPACE_GAMMA
  shine = sqrt(max(1e-4, shine));
#endif
  shine = max(0.0, shine * nl) * (any(specular) ? 1.0 : 0.0);
#ifdef _SPECULARHIGHLIGHTS_OFF
  shine = 0.0;
#endif
  float3 c = diffuse * (around.diffuse + light.color * DisneyDiffuse(nv, nl, lh, rough) * nl) + shine * light.color * FresnelTerm(specular, lh)
    + around.specular / (a * a + 1.0) * FresnelLerp(specular, saturate(smoothness + 1.0 - rest).xxx, nv);
  return float4(c, 1.0);
}
// For small devices, and for shaders below target 3.0. Its highlight comes from a texture that is not here; URP gives such shaders no light that would show it.
float4 BRDF3_Unity_PBS(float3 diffuse, float3 specular, float rest, float smoothness, float3 n, float3 view, UnityLight light, UnityIndirect around) {
  float edge = 1.0 - saturate(dot(n, view)); edge *= edge; edge *= edge;
  return float4(diffuse * (light.color * saturate(dot(n, light.dir)) + around.diffuse) + around.specular * lerp(specular, saturate(smoothness + 1.0 - rest).xxx, edge), 1.0);
}
#ifndef UNITY_BRDF_PBS
#if SHADER_TARGET < 30
#define UNITY_BRDF_PBS BRDF3_Unity_PBS
#else
#define UNITY_BRDF_PBS BRDF1_Unity_PBS
#endif
#endif

float4 UnityLambertLight(SurfaceOutput s, UnityLight l) { return float4(s.Albedo * l.color * max(0.0, dot(s.Normal, l.dir)), s.Alpha); }
float4 LightingLambert(SurfaceOutput s, UnityGI g) { float4 c = UnityLambertLight(s, g.light); c.rgb += s.Albedo * g.indirect.diffuse; return c; }
void LightingLambert_GI(SurfaceOutput s, UnityGIInput d, inout UnityGI g) { g = UnityGlobalIllumination(d, 1.0, s.Normal); }
float4 UnityBlinnPhongLight(SurfaceOutput s, float3 view, UnityLight l) { float nh = max(0.0, dot(s.Normal, normalize(l.dir + view))); return float4(l.color * (s.Albedo * max(0.0, dot(s.Normal, l.dir)) + _SpecColor.rgb * pow(nh, s.Specular * 128.0) * s.Gloss), s.Alpha); }
float4 LightingBlinnPhong(SurfaceOutput s, float3 view, UnityGI g) { float4 c = UnityBlinnPhongLight(s, view, g.light); c.rgb += s.Albedo * g.indirect.diffuse; return c; }
void LightingBlinnPhong_GI(SurfaceOutput s, UnityGIInput d, inout UnityGI g) { g = UnityGlobalIllumination(d, 1.0, s.Normal); }
float4 LightingStandard(SurfaceOutputStandard s, float3 view, UnityGI g) {
  float rest, shown; float3 specular, albedo = DiffuseAndSpecularFromMetallic(s.Albedo, s.Metallic, specular, rest);
  albedo = PreMultiplyAlpha(albedo, s.Alpha, rest, shown);
  return float4(UNITY_BRDF_PBS(albedo, specular, rest, s.Smoothness, normalize(s.Normal), view, g.light, g.indirect).rgb, shown);
}
void LightingStandard_GI(SurfaceOutputStandard s, UnityGIInput d, inout UnityGI g) { g = UnityGlobalIllumination(d, s.Occlusion, s.Normal, UnityGlossyEnvironmentSetup(s.Smoothness, d.worldViewDir, s.Normal, s.Albedo)); }
float4 LightingStandardSpecular(SurfaceOutputStandardSpecular s, float3 view, UnityGI g) {
  float rest, shown; float3 albedo = EnergyConservationBetweenDiffuseAndSpecular(s.Albedo, s.Specular, rest);
  albedo = PreMultiplyAlpha(albedo, s.Alpha, rest, shown);
  return float4(UNITY_BRDF_PBS(albedo, s.Specular, rest, s.Smoothness, normalize(s.Normal), view, g.light, g.indirect).rgb, shown);
}
void LightingStandardSpecular_GI(SurfaceOutputStandardSpecular s, UnityGIInput d, inout UnityGI g) { g = UnityGlobalIllumination(d, s.Occlusion, s.Normal, UnityGlossyEnvironmentSetup(s.Smoothness, d.worldViewDir, s.Normal, s.Specular)); }
#endif
`;

const SPRITES = /* hlsl */ `
#ifndef HZ_SPRITES
#define HZ_SPRITES
sampler2D _MainTex, _AlphaTex;
float4 _Color, _RendererColor;
float2 _Flip;
struct appdata_t { float4 vertex : POSITION; float4 color : COLOR; float2 texcoord : TEXCOORD0; };
struct v2f { float4 vertex : SV_POSITION; float4 color : COLOR; float2 texcoord : TEXCOORD0; };
float4 UnityFlipSprite(float3 p, float2 flip) { return float4(p.xy * flip, p.z, 1.0); }
v2f SpriteVert(appdata_t v) {
  v2f o; o.vertex = UnityObjectToClipPos(UnityFlipSprite(v.vertex.xyz, _Flip)); o.texcoord = v.texcoord; o.color = v.color * _Color * _RendererColor;
#ifdef PIXELSNAP_ON
  o.vertex = UnityPixelSnap(o.vertex);
#endif
  return o;
}
float4 SampleSpriteTexture(float2 uv) { return tex2D(_MainTex, uv); }
float4 SpriteFrag(v2f i) : SV_Target { float4 c = SampleSpriteTexture(i.texcoord) * i.color; c.rgb *= c.a; return c; }
#endif
`;

/** By the name of the file. Those that hold nothing for particles still bring the rest in, as Unity's do. */
const all = (names: string, text: string) => names.split(' ').map((n): [string, string] => [`${n}.cginc`, text]);
/** Files of Unity's own of which only what is common to all is here. Who asks for more is told by name what is missing. */
const PARTLY = 'UnityStandardConfig UnityImageBasedLighting UnityDeprecated UnityShadowLibrary UnityGBuffer UnityDeferredLibrary UnityMetaPass UnityStandardInput UnityStandardCore UnityStandardCoreForward UnityStandardCoreForwardSimple UnityStandardMeta UnityStandardShadow UnityStandardParticles UnityStandardParticleInstancing UnityStandardParticleShadow UnityStandardParticleEditor UnityColorGamut UnityCustomRenderTexture UnityShaderUtilities TerrainEngine Tessellation TextCoreProperties UnityUIEFilter';
export const BUILTIN_FILES = new Map([
  ...all('UnityCG UnityUI', CG), ...all('Lighting AutoLight UnityPBSLighting UnityLightingCommon UnityStandardUtils UnityStandardBRDF UnityGlobalIllumination', CG + STANDARD + SURFACES),
  ...all('UnitySprites', CG + SPRITES), ...all(PARTLY, CG + STANDARD + SURFACES),
]);
export const isPartly = (name: string) => PARTLY.split(' ').includes(name.replace(/\.cginc$/, ''));
