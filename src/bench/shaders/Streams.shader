// Shows what arrives in the vertices as colours.
Shader "ParticleWeb/Bench/Streams"
{
    Properties
    {
        [Enum(Normal,0,Tangent,1,Color,2,UV0,3,UV1,4,UV2,5,UV3,6,Position,7)] _Which ("Which", Float) = 3
        _Scale ("Scale", Vector) = (1, 1, 1, 1)
        _Bias ("Bias", Vector) = (0, 0, 0, 0)
        [Toggle] _Last ("Show the fourth number", Float) = 0
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Pass
        {
            Tags { "LightMode" = "UniversalForward" }
            Cull [_Cull] ZWrite Off Blend One Zero
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma shader_feature_local _LAST_ON
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float _Which, _Last, _Cull; float4 _Scale, _Bias;
            CBUFFER_END
            struct Attributes { float4 position : POSITION; float3 normal : NORMAL; float4 tangent : TANGENT; float4 color : COLOR; float4 uv0 : TEXCOORD0; float4 uv1 : TEXCOORD1; float4 uv2 : TEXCOORD2; float4 uv3 : TEXCOORD3; };
            struct Varyings { float4 position : SV_POSITION; float4 value : TEXCOORD0; };
            Varyings vert(Attributes i)
            {
                Varyings o;
                o.position = TransformObjectToHClip(i.position.xyz);
                float4 all[8] = { float4(i.normal, 1), i.tangent, i.color, i.uv0, i.uv1, i.uv2, i.uv3, i.position };
                o.value = all[(int)_Which] * _Scale + _Bias;
                return o;
            }
            half4 frag(Varyings i) : SV_Target
            {
            #ifdef _LAST_ON
                return half4(i.value.www, 1);
            #else
                return half4(i.value.xyz, 1);
            #endif
            }
            ENDHLSL
        }
    }
}
