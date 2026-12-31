Shader "Bench/Globals"
{
    Properties { _Tint ("Tint", Color) = (1, 1, 1, 1) }
    SubShader
    {
        Tags { "Queue"="Geometry" }
        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            float4 _Tint;
            // Set by a script for all shaders; the last one by nobody.
            uniform half4 _BenchColor, _BenchVector;
            float _BenchPower; float4x4 _BenchTurn;
            float _BenchNothing;
            struct A { float4 at : POSITION; float2 uv : TEXCOORD0; };
            struct V { float4 at : SV_POSITION; float2 uv : TEXCOORD0; };
            V vert(A i) { V o; o.at = TransformObjectToHClip(i.at.xyz); o.uv = i.uv; return o; }
            half4 frag(V i) : SV_Target
            {
                if (i.uv.y > 0.75) return _BenchColor * _Tint;
                if (i.uv.y > 0.5) return half4(_BenchVector.xyz * i.uv.x, 1);
                if (i.uv.y > 0.25) return half4(mul(_BenchTurn, float4(i.uv, 0.5, 1)).xyz, 1);
                return half4(_BenchPower, i.uv.x * _BenchPower, _BenchNothing, 1);
            }
            ENDHLSL
        }
    }
}
