// What a shader reads as the depth of the scene, in all the ways there are; and a shell seen from both sides that fades where it touches something.
Shader "ParticleWeb/Bench/SceneDepth"
{
    Properties { _Mode ("Mode", Float) = 0 }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }
        Pass
        {
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            TEXTURE2D(_CameraDepthTexture); SAMPLER(sampler_CameraDepthTexture);
            TEXTURE2D(_CameraOpaqueTexture); SAMPLER(sampler_CameraOpaqueTexture);
            float4 _CameraDepthTexture_TexelSize, _CameraOpaqueTexture_TexelSize;
            float _Mode;
            struct appdata { float4 vertex : POSITION; float3 normal : NORMAL; float4 color : COLOR; };
            struct v2f { float4 vertex : SV_POSITION; float3 normal : TEXCOORD0; float3 world : TEXCOORD1; float4 screen : TEXCOORD2; float4 color : COLOR; };
            v2f vert(appdata v)
            {
                v2f o;
                o.world = TransformObjectToWorld(v.vertex.xyz);
                o.vertex = TransformWorldToHClip(o.world);
                o.normal = TransformObjectToWorldNormal(v.normal);
                o.screen = ComputeScreenPos(o.vertex);
                o.color = v.color;
                return o;
            }
            float Eye(float raw) { return unity_OrthoParams.w > 0.5 ? lerp(_ProjectionParams.z, _ProjectionParams.y, raw) : LinearEyeDepth(raw, _ZBufferParams); }
            float4 frag(v2f i, float face : VFACE) : SV_Target
            {
                float2 uv = i.screen.xy / i.screen.w;
                float raw = SAMPLE_TEXTURE2D(_CameraDepthTexture, sampler_CameraDepthTexture, uv).r;
                if (_Mode < 0.5) return float4(raw, raw * 20, Eye(raw) / 600, 1);
                if (_Mode < 1.5) return float4(LOAD_TEXTURE2D(_CameraDepthTexture, int2(i.vertex.xy)).r * float2(1, 20), 0, 1);
                if (_Mode < 2.5) return float4(_CameraDepthTexture_TexelSize.zw / 1024, _CameraOpaqueTexture_TexelSize.z / 1024, 1);
                if (_Mode < 3.5) return float4(SAMPLE_TEXTURE2D(_CameraOpaqueTexture, sampler_CameraOpaqueTexture, uv).rgb, 1);
                // The shell: a rim on both sides, and a glow where the scene is close behind.
                float3 n = normalize(i.normal) * (face > 0 ? 1 : -1), view = unity_OrthoParams.w > 0.5 ? UNITY_MATRIX_V[2].xyz : normalize(_WorldSpaceCameraPos - i.world);
                float rim = pow(1 - saturate(dot(n, view)), 3), here = -TransformWorldToView(i.world).z, touch = 1 - saturate(abs(Eye(raw) - here) / 0.8);
                return float4(i.color.rgb * (face > 0 ? 1 : 0.6), saturate(rim * 0.6 + touch));
            }
            ENDHLSL
        }
    }
}
