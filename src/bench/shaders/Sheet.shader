// Shows one of four textures as it is, to tell which of them the sprites of Texture Sheet Animation take the place of.
Shader "ParticleWeb/Bench/Sheet"
{
    Properties
    {
        _MainTex ("Main Tex", 2D) = "white" {}
        _BaseMap ("Base Map", 2D) = "white" {}
        [MainTexture] _Marked ("Marked", 2D) = "white" {}
        _Map ("Map", 2D) = "white" {}
        _Which ("Which", Float) = 0
    }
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
            CBUFFER_START(UnityPerMaterial)
                float4 _MainTex_ST, _BaseMap_ST, _Marked_ST, _Map_ST, _MainTex_TexelSize; float _Which;
            CBUFFER_END
            TEXTURE2D(_MainTex); SAMPLER(sampler_MainTex); TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap); TEXTURE2D(_Marked); SAMPLER(sampler_Marked); TEXTURE2D(_Map); SAMPLER(sampler_Map);
            struct Attributes { float4 position : POSITION; float4 color : COLOR; float2 uv : TEXCOORD0; };
            struct Varyings { float4 position : SV_POSITION; float4 color : COLOR; float2 uv : TEXCOORD0; };
            Varyings vert(Attributes i) { Varyings o; o.position = TransformObjectToHClip(i.position.xyz); o.color = i.color; o.uv = i.uv; return o; }
            half4 frag(Varyings i) : SV_Target
            {
                half4 a = SAMPLE_TEXTURE2D(_MainTex, sampler_MainTex, TRANSFORM_TEX(i.uv, _MainTex)), b = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv), c = SAMPLE_TEXTURE2D(_Marked, sampler_Marked, i.uv), d = SAMPLE_TEXTURE2D(_Map, sampler_Map, i.uv);
                half4 size = half4(_MainTex_TexelSize.zw / 200.0, 0, 1);
                return (_Which < 0.5 ? a : _Which < 1.5 ? b : _Which < 2.5 ? c : _Which < 3.5 ? d : size) * i.color;
            }
            ENDHLSL
        }
    }
}
