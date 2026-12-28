// Written for the Built-in pipeline, as most free effects are: CGPROGRAM, UnityCG.cginc, a Category, switches without a property.
Shader "UPW/Bench/Classic"
{
    Properties
    {
        _MainTex ("Particle Texture", 2D) = "white" {}
        _TintColor ("Tint Color", Color) = (0.5, 0.5, 0.5, 0.5)
        _Cutoff ("Alpha cutoff", Range(0, 1)) = 0.2
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 0
    }
    Category
    {
        Tags { "Queue" = "Transparent" "IgnoreProjector" = "True" "RenderType" = "Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha
        ColorMask RGB
        Cull [_Cull] Lighting Off ZWrite Off
        Fog { Mode Off }
        SubShader
        {
            Pass
            {
                CGPROGRAM
                #pragma vertex vert
                #pragma fragment frag
                #pragma multi_compile_particles
                #pragma multi_compile_fog
                #pragma shader_feature_local _ RIM_ON
                #pragma shader_feature_local MODE_PLAIN MODE_GRAY MODE_NORMAL MODE_LIGHT MODE_SCREEN MODE_MATH
                #include "UnityCG.cginc"
                #include "Lighting.cginc"
                sampler2D _MainTex; float4 _MainTex_ST; fixed4 _TintColor; fixed _Cutoff;
                float spin;
                struct v2f
                {
                    float4 vertex : SV_POSITION; fixed4 color : COLOR; float2 texcoord : TEXCOORD0;
                    UNITY_FOG_COORDS(1)
                    float3 normal : TEXCOORD2; float3 view : TEXCOORD3; float4 screen : TEXCOORD4;
                };
                v2f vert(appdata_full v)
                {
                    v2f o;
                    UNITY_INITIALIZE_OUTPUT(v2f, o);
                    o.vertex = UnityObjectToClipPos(v.vertex);
                    o.color = v.color;
                    o.texcoord = TRANSFORM_TEX(v.texcoord, _MainTex);
                    o.normal = UnityObjectToWorldNormal(v.normal);
                    o.view = WorldSpaceViewDir(v.vertex);
                    o.screen = ComputeScreenPos(o.vertex);
                    UNITY_TRANSFER_FOG(o, o.vertex);
                    return o;
                }
                fixed4 frag(v2f i) : SV_Target
                {
                    fixed4 t = tex2D(_MainTex, i.texcoord), col = 2.0f * i.color * _TintColor * t;
                    float3 n = normalize(i.normal), view = normalize(i.view);
                #if defined(MODE_GRAY)
                    col.rgb = Luminance(col.rgb);
                #elif defined(MODE_NORMAL)
                    col.rgb = n * 0.5 + 0.5;
                #elif defined(MODE_LIGHT)
                    col.rgb = ShadeSH9(half4(n, 1)) + _LightColor0.rgb + UNITY_LIGHTMODEL_AMBIENT.rgb + unity_FogColor.rgb * 0.25;
                #elif defined(MODE_SCREEN)
                    col.rgb = float3(frac(i.screen.xy / i.screen.w * 4), LinearEyeDepth(i.screen.z / i.screen.w) * 0.1);
                #elif defined(MODE_MATH)
                    spin = i.texcoord.x * UNITY_TWO_PI; spin += 0.5;
                    col.rgb = i.texcoord.y < 0.5 ? GammaToLinearSpace(float3(i.texcoord, 0.5)) : LinearToGammaSpace(float3(i.texcoord, sin(spin) * 0.5 + 0.5));
                #endif
                #ifdef RIM_ON
                    col.rgb += pow(1 - saturate(dot(n, view)), 3) * float3(0.2, 0.6, 1);
                #endif
                    clip(t.a - _Cutoff);
                    UNITY_APPLY_FOG_COLOR(i.fogCoord, col, fixed4(0, 0, 0, 0));
                    return col;
                }
                ENDCG
            }
        }
    }
}
