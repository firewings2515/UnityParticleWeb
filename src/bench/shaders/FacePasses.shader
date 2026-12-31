// The inside first and then the outside, each a pass with a cull mode of its own.
Shader "UPW/Bench/FacePasses"
{
    Properties { _Size ("Size", Float) = 1 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha ZWrite Off
        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
        float _Size;
        CBUFFER_END
        float4 vert(float4 p : POSITION) : SV_POSITION { return TransformObjectToHClip(p.xyz * _Size); }
        half4 frag(float4 p : SV_POSITION, half face : VFACE) : SV_Target { return face > 0 ? half4(1, 0.1, 0, 0.6) : half4(0, 0.1, 1, 0.8); }
        ENDHLSL
        Pass { Cull Front HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            ENDHLSL }
        Pass { Tags { "LightMode" = "UniversalForward" } Cull Back HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            ENDHLSL }
    }
}
