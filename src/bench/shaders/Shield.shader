// Waves in the vertices, a rim, a soft edge against the scene and what is behind it bent.
Shader "ParticleWeb/Bench/Shield"
{
    Properties
    {
        [HDR] _RimColor ("Rim", Color) = (0.2, 1.4, 3, 1)
        _BaseColor ("Base", Color) = (0.1, 0.2, 0.4, 0.35)
        _Power ("Power", Range(0.5, 8)) = 2.5
        _Wave ("Height, Frequency, Speed", Vector) = (0.12, 9, 3, 0)
        _Fade ("Depth Fade", Float) = 0.6
        _Bend ("Bend", Range(0, 0.2)) = 0
        _BumpMap ("Normal Map", 2D) = "bump" {}
        [IntRange] _Rings ("Rings", Range(0, 6)) = 0
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }
        Pass
        {
            Tags { "LightMode" = "UniversalForwardOnly" }
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Back
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"
            sampler2D _BumpMap;
            CBUFFER_START(UnityPerMaterial)
                float4 _RimColor, _BaseColor, _Wave, _BumpMap_ST;
                float _Power, _Fade, _Bend;
                int _Rings;
            CBUFFER_END
            struct appdata { float4 vertex : POSITION; float3 normal : NORMAL; float2 uv : TEXCOORD0; float4 color : COLOR; };
            struct v2f { float4 vertex : SV_POSITION; float3 normal : TEXCOORD0; float3 view : TEXCOORD1; float4 screen : TEXCOORD2; float2 uv : TEXCOORD3; float4 color : COLOR0; float eye : TEXCOORD4; };

            v2f vert(appdata v)
            {
                v2f o;
                float3 world = TransformObjectToWorld(v.vertex.xyz);
                float3 n = TransformObjectToWorldNormal(v.normal);
                world += n * sin(world.y * _Wave.y + _TimeParameters.x * _Wave.z) * _Wave.x;
                o.vertex = TransformWorldToHClip(world);
                o.normal = n;
                o.view = GetWorldSpaceViewDir(world);
                o.screen = ComputeScreenPos(o.vertex);
                o.eye = -TransformWorldToView(world).z;
                o.uv = TRANSFORM_TEX(v.uv, _BumpMap);
                o.color = v.color;
                return o;
            }
            float4 frag(v2f i, bool front : SV_IsFrontFace) : SV_Target
            {
                float2 screen = i.screen.xy / i.screen.w;
                float rim = pow(1 - saturate(dot(normalize(i.normal), normalize(i.view))), _Power);
                float behind = LinearEyeDepth(SampleSceneDepth(screen), _ZBufferParams);
                float touch = _Fade > 0 ? 1 - saturate((behind - i.eye) / _Fade) : 0;
                float4 c = lerp(_BaseColor * i.color, _RimColor, saturate(max(rim, touch)));
                for (int k = 0; k < _Rings; k++) c.rgb += 0.15 * step(0.92, frac(i.uv.y * 3 + k / (float)_Rings)) * (k % 2 == 0 ? float3(1, 0, 0) : float3(0, 1, 0));
                if (_Bend > 0)
                {
                    float3 bump = UnpackNormal(tex2D(_BumpMap, i.uv));
                    c.rgb = lerp(SampleSceneColor(screen + bump.xy * _Bend), c.rgb, c.a);
                    c.a = 1;
                }
                return front ? c : float4(1, 0, 1, 1);
            }
            ENDHLSL
        }
    }
}
