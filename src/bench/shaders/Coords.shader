// The eight sets of coordinates a vertex can bring, one strip each.
Shader "UPW/Bench/Coords"
{
    Properties { _Last ("Show the fourth number", Float) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Blend Off ZWrite Off Cull Off
        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            float _Last;
            struct A { float4 p : POSITION; float4 t0 : TEXCOORD0; float4 t1 : TEXCOORD1; float4 t2 : TEXCOORD2; float4 t3 : TEXCOORD3; float4 t4 : TEXCOORD4; float4 t5 : TEXCOORD5; float4 t6 : TEXCOORD6; float4 t7 : TEXCOORD7; };
            struct V { float4 p : SV_POSITION; float2 uv : TEXCOORD8; float4 t0 : TEXCOORD0; float4 t1 : TEXCOORD1; float4 t2 : TEXCOORD2; float4 t3 : TEXCOORD3; float4 t4 : TEXCOORD4; float4 t5 : TEXCOORD5; float4 t6 : TEXCOORD6; float4 t7 : TEXCOORD7; };
            V vert(A i) { V o; o.p = TransformObjectToHClip(i.p.xyz); o.uv = i.t0.xy; o.t0 = i.t0; o.t1 = i.t1; o.t2 = i.t2; o.t3 = i.t3; o.t4 = i.t4; o.t5 = i.t5; o.t6 = i.t6; o.t7 = i.t7; return o; }
            half4 frag(V i) : SV_Target
            {
                float x = i.uv.x * 8;
                float4 v = x < 1 ? i.t0 : x < 2 ? i.t1 : x < 3 ? i.t2 : x < 4 ? i.t3 : x < 5 ? i.t4 : x < 6 ? i.t5 : x < 7 ? i.t6 : i.t7;
                return half4(_Last > 0.5 ? v.www : v.xyz, 1);
            }
            ENDHLSL
        }
    }
}
