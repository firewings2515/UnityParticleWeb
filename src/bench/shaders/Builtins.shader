// What Unity's own files offer to shaders of the Built-in pipeline, one result to a tile.
Shader "UPW/Bench/Builtins"
{
    Properties { _MainTex ("Texture", 2D) = "white" {} }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" }
        Pass
        {
            Blend One Zero
            Cull Off ZWrite Off
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma shader_feature_local MODE_SHADE MODE_CODE MODE_LIGHTS
            #include "UnityCG.cginc"
            #include "UnityStandardUtils.cginc"
            #include "UnityStandardBRDF.cginc"
            #include "UnityImageBasedLighting.cginc"
            #include "UnityUI.cginc"
            sampler2D _MainTex;
            struct v2f { float4 vertex : SV_POSITION; float2 uv : TEXCOORD0; float3 normal : TEXCOORD1; float depth : TEXCOORD2; };
            v2f vert(appdata_full v)
            {
                v2f o;
                o.vertex = UnityObjectToClipPos(v.vertex);
                o.uv = v.texcoord.xy;
                o.normal = COMPUTE_VIEW_NORMAL;
                o.depth = COMPUTE_DEPTH_01;
                return o;
            }
            float3 tile(int k, float x, float y, v2f i)
            {
                float3 a = float3(x, y, 0.3), spec = 0; float rest = 0, shown = 0;
            #if defined(MODE_SHADE)
                if (k == 0) return FresnelTerm(a, y);
                if (k == 1) return FresnelLerp(a, 1 - a, x);
                if (k == 2) return FresnelLerpFast(a, 1 - a, x);
                if (k == 3) return DisneyDiffuse(x, y, 0.7, 0.6) * 0.5;
                if (k == 4) return SmithJointGGXVisibilityTerm(x, y, 0.4) * 0.2;
                if (k == 5) return GGXTerm(x, 0.1 + y * 0.8) * 0.2;
                if (k == 6) return float3(PerceptualRoughnessToRoughness(x), RoughnessToPerceptualRoughness(y), SmoothnessToRoughness(x));
                if (k == 7) return float3(SmoothnessToPerceptualRoughness(x), SpecularStrength(a), OneMinusReflectivityFromMetallic(y));
                if (k == 8) return DiffuseAndSpecularFromMetallic(a, y, spec, rest);
                if (k == 9) { DiffuseAndSpecularFromMetallic(a, y, spec, rest); return spec * rest; }
                if (k == 10) return EnergyConservationBetweenDiffuseAndSpecular(a, a.zxy * 0.6, rest) * rest;
                if (k == 11) return PreMultiplyAlpha(a, y, 0.7, shown) * shown;
                if (k == 12) return float3(LerpOneTo(x, y), Pow5(x), Pow5(y));
                if (k == 13) return LerpWhiteTo(a, y);
                if (k == 14) return PerceptualRoughnessToSpecPower(0.3 + x * 0.6) * 0.004;
                return CreateTangentToWorldPerVertex(float3(0, 0, 1), float3(1, 0, 0), 1)[1] * x;
            #elif defined(MODE_CODE)
                float3 n = normalize(float3(x - 0.5, y - 0.5, 0.6));
                float4 e = EncodeDepthNormal(x * 0.9, n);
                if (k == 0) return float3(EncodeViewNormalStereo(n), 0);
                if (k == 1) return DecodeViewNormalStereo(e) * 0.5 + 0.5;
                if (k == 2) { DecodeDepthNormal(e, rest, spec); return float3(rest, spec.xy * 0.5 + 0.5); }
                if (k == 3) return UIGammaToLinear(a);
                if (k == 4) return UnityGet2DClipping(float2(x, y), float4(0.2, 0.3, 0.8, 0.6));
                if (k == 5) return i.normal * 0.5 + 0.5;
                if (k == 6) return i.depth * 40;
                if (k == 7) return float3(UNITY_INV_TWO_PI, UNITY_INV_FOUR_PI, UNITY_INV_HALF_PI) * UNITY_FOUR_PI * 0.1;
                if (k == 8) { UNITY_OPAQUE_ALPHA(rest); return rest * x; }
                return DECODE_EYEDEPTH(i.vertex.z) * 0.08;
            #else
                if (k < 4) return ShadeVertexLights(float4(a, 1), float3(0, 1, 0));
                if (k < 8) return SHEvalLinearL2(float4(0, 1, 0, 1));
                return SHEvalLinearL0L1(float4(0, 1, 0, 1));
            #endif
            }
            float4 frag(v2f i) : SV_Target
            {
                float2 at = i.uv * 4, f = frac(at);
                return float4(tile((int)floor(at.x) + 4 * (int)floor(at.y), f.x, f.y, i), 1);
            }
            ENDCG
        }
    }
}
