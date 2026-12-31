// The frame of a surface shader once it is written out: rows of the tangent frame packed with the place, macros for lights that are not there, and
// ambient light that comes with multi_compile_fwdbasealpha. As the pass for further lights (ADD) it asks for the way to a point light.
Shader "ParticleWeb/Bench/Packed"
{
    Properties { _BumpMap ("Normal Map", 2D) = "bump" {} }
    SubShader
    {
        Tags { "Queue" = "Transparent" }
        Pass
        {
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #pragma multi_compile_fwdbasealpha noshadow
            #include "UnityCG.cginc"
            #include "Lighting.cginc"
            #include "AutoLight.cginc"
            sampler2D _BumpMap;
            struct v2f
            {
                UNITY_POSITION(pos);
                float2 uv : TEXCOORD0;
                float4 tSpace0 : TEXCOORD1;
                float4 tSpace1 : TEXCOORD2;
                float4 tSpace2 : TEXCOORD3;
                #if UNITY_SHOULD_SAMPLE_SH
                half3 sh : TEXCOORD4;
                #endif
                DECLARE_LIGHT_COORDS(5)
                fixed4 color : COLOR0;
            };
            v2f vert(appdata_full v)
            {
                v2f o;
                UNITY_INITIALIZE_OUTPUT(v2f, o);
                o.pos = UnityObjectToClipPos(v.vertex);
                o.uv = v.texcoord.xy;
                float3 at = mul(unity_ObjectToWorld, v.vertex).xyz, n = UnityObjectToWorldNormal(v.normal), t = UnityObjectToWorldDir(v.tangent.xyz);
                float3 b = cross(n, t) * v.tangent.w * unity_WorldTransformParams.w;
                o.tSpace0 = float4(t.x, b.x, n.x, at.x);
                o.tSpace1 = float4(t.y, b.y, n.y, at.y);
                o.tSpace2 = float4(t.z, b.z, n.z, at.z);
                #if UNITY_SHOULD_SAMPLE_SH
                o.sh = ShadeSHPerVertex(n, 0);
                #endif
                o.color = v.color;
                COMPUTE_LIGHT_COORDS(o);
                return o;
            }
            fixed4 frag(v2f i) : SV_Target
            {
                UNITY_EXTRACT_TBN(i);
                float3 at = float3(i.tSpace0.w, i.tSpace1.w, i.tSpace2.w), bump = UnpackNormal(tex2D(_BumpMap, i.uv));
                float3 n = normalize(float3(dot(_unity_tbn_0, bump), dot(_unity_tbn_1, bump), dot(_unity_tbn_2, bump)));
                UNITY_LIGHT_ATTENUATION(atten, i, at)
                #ifndef USING_DIRECTIONAL_LIGHT
                float3 way = normalize(UnityWorldSpaceLightDir(at));
                #else
                float3 way = _WorldSpaceLightPos0.xyz;
                #endif
                float3 c = (dot(n, way) * 0.5 + 0.5) * atten * float3(0.6, 0.4, 0.2) + (dot(n, way) * 0.5 + 0.5) * _LightColor0.rgb;
                #if UNITY_SHOULD_SAMPLE_SH
                c += ShadeSHPerPixel(n, i.sh, at) * 2;
                #endif
                return fixed4(c + n * 0.2, i.color.a);
            }
            ENDCG
        }
    }
}
