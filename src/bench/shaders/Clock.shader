// Writes to what Unity itself sets, as HLSL lets it: only this stage sees it.
Shader "ParticleWeb/Bench/Clock"
{
    Properties { _Speed ("Speed", Float) = 0.5 }
    SubShader
    {
        Tags { "Queue" = "Transparent" }
        Pass
        {
            ZWrite Off
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            float _Speed;
            struct v2f { float4 vertex : SV_POSITION; float2 uv : TEXCOORD0; float early : TEXCOORD1; };
            v2f vert(appdata_full v) { v2f o; o.early = _Time.y; o.vertex = UnityObjectToClipPos(v.vertex); o.uv = v.texcoord.xy; return o; }
            float wave(float x) { return frac(x + _Time.y); }
            float4 frag(v2f i) : SV_Target
            {
                float before = wave(i.uv.x);
                _Time.y *= _Speed; _Time.x = 0.25;
                return float4(before, wave(i.uv.x), i.uv.y < 0.5 ? frac(i.early) : _Time.x, 1);
            }
            ENDCG
        }
    }
}
