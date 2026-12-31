// What the functions make of numbers at and beyond the end of their range. Each square of an 8 x 8 grid shows one of them.
// Left out, as Unity does not agree with itself (measured): saturate of what is no number gives 1 or leaves it, and x / x and atan2(x, x) are settled by the compiler even where x is 0.
Shader "ParticleWeb/Bench/Edges"
{
    Properties { _Z ("Nothing", Float) = 0 _O ("Nothing too", Float) = 0 _N ("Below nothing", Float) = -0.5 _H ("Half", Float) = 0.5 _B ("Big", Float) = 1000000 _Raw ("Raw", Float) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "AlphaTest" }
        Pass
        {
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            float _Z, _O, _N, _H, _B, _Raw;
            struct V { float4 p : SV_POSITION; float2 uv : TEXCOORD0; };
            V vert(float4 p : POSITION, float2 uv : TEXCOORD0) { V o; o.p = TransformObjectToHClip(p.xyz); o.uv = uv; return o; }
            float edge(int k, float x)
            {
                float none = sqrt(_N), lots = _H / _Z, big = _B * _B * _B * _B * _B;
                switch (k)
                {
                    case 0: return smoothstep(_H, _H, x);
                    case 1: return smoothstep(0.8, 0.2, x);
                    case 2: return smoothstep(_Z, _Z, x);
                    case 3: return pow(_N, _H);
                    case 4: return pow(_N, 2);
                    case 5: return pow(_Z, _Z);
                    case 6: return pow(_Z, _H);
                    case 7: return pow(x - 0.5, 3);
                    case 8: return saturate(x * 3 - 1);
                    case 9: return max(none, _H);
                    case 10: return max(_H, none);
                    case 11: return min(none, _H);
                    case 12: return clamp(none, 0.25, 0.75);
                    case 13: return pow(x - 0.5, 0.7);
                    case 14: return sqrt(_N);
                    case 15: return sqrt(x - 0.5);
                    case 16: return log(_Z);
                    case 17: return saturate(log2(x - 0.5) + 3);
                    case 18: return normalize(float3(_Z, _Z, _Z)).x;
                    case 19: return saturate(normalize(float2(_Z, _Z))).x;
                    case 20: return lots;
                    case 21: return -lots;
                    case 22: return saturate(lots);
                    case 23: return none > _H ? 1 : 0;
                    case 24: return none < _H ? 1 : 0;
                    case 25: return step(none, _H);
                    case 26: return step(_H, none);
                    case 27: return lerp(_H, lots, _Z);
                    case 28: return lerp(0.2, 0.8, x * 2);
                    case 29: return clamp(x, 0.7, 0.3);
                    case 30: return fmod(x, _Z);
                    case 31: return fmod(-x, 0.3);
                    case 32: return frac(-x);
                    case 33: return round(x * 5) / 5;
                    case 34: return round(2.5 + _Z) / 4;
                    case 35: return sign(_Z);
                    case 36: return asin(1.5 + _Z);
                    case 37: return acos(x * 3 - 1.5);
                    case 38: return atan2(_Z, _H);
                    case 39: return atan2(x - 0.5, _N);
                    case 40: return exp2(200 + _Z) * _Z;
                    case 41: return big * big;
                    case 42: return big * big * _Z;
                    case 43: return (int)(x * -3) / 3.0 + 1;
                    case 44: return (uint)(x * 5) / 5.0;
                    case 45: return length(float3(big, big, 0));
                    case 46: return distance(x, _H);
                    case 47: return rsqrt(_Z);
                    case 48: return rcp(_Z);
                    case 49: return ceil(-x * 4) / 4 + 1;
                    case 50: return trunc(-x * 4) / 4 + 1;
                    case 51: return any(float2(_Z, none)) ? 1 : 0.2;
                    case 52: return all(float2(_H, x > 0.5)) ? 1 : 0.2;
                    case 53: return reflect(float2(x, 1), normalize(float2(1, 1))).x + 1;
                    case 54: return refract(normalize(float3(x, 1, 0)), float3(0, 1, 0), 1.5).x;
                    case 55: return smoothstep(0.2, 0.8, none);
                    case 56: return floor(x * 4 + 0.0001) / 4;
                    case 57: return dot(float2(none, 1), float2(0, 1));
                    case 58: return _Z / _O;
                    case 59: return isnan(none) ? 1 : 0.2;
                    case 60: return isinf(lots) ? 1 : 0.2;
                    case 61: return SafePositivePow(_N, _H);
                    case 62: return PositivePow(_N, 2);
                    default: return x;
                }
            }
            float4 frag(V i) : SV_Target
            {
                float2 at = i.uv * 8, f = frac(at);
                float v = edge((int)floor(at.x) + 8 * (int)floor(at.y), f.x);
                if (_Raw > 0.5) return float4(v, v, v, 1);
                // Neither of these is left to what the compiler thinks of numbers that are none.
                uint bits = asuint(v), size = bits & 0x7fffffffu;
                if (size > 0x7f800000u) return float4(1, 1, 0, 1);
                if (size > 0x47000000u) return bits >> 31 ? float4(0, 0, 1, 1) : float4(1, 0, 0, 1);
                return float4(v * 0.25 + 0.5, f.y * 0.2, 0, 1);
            }
            ENDHLSL
        }
    }
}
