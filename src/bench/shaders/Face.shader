// Which side of a triangle is seen, by each of the ways to ask: red from the front, blue from behind.
Shader "UPW/Bench/Face"
{
    Properties { [KeywordEnum(Vface, System, Macro)] _Ask ("Ask", Float) = 0 [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 0 _Clear ("Clear", Range(0, 1)) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Pass
        {
            Blend SrcAlpha OneMinusSrcAlpha ZWrite Off Cull [_Cull]
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma shader_feature_local _ASK_VFACE _ASK_SYSTEM _ASK_MACRO
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            CBUFFER_START(UnityPerMaterial)
            float _Ask, _Cull, _Clear;
            CBUFFER_END
            float4 vert(float4 p : POSITION) : SV_POSITION { return TransformObjectToHClip(p.xyz); }
            half4 Side(bool front) { return half4(front ? 1 : 0, 0.1, front ? 0 : 1, lerp(1, front ? 0.8 : 0.2, _Clear)); }
            #if defined(_ASK_SYSTEM)
            half4 frag(float4 p : SV_POSITION, bool face : SV_IsFrontFace) : SV_Target { return Side(face); }
            #elif defined(_ASK_MACRO)
            half4 frag(float4 p : SV_POSITION, FRONT_FACE_TYPE face : FRONT_FACE_SEMANTIC) : SV_Target { return Side(IS_FRONT_VFACE(face, true, false)); }
            #else
            half4 frag(float4 p : SV_POSITION, half face : VFACE) : SV_Target { return Side(face > 0); }
            #endif
            ENDHLSL
        }
    }
}
