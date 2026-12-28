// Which passes URP draws and in what order, whatever their order here. Each one draws at another place.
Shader "UPW/Bench/Passes"
{
    Properties { _Map ("Map", 2D) = "white" {} _Off ("Offset", Float) = 0.5 }
    SubShader
    {
        Tags { "RenderPipeline" = "HDRenderPipeline" }
        Pass { HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            float4 vert(float4 p : POSITION) : SV_POSITION { return p; }
            float4 frag() : SV_Target { return 1; }
            ENDHLSL }
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha ZWrite Off Cull Off
        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        TEXTURE2D(_Map); SAMPLER(sampler_Map);
        CBUFFER_START(UnityPerMaterial)
        float4 _Map_ST; float _Off;
        CBUFFER_END
        struct A { float4 p : POSITION; float4 c : COLOR; float2 uv : TEXCOORD0; };
        struct V { float4 p : SV_POSITION; float4 c : COLOR; float2 uv : TEXCOORD0; };
        V Move(A i, float2 by) { V o; o.p = TransformObjectToHClip(i.p.xyz); o.p.xy += by * _Off * o.p.w * 0.3; o.c = i.c; o.uv = TRANSFORM_TEX(i.uv, _Map); return o; }
        half4 Paint(V i, half3 tint) { half4 t = SAMPLE_TEXTURE2D(_Map, sampler_Map, i.uv); return half4(t.rgb * tint * i.c.rgb, max(t.a, 0.35) * i.c.a); }
        ENDHLSL
        Pass
        {
            Name "Only" Tags { "LightMode" = "UniversalForwardOnly" }
            Blend One One
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            V vert(A i) { return Move(i, float2(1, 0.6)); }
            half4 frag(V i) : SV_Target { return Paint(i, half3(0.2, 0.3, 1)) * 0.6; }
            ENDHLSL
        }
        Pass
        {
            Name "Forward" Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            V vert(A i) { return Move(i, float2(0, 0)); }
            half4 frag(V i) : SV_Target { return Paint(i, half3(0.2, 1, 0.3)); }
            ENDHLSL
        }
        Pass
        {
            Name "Second" Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            V vert(A i) { return Move(i, float2(-1, 1)); }
            half4 frag(V i) : SV_Target { return 1; }
            ENDHLSL
        }
        Pass
        {
            Name "Custom" Tags { "LightMode" = "MyOwn" }
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            V vert(A i) { return Move(i, float2(1, -1)); }
            half4 frag(V i) : SV_Target { return 1; }
            ENDHLSL
        }
        Pass
        {
            Name "Plain"
            Blend SrcAlpha One
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            V vert(A i) { return Move(i, float2(-1, -0.6)); }
            half4 frag(V i) : SV_Target { return Paint(i, half3(1, 0.2, 0.1)); }
            ENDHLSL
        }
    }
}
