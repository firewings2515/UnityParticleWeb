// URP's own lighting functions, called from a shader of one's own.
Shader "UPW/Bench/Shine"
{
    Properties
    {
        [MainColor] _BaseColor ("Color", Color) = (0.8, 0.5, 0.3, 1)
        _Metallic ("Metallic", Range(0, 1)) = 0
        _Smoothness ("Smoothness", Range(0, 1)) = 0.5
        [KeywordEnum(Pbr, Blinn, Hand, Unlit)] _How ("How", Float) = 0
        [HDR] _Glow ("Emission", Color) = (0, 0, 0, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha ZWrite On
        Pass
        {
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma shader_feature_local _HOW_PBR _HOW_BLINN _HOW_HAND _HOW_UNLIT
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float4 _BaseColor, _Glow; float _Metallic, _Smoothness;
            CBUFFER_END
            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float4 color : COLOR; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 positionWS : TEXCOORD0; float3 normalWS : TEXCOORD1; float4 color : COLOR; };
            Varyings vert(Attributes i)
            {
                Varyings o;
                VertexPositionInputs p = GetVertexPositionInputs(i.positionOS.xyz);
                o.positionCS = p.positionCS; o.positionWS = p.positionWS; o.normalWS = GetVertexNormalInputs(i.normalOS).normalWS; o.color = i.color;
                return o;
            }
            half4 frag(Varyings i) : SV_Target
            {
                InputData input = (InputData)0;
                input.positionWS = i.positionWS; input.normalWS = normalize(i.normalWS); input.viewDirectionWS = GetWorldSpaceNormalizeViewDir(i.positionWS);
                input.bakedGI = SampleSH(input.normalWS); input.shadowMask = 1;
                SurfaceData s = (SurfaceData)0;
                s.albedo = _BaseColor.rgb * i.color.rgb; s.alpha = _BaseColor.a * i.color.a; s.metallic = _Metallic; s.smoothness = _Smoothness; s.occlusion = 1; s.emission = _Glow.rgb; s.specular = 0.3; s.normalTS = half3(0, 0, 1);
            #if defined(_HOW_PBR)
                return UniversalFragmentPBR(input, s);
            #elif defined(_HOW_BLINN)
                return UniversalFragmentBlinnPhong(input, s);
            #elif defined(_HOW_HAND)
                Light l = GetMainLight();
                half3 lit = LightingLambert(l.color * l.distanceAttenuation * l.shadowAttenuation, l.direction, input.normalWS) + LightingSpecular(l.color, l.direction, input.normalWS, input.viewDirectionWS, half4(0.5, 0.5, 0.5, 1), 20);
                return half4(s.albedo * (lit + input.bakedGI), s.alpha);
            #else
                return half4(s.albedo + s.emission, s.alpha);
            #endif
            }
            ENDHLSL
        }
    }
}
