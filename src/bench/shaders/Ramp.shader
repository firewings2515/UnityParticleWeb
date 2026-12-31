// A Gradient in the shader itself, with the struct and the function of Shader Graph's library, as node editors write it.
Shader "ParticleWeb/Bench/Ramp"
{
    Properties { _Fixed ("Fixed", Float) = 0 }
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
            #include "Packages/com.unity.shadergraph/ShaderGraphLibrary/Functions.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float _Fixed;
            CBUFFER_END
            struct Attributes { float4 position : POSITION; float4 color : COLOR; float2 uv : TEXCOORD0; };
            struct Varyings { float4 position : SV_POSITION; float4 color : COLOR; float2 uv : TEXCOORD0; };
            float4 Pick(Gradient g, float time)
            {
                float3 color = g.colors[0].rgb;
                [unroll] for (int c = 1; c < 8; c++)
                {
                    float at = saturate((time - g.colors[c - 1].w) / (0.00001 + (g.colors[c].w - g.colors[c - 1].w))) * step(c, (float)g.colorsLength - 1);
                    color = lerp(color, g.colors[c].rgb, lerp(at, step(0.01, at), g.type));
                }
                float alpha = g.alphas[0].x;
                for (int a = 1; a < 8; a++)
                {
                    float at = saturate((time - g.alphas[a - 1].y) / (0.00001 + (g.alphas[a].y - g.alphas[a - 1].y))) * step(a, (float)g.alphasLength - 1);
                    alpha = lerp(alpha, g.alphas[a].x, lerp(at, step(0.01, at), g.type));
                }
                return float4(color, alpha);
            }
            Varyings vert(Attributes i) { Varyings o; o.position = TransformObjectToHClip(i.position.xyz); o.color = i.color; o.uv = i.uv; return o; }
            half4 frag(Varyings i) : SV_Target
            {
                Gradient g = NewGradient((int)_Fixed, 3, 2, float4(1, 0.1, 0, 0.1), float4(0.1, 1, 0.3, 0.5), float4(0, 0.2, 1, 0.9), 0, 0, 0, 0, 0, float2(1, 0.2), float2(0.2, 1), 0, 0, 0, 0, 0, 0);
                return Pick(g, i.uv.x) * i.color;
            }
            ENDHLSL
        }
    }
}
