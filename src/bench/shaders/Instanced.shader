// What the space of the object is when Unity draws the meshes of particles with GPU instancing: that of each particle.
Shader "UPW/Bench/Instanced"
{
    Properties { _Out ("Out", Float) = 0.2 [KeywordEnum(Place, Normal, Back)] _Show ("Show", Float) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Pass
        {
            Tags { "LightMode" = "UniversalForward" }
            ZWrite On Cull Back
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma instancing_options procedural:ParticleInstancingSetup
            #pragma shader_feature_local _SHOW_PLACE _SHOW_NORMAL _SHOW_BACK
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/ParticlesInstancing.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _Out, _Show;
            CBUFFER_END
            struct A { float4 p : POSITION; float3 n : NORMAL; float4 t : TANGENT; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct V { float4 p : SV_POSITION; float3 o : TEXCOORD0; float3 w : TEXCOORD1; float3 n : TEXCOORD2; float3 t : TEXCOORD3; UNITY_VERTEX_INPUT_INSTANCE_ID };
            V vert(A i)
            {
                V o; UNITY_SETUP_INSTANCE_ID(i); UNITY_TRANSFER_INSTANCE_ID(i, o);
                float3 p = i.p.xyz + normalize(i.n) * _Out;
                o.o = p; o.w = TransformObjectToWorld(p); o.p = mul(UNITY_MATRIX_MVP, float4(p, 1));
                o.n = TransformObjectToWorldNormal(i.n); o.t = TransformObjectToWorldDir(i.t.xyz);
                return o;
            }
            half4 frag(V i) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(i);
                #if defined(_SHOW_NORMAL)
                return half4(normalize(i.n) * 0.4 + 0.5 + i.t * 0.1, 1);
                #elif defined(_SHOW_BACK)
                // From the world back again, in the fragment shader.
                return half4(TransformWorldToObject(i.w) * 0.5 + 0.5, 1);
                #else
                return half4(i.o * 0.5 + 0.5, 1);
                #endif
            }
            ENDHLSL
        }
    }
}
