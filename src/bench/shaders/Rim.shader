// A rim that a direction in the material holds back, with that direction taken in one space after another.
Shader "ParticleWeb/Bench/Rim"
{
    Properties
    {
        _Which ("Which", Float) = 0
        _Light ("Light", Vector) = (0.4, 0.7, -0.6, 0)
        _Cull ("Cull", Float) = 2
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Pass
        {
            Tags { "LightMode" = "UniversalForward" }
            Cull [_Cull] ZWrite On Blend One Zero
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma instancing_options procedural:ParticleInstancingSetup
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/ParticlesInstancing.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float _Which, _Cull; float4 _Light;
            CBUFFER_END
            struct A { float4 p : POSITION; float3 n : NORMAL; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct V { float4 p : SV_POSITION; float3 w : TEXCOORD0; float3 n : TEXCOORD1; float3 o : TEXCOORD2; float3 q : TEXCOORD3; UNITY_VERTEX_INPUT_INSTANCE_ID };
            V vert(A i)
            {
                V o; UNITY_SETUP_INSTANCE_ID(i); UNITY_TRANSFER_INSTANCE_ID(i, o);
                o.w = TransformObjectToWorld(i.p.xyz); o.p = TransformWorldToHClip(o.w);
                o.n = TransformObjectToWorldNormal(i.n); o.o = i.n; o.q = i.p.xyz;
                return o;
            }
            half4 frag(V i) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(i);
                int which = (int)_Which;
                float3 n = normalize(i.n), l = normalize(_Light.xyz), v = normalize(_WorldSpaceCameraPos - i.w);
                if (which == 1) l = TransformObjectToWorldDir(l);
                else if (which == 2) n = normalize(i.o);
                else if (which == 3) { n = normalize(i.o); l = TransformWorldToObjectDir(l); }
                else if (which == 4) n = TransformWorldToViewDir(n, true);
                else if (which == 5) l = mul((float3x3)UNITY_MATRIX_I_V, l);
                else if (which == 6) l = mul((float3x3)unity_WorldToCamera, l);
                else if (which == 7) l = mul((float3x3)unity_CameraToWorld, l);
                else if (which == 8) l = mul(l, (float3x3)UNITY_MATRIX_V);
                else if (which == 9) l = normalize(mul(l, (float3x3)UNITY_MATRIX_MV));
                else if (which == 10) { n = normalize(i.o); v = normalize(TransformWorldToObject(_WorldSpaceCameraPos) - i.q); }
                else if (which == 11) n = normalize(cross(ddy(i.w), ddx(i.w)));
                else if (which == 12) v = GetViewForwardDir();
                else if (which == 13) v = normalize(UNITY_MATRIX_V[2].xyz);
                else if (which == 14) l = normalize(_Light.xyz - i.w);
                else if (which == 15) l = normalize(_Light.xyz - GetObjectToWorldMatrix()._m03_m13_m23);
                float facing = dot(n, v), side = dot(n, l) * 0.5 + 0.5;
                float rim = pow(saturate(1.0 - facing), 2.0);
                return half4(rim * side, side, saturate(facing * 0.5 + 0.5), 1);
            }
            ENDHLSL
        }
    }
}
