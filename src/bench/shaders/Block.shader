// Structs declared inside the constant buffer, among its numbers, and used by what comes after it.
Shader "ParticleWeb/Bench/Block"
{
    Properties { _Tint ("Tint", Color) = (1, 0.8, 0.3, 1) _Wave ("Wave", Float) = 6 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Pass
        {
            Tags { "LightMode" = "UniversalForward" }
            Cull Off ZWrite Off Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #define BLOCK_SOFT
            CBUFFER_START(UnityPerMaterial)
                half4 _Tint;
                struct Attributes { float4 position : POSITION; float4 color : COLOR; float2 uv : TEXCOORD0; };
                #ifdef BLOCK_SOFT
                struct Varyings { float4 position : SV_POSITION; float4 color : COLOR; float2 uv : TEXCOORD0, soft : TEXCOORD1; };
                #else
                struct Varyings { float4 position : SV_POSITION; float4 color : COLOR; float2 uv : TEXCOORD0; };
                #endif
                struct Rings { float at[2]; float width; };
                float _Wave;
            CBUFFER_END
            float ring(Rings r, float d) { return saturate(1 - abs(d - r.at[0]) / r.width) + saturate(1 - abs(d - r.at[1]) / r.width); }
            Varyings vert(Attributes i) { Varyings o; o.position = TransformObjectToHClip(i.position.xyz); o.color = i.color; o.uv = i.uv; o.soft = i.uv * 2 - 1; return o; }
            half4 frag(Varyings i) : SV_Target
            {
                Rings r; r.at[0] = 0.4; r.at[1] = 0.8; r.width = 1 / _Wave;
                return half4(_Tint.rgb * i.color.rgb, _Tint.a * ring(r, length(i.soft)));
            }
            ENDHLSL
        }
    }
}
