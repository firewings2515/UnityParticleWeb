// Reads a cube map: by where the surface looks, by what it mirrors, smaller ones, and in the older way of writing.
Shader "UPW/Bench/Cube"
{
    Properties { [NoScaleOffset] _Sky ("Sky", Cube) = "" {} [KeywordEnum(Normal, Mirror, Small, Old, Packed, Bumpy)] _How ("How", Float) = 0 _Lod ("Lod", Float) = 0 [NoScaleOffset] [Normal] _Bumps ("Bumps", 2D) = "bump" {} _Strength ("Strength", Float) = 1 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" "RenderType" = "Opaque" }
        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma shader_feature_local _HOW_NORMAL _HOW_MIRROR _HOW_SMALL _HOW_OLD _HOW_PACKED _HOW_BUMPY
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #if defined(_HOW_OLD)
            samplerCUBE _Sky;
            #else
            TEXTURECUBE(_Sky); SAMPLER(sampler_Sky);
            #endif
            TEXTURE2D(_Bumps); SAMPLER(sampler_Bumps);
            float4 _Sky_HDR;
            CBUFFER_START(UnityPerMaterial)
            float _How, _Lod, _Strength;
            CBUFFER_END
            struct A { float4 p : POSITION; float3 n : NORMAL; float4 t : TANGENT; float2 uv : TEXCOORD0; };
            struct V { float4 p : SV_POSITION; float3 n : TEXCOORD0; float3 at : TEXCOORD1; float4 t : TEXCOORD2; float2 uv : TEXCOORD3; };
            V vert(A i) { V o; o.at = TransformObjectToWorld(i.p.xyz); o.p = TransformWorldToHClip(o.at); o.n = TransformObjectToWorldNormal(i.n); o.t = float4(TransformObjectToWorldDir(i.t.xyz), i.t.w * GetOddNegativeScale()); o.uv = i.uv; return o; }
            #if !defined(_HOW_OLD)
            float4 Read(TEXTURECUBE_PARAM(sky, how), float3 d) { return SAMPLE_TEXTURECUBE(sky, how, d); }
            #endif
            float4 frag(V i) : SV_Target
            {
                float3 n = normalize(i.n);
            #if defined(_HOW_MIRROR)
                return float4(Read(TEXTURECUBE_ARGS(_Sky, sampler_Sky), reflect(normalize(i.at - _WorldSpaceCameraPos), n)).rgb, 1);
            #elif defined(_HOW_BUMPY)
                float3 b = UnpackNormalScale(SAMPLE_TEXTURE2D(_Bumps, sampler_Bumps, i.uv), _Strength);
                n = normalize(TransformTangentToWorld(b, half3x3(i.t.xyz, cross(i.n, i.t.xyz) * i.t.w, i.n)));
                return float4(Read(TEXTURECUBE_ARGS(_Sky, sampler_Sky), reflect(-GetWorldSpaceNormalizeViewDir(i.at), n)).rgb, 1);
            #elif defined(_HOW_SMALL)
                return float4(SAMPLE_TEXTURECUBE_LOD(_Sky, sampler_Sky, n, _Lod).rgb, 1);
            #elif defined(_HOW_OLD)
                return float4(texCUBElod(_Sky, float4(n, _Lod)).rgb * 0.5 + texCUBE(_Sky, n).rgb * 0.5, 1);
            #elif defined(_HOW_PACKED)
                return float4(_Sky_HDR.x * 0.5, _Sky_HDR.y * 0.5, _Sky_HDR.w, 1);
            #else
                return float4(Read(TEXTURECUBE_ARGS(_Sky, sampler_Sky), n).rgb, 1);
            #endif
            }
            ENDHLSL
        }
    }
}
