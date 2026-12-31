Shader "Bench/Around"
{
    Properties { _Mode ("Mode", Float) = 0 }
    SubShader
    {
        Tags { "Queue"="Geometry" "RenderType"="Opaque" }
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            float _Mode;
            struct appdata { float4 vertex : POSITION; float3 normal : NORMAL; };
            struct v2f { float4 pos : SV_POSITION; float3 normal : TEXCOORD0; float3 world : TEXCOORD1; };
            v2f vert(appdata v) { v2f o; o.pos = UnityObjectToClipPos(v.vertex); o.normal = UnityObjectToWorldNormal(v.normal); o.world = mul(unity_ObjectToWorld, v.vertex).xyz; return o; }
            float4 frag(v2f i) : SV_Target
            {
                float3 n = normalize(i.normal), r = reflect(normalize(i.world - _WorldSpaceCameraPos), n);
                if (_Mode < 0.5) return float4(ShadeSH9(float4(n, 1)), 1);
                if (_Mode < 1.5) return float4(DecodeHDR(UNITY_SAMPLE_TEXCUBE_LOD(unity_SpecCube0, r, 0), unity_SpecCube0_HDR), 1);
                if (_Mode < 2.5) return float4(DecodeHDR(UNITY_SAMPLE_TEXCUBE_LOD(unity_SpecCube0, r, 3), unity_SpecCube0_HDR), 1);
                if (_Mode < 3.5) return float4(n.y > 0.33 ? unity_AmbientSky.rgb : n.y > -0.33 ? unity_AmbientEquator.rgb : unity_AmbientGround.rgb, 1);
                if (_Mode < 4.5) return float4(UNITY_LIGHTMODEL_AMBIENT.rgb, 1);
                return float4(DecodeHDR(UNITY_SAMPLE_TEXCUBE_SAMPLER_LOD(unity_SpecCube1, unity_SpecCube0, r, 0), unity_SpecCube1_HDR), 1);
            }
            ENDCG
        }
    }
}
