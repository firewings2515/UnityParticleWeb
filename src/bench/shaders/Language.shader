// Corners of HLSL that GLSL sees differently. Each square of a 4 x 4 grid shows one of them.
Shader "ParticleWeb/Bench/Language"
{
    Properties { _V ("Numbers", Vector) = (0.3, 0.6, 0.9, 0.5) _N ("Number", Int) = 7 _M ("Map", 2D) = "" {} }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }
        Pass
        {
            Cull Off ZWrite Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #define SQUARE(n) if (cell == n)
            #define JOIN(a, b) a##b
            #define TWICE(x) ((x) + (x))
            float4 _V; int _N; sampler2D _M; float4 _M_ST, _M_TexelSize;
            static const float3 table[3] = { float3(1, 0, 0), float3(0, 1, 0), float3(0, 0, 1) };
            static float counter = 0;
            struct Pair { float a; float3 b; };
            Pair Make(float a, float3 b) { Pair p; p.a = a; p.b = b; return p; }
            void Both(float v, out float s, inout float t) { s = v * 2; t += v; counter += 0.25; }
            float Over(float v) { return v; } float Over(float2 v) { return v.x + v.y; } float3 Over(float3 v) { return v.zyx; }
            float3 Spin(float3 p, float a) { float s, c; sincos(a, s, c); float3x3 m = float3x3(c, -s, 0, s, c, 0, 0, 0, 1); return mul(m, p); }
            struct A { float4 p : POSITION; float2 uv : TEXCOORD0; uint id : SV_VertexID; };
            struct V { float4 p : SV_POSITION; float2 uv : TEXCOORD0; nointerpolation int pick : TEXCOORD1; };
            V vert(A i) { V o; o.p = TransformObjectToHClip(i.p); o.uv = i.uv; o.pick = 3; return o; }
            half4 frag(V i) : SV_Target
            {
                float2 at = i.uv * 4, f = frac(at);
                int cell = (int)floor(at.x) + 4 * (int)floor(at.y);
                float3 c = 0;
                float2x2 m = { 1, 2, 3, 4 };
                SQUARE(0) c = float3(5 / 2, 5 % 3, -7 % 4 + 3) * 0.3;
                SQUARE(1) c = float3(fmod(-5.5, 2) + 2, frac(-0.3), fmod(f.x * 3, 1));
                SQUARE(2) c = float3(mul(m, f), mul(f, m).x) / 6;
                SQUARE(3) c = float3(m[0][1], m._m10, m[1].y) / 5;
                SQUARE(4) c = f.x > 0.5 ? table[0] : table[2];
                SQUARE(5) c = _V < 0.5 ? 1 : f.y;
                SQUARE(6) { Pair p = Make(f.x, _V.zyx); c = p.b * p.a; }
                SQUARE(7) { float s; float t = 0.1; Both(f.x * 0.4, s, t); Both(0.1, s, t); c = float3(s, t, counter); }
                SQUARE(8) c = float3(Over(f.x), Over(f), Over(float3(0.1, 0.2, f.y)).x);
                SQUARE(9) c = Spin(float3(f - 0.5, 0.5), 0.7) + 0.5;
                SQUARE(10) { for (int k = 0; k < _N; ++k) { if (k == 2) continue; if (k > 5) break; c += table[k % 3] * 0.15; } }
                SQUARE(11) c = tex2D(_M, f).rgb + _M_TexelSize.x * 0.1;
                SQUARE(12) c = float3(TWICE(f.x * 0.3), JOIN(_, V).y, (i.pick & 1) ? 0.8 : 0.1);
                SQUARE(13) c = float3(round(f.x * 4 + 0.5) / 5, sign(f.y - 0.5) * 0.5 + 0.5, (uint)(f.x * 3) >> 1);
                SQUARE(14) { float4 q = 0; q.xz = f; q.w = q.x = q.x * 0.5; c = q.zxw; c.r *= any(f > 0.8) ? 0.2 : 1; }
                SQUARE(15) { switch ((int)(f.x * 3)) { case 0: c = float3(1, 0.5, 0); break; case 1: case 2: c.g = 0.7; break; default: c = 1; break; } c *= smoothstep(1, 0, f.y); }
                return half4(c, 1);
            }
            ENDHLSL
        }
    }
}
