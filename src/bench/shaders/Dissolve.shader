// A dissolve as effects for games have it: driven by custom data, with a glowing edge, scrolling noise and polar coordinates.
Shader "ParticleWeb/Bench/Dissolve"
{
    Properties
    {
        [Header(Main)] _MainTex ("Main", 2D) = "white" {}
        _Color ("Color", Color) = (1, 1, 1, 1)
        [NoScaleOffset] _NoiseTex ("Noise", 2D) = "gray" {}
        _Speed ("Main xy, Noise zw", Vector) = (0, 0, 0.3, 0.1)
        _Soft ("Softness", Range(0.001, 1)) = 0.1
        _Edge ("Edge", Range(0, 0.5)) = 0.08
        [HDR] _EdgeColor ("Edge Color", Color) = (4, 1.2, 0.2, 1)
        [Toggle(_POLAR)] _Polar ("Polar", Float) = 0
        [KeywordEnum(Custom, Alpha, Slider)] _Source ("Amount from", Float) = 0
        _Amount ("Amount", Range(0, 1)) = 0.5
        [Enum(UnityEngine.Rendering.BlendMode)] _Src ("Src", Float) = 5
        [Enum(UnityEngine.Rendering.BlendMode)] _Dst ("Dst", Float) = 10
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+10" "RenderType" = "Transparent" "IgnoreProjector" = "True" }
        Blend [_Src] [_Dst], One OneMinusSrcAlpha
        ZWrite Off
        Cull Off

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        TEXTURE2D(_MainTex); SAMPLER(sampler_MainTex);
        TEXTURE2D(_NoiseTex); SAMPLER(sampler_NoiseTex);
        CBUFFER_START(UnityPerMaterial)
            float4 _MainTex_ST;
            half4 _Color, _EdgeColor;
            float4 _Speed;
            half _Soft, _Edge, _Amount;
        CBUFFER_END
        float2 Polar(float2 uv)
        {
            float2 d = uv - 0.5;
            return float2(atan2(d.y, d.x) / TWO_PI + 0.5, length(d) * 2);
        }
        ENDHLSL

        Pass
        {
            Name "Forward"
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma shader_feature_local _POLAR
            #pragma shader_feature_local _SOURCE_CUSTOM _SOURCE_ALPHA _SOURCE_SLIDER
            #pragma multi_compile_instancing
            struct Attributes { float4 positionOS : POSITION; half4 color : COLOR; float4 uv : TEXCOORD0; float2 more : TEXCOORD1; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings { float4 positionCS : SV_POSITION; half4 color : COLOR; float2 uv : TEXCOORD0; float2 raw : TEXCOORD1; half amount : TEXCOORD2; UNITY_VERTEX_OUTPUT_STEREO };
            Varyings Vert(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                VertexPositionInputs vertexInput = GetVertexPositionInputs(input.positionOS.xyz);
                output.positionCS = vertexInput.positionCS;
                output.uv = TRANSFORM_TEX(input.uv, _MainTex) + _Speed.xy * _Time.y;
                output.raw = input.uv.xy;
                output.color = input.color * _Color;
            #if defined(_SOURCE_CUSTOM)
                output.amount = input.uv.z;
            #elif defined(_SOURCE_ALPHA)
                output.amount = 1 - input.color.a;
                output.color.a = _Color.a;
            #else
                output.amount = _Amount;
            #endif
                return output;
            }
            half4 Frag(Varyings input) : SV_Target
            {
                float2 uv = input.raw;
            #if _POLAR
                uv = Polar(uv);
            #endif
                half4 c = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, input.uv) * input.color;
                half n = SAMPLE_TEXTURE2D_LOD(_NoiseTex, sampler_NoiseTex, uv + frac(_Speed.zw * _Time.y), 0).r;
                half cut = lerp(-_Soft - _Edge, 1, input.amount);
                half mask = smoothstep(cut, cut + _Soft, n), rim = mask - smoothstep(cut + _Edge, cut + _Edge + _Soft, n);
                clip(c.a * mask - 0.002);
                c.rgb = lerp(c.rgb, _EdgeColor.rgb, saturate(rim));
                c.a *= mask;
                return c;
            }
            ENDHLSL
        }
    }
    FallBack "Hidden/InternalErrorShader"
}
