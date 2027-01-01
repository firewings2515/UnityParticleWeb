// Laid out as the code that Unity writes for a Shader Graph: functions for the nodes here, the entry points in files of URP. Written by hand for this bench.
Shader "UPW/Bench/Graph"
{
    Properties
    {
        _Base ("Base", 2D) = "white" {}
        [HDR] _Tint ("Tint", Color) = (1, 1, 1, 1)
        _Mode ("Mode", Float) = 0
        _Push ("Push", Float) = 0
        _Metal ("Metallic", Range(0, 1)) = 0
        _Smooth ("Smoothness", Range(0, 1)) = 0.5
        [NonModifiableTextureData] [NoScaleOffset] _Node_Texture ("Texture2D", 2D) = "white" {}
        [HideInInspector] [NoScaleOffset] unity_Lightmaps ("unity_Lightmaps", 2DArray) = "" {}
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "RenderType" = "Transparent" "ShaderGraphShader" = "true" }
        Pass
        {
            Name "Universal Forward"
            Tags
            {
                // LightMode: <None>
            }
            Cull Off
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite On
            HLSLPROGRAM
            #pragma target 2.0
            #pragma multi_compile_instancing
            #pragma instancing_options renderinglayer
            #pragma vertex vert
            #pragma fragment frag
            #define GRAPH_KIND 0
            #define _SURFACE_TYPE_TRANSPARENT 1
            #pragma shader_feature_local_fragment _ _ALPHATEST_ON
            #define ATTRIBUTES_NEED_NORMAL
            #define ATTRIBUTES_NEED_TANGENT
            #define ATTRIBUTES_NEED_TEXCOORD0
            #define ATTRIBUTES_NEED_COLOR
            #define FEATURES_GRAPH_VERTEX_NORMAL_OUTPUT
            #define FEATURES_GRAPH_VERTEX_TANGENT_OUTPUT
            #define VARYINGS_NEED_POSITION_WS
            #define VARYINGS_NEED_NORMAL_WS
            #define VARYINGS_NEED_TANGENT_WS
            #define VARYINGS_NEED_TEXCOORD0
            #define VARYINGS_NEED_COLOR
            #define VARYINGS_NEED_CULLFACE
            #define FEATURES_GRAPH_VERTEX
            #if GRAPH_KIND
            #define _NORMALMAP 1
            #define _NORMAL_DROPOFF_TS 1
            #define SHADERPASS SHADERPASS_FORWARD
            #else
            #define SHADERPASS SHADERPASS_UNLIT
            #endif
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Color.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Texture.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Hashes.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Input.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/TextureStack.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/DebugMipmapStreamingMacros.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/ShaderGraphFunctions.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DBuffer.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/Editor/ShaderGraph/Includes/ShaderPass.hlsl"

            struct Attributes
            {
                float3 positionOS : POSITION; float3 normalOS : NORMAL; float4 tangentOS : TANGENT; float4 uv0 : TEXCOORD0; float4 color : COLOR;
                #if UNITY_ANY_INSTANCING_ENABLED || defined(ATTRIBUTES_NEED_INSTANCEID)
                uint instanceID : INSTANCEID_SEMANTIC;
                #endif
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION; float3 positionWS; float3 normalWS; float4 tangentWS; float4 texCoord0; float4 color; float2 Custom;
                #if GRAPH_KIND
                float3 sh; float4 fogFactorAndVertexLight;
                #endif
                #if UNITY_ANY_INSTANCING_ENABLED || defined(VARYINGS_NEED_INSTANCEID)
                uint instanceID : CUSTOM_INSTANCE_ID;
                #endif
                #if defined(SHADER_STAGE_FRAGMENT) && defined(VARYINGS_NEED_CULLFACE)
                FRONT_FACE_TYPE cullFace : FRONT_FACE_SEMANTIC;
                #endif
            };
            struct SurfaceDescriptionInputs { float3 TangentSpaceNormal; float3 WorldSpacePosition; float4 uv0; float4 VertexColor; float FaceSign; float2 Custom; };
            struct VertexDescriptionInputs { float3 ObjectSpaceNormal; float3 ObjectSpaceTangent; float3 ObjectSpacePosition; float4 uv0; };
            struct PackedVaryings
            {
                float4 positionCS : SV_POSITION; float4 tangentWS : INTERP0; float4 texCoord0 : INTERP1; float4 color : INTERP2; float4 packed_positionWS_CustomX : INTERP3; float4 packed_normalWS_CustomY : INTERP4;
                #if GRAPH_KIND
                float3 sh : INTERP5; float4 fogFactorAndVertexLight : INTERP6;
                #endif
                #if UNITY_ANY_INSTANCING_ENABLED || defined(VARYINGS_NEED_INSTANCEID)
                uint instanceID : CUSTOM_INSTANCE_ID;
                #endif
                #if defined(SHADER_STAGE_FRAGMENT) && defined(VARYINGS_NEED_CULLFACE)
                FRONT_FACE_TYPE cullFace : FRONT_FACE_SEMANTIC;
                #endif
            };
            PackedVaryings PackVaryings(Varyings input)
            {
                PackedVaryings output;
                ZERO_INITIALIZE(PackedVaryings, output);
                output.positionCS = input.positionCS; output.tangentWS.xyzw = input.tangentWS; output.texCoord0.xyzw = input.texCoord0; output.color.xyzw = input.color;
                output.packed_positionWS_CustomX = float4(input.positionWS, input.Custom.x); output.packed_normalWS_CustomY = float4(input.normalWS, input.Custom.y);
                #if GRAPH_KIND
                output.sh = input.sh; output.fogFactorAndVertexLight.xyzw = input.fogFactorAndVertexLight;
                #endif
                #if UNITY_ANY_INSTANCING_ENABLED || defined(VARYINGS_NEED_INSTANCEID)
                output.instanceID = input.instanceID;
                #endif
                #if defined(SHADER_STAGE_FRAGMENT) && defined(VARYINGS_NEED_CULLFACE)
                output.cullFace = input.cullFace;
                #endif
                return output;
            }
            Varyings UnpackVaryings(PackedVaryings input)
            {
                Varyings output;
                output.positionCS = input.positionCS; output.tangentWS = input.tangentWS.xyzw; output.texCoord0 = input.texCoord0.xyzw; output.color = input.color.xyzw;
                output.positionWS = input.packed_positionWS_CustomX.xyz; output.normalWS = input.packed_normalWS_CustomY.xyz; output.Custom = float2(input.packed_positionWS_CustomX.w, input.packed_normalWS_CustomY.w);
                #if GRAPH_KIND
                output.sh = input.sh; output.fogFactorAndVertexLight = input.fogFactorAndVertexLight.xyzw;
                #endif
                #if UNITY_ANY_INSTANCING_ENABLED || defined(VARYINGS_NEED_INSTANCEID)
                output.instanceID = input.instanceID;
                #endif
                #if defined(SHADER_STAGE_FRAGMENT) && defined(VARYINGS_NEED_CULLFACE)
                output.cullFace = input.cullFace;
                #endif
                return output;
            }

            CBUFFER_START(UnityPerMaterial)
            float4 _Base_ST, _Base_TexelSize, _Node_Texture_TexelSize, _Tint; float _Mode, _Push, _Metal, _Smooth;
            UNITY_TEXTURE_STREAMING_DEBUG_VARS;
            CBUFFER_END
            SAMPLER(SamplerState_Linear_Clamp); SAMPLER(SamplerState_Linear_Mirror); SAMPLER(SamplerState_Linear_Repeat);
            TEXTURE2D(_Base); SAMPLER(sampler_Base);
            TEXTURE2D(_Node_Texture); SAMPLER(sampler_Node_Texture);

            // A subgraph: a picture and a sampler handed through two functions.
            struct Bindings_Inner { half4 uv0; };
            void SG_Inner(UnityTexture2D Map, UnitySamplerState How, float2 Shift, Bindings_Inner IN, out float4 Out)
            {
                UnityTexture2D Same = Map;
                Out = SAMPLE_TEXTURE2D(Same.tex, How.samplerstate, Same.GetTransformedUV(IN.uv0.xy) + Shift);
                if (Same.hdrDecode.x > 0) Out = DecodeHDRSample(Out, Same.hdrDecode);
            }
            void SG_Outer(UnityTexture2D Map, UnitySamplerState How, float2 Shift, Bindings_Inner IN, out float4 Out) { SG_Inner(Map, How, Shift, IN, Out); }
            void Unity_SplitTextureTransform_float(UnityTexture2D In, out float2 Tiling, out float2 Offset, out UnityTexture2D TextureOnly)
            {
                Tiling = In.scaleTranslate.xy; Offset = In.scaleTranslate.zw; TextureOnly = In; TextureOnly.scaleTranslate = float4(1, 1, 0, 0);
            }

            struct VertexDescription { float3 Position; float3 Normal; float3 Tangent; float2 Custom; };
            VertexDescription VertexDescriptionFunction(VertexDescriptionInputs IN)
            {
                VertexDescription description = (VertexDescription)0;
                description.Position = IN.ObjectSpacePosition + IN.ObjectSpaceNormal * (_Push * sin(IN.uv0.y * 6.28318530718));
                description.Normal = IN.ObjectSpaceNormal; description.Tangent = IN.ObjectSpaceTangent; description.Custom = IN.uv0.xy * 2.0 - 1.0;
                return description;
            }
            #ifdef FEATURES_GRAPH_VERTEX
            Varyings CustomInterpolatorPassThroughFunc(inout Varyings output, VertexDescription input) { output.Custom = input.Custom; return output; }
            #define CUSTOMINTERPOLATOR_VARYPASSTHROUGH_FUNC
            #endif

            struct SurfaceDescription { float3 BaseColor; float3 NormalTS; float3 Emission; float Metallic; float3 Specular; float Smoothness; float Occlusion; float Alpha; float AlphaClipThreshold; };
            SurfaceDescription SurfaceDescriptionFunction(SurfaceDescriptionInputs IN)
            {
                SurfaceDescription surface = (SurfaceDescription)0;
                UnityTexture2D Base = UnityBuildTexture2DStruct(_Base), Node = UnityBuildTexture2DStructNoScale(_Node_Texture);
                float4 Tint = IsGammaSpace() ? LinearToSRGB(_Tint) : _Tint, Color;
                Bindings_Inner Inner; Inner.uv0 = IN.uv0;
                surface.NormalTS = IN.TangentSpaceNormal; surface.Alpha = 1.0;
                if (_Mode < 0.5) SG_Outer(Base, UnityBuildSamplerStateStruct(sampler_Base), float2(0, 0), Inner, Color);
                else if (_Mode < 1.5) SG_Outer(Base, UnityBuildSamplerStateStruct(SamplerState_Linear_Clamp), float2(0.3, 0.2), Inner, Color);
                else if (_Mode < 2.5) SG_Outer(Node, UnityBuildSamplerStateStruct(Node.samplerstate), float2(0, 0), Inner, Color);
                else if (_Mode < 3.5)
                {
                    float2 Tiling, Offset; UnityTexture2D Only;
                    Unity_SplitTextureTransform_float(Base, Tiling, Offset, Only);
                    Color = SAMPLE_TEXTURE2D(Only.tex, Only.samplerstate, Only.GetTransformedUV(IN.uv0.xy)) * float4(frac(Tiling), Offset.x, 1);
                }
                else if (_Mode < 4.5)
                {
                    // The hash of the noise nodes, below zero too.
                    float One; float2 Two; float3 Three; float2 At = floor(IN.uv0.xy * 8.0) - 3.0;
                    Hash_Tchou_2_1_float(At, One); Hash_Tchou_2_2_float(At, Two); Hash_Tchou_3_3_float(float3(At, 5), Three);
                    Color = float4(IN.uv0.x < 0.5 ? float3(One, Two) : Three, 1);
                }
                else if (_Mode < 4.75) SG_Outer(Base, UnityBuildSamplerStateStruct(SamplerState_Linear_Mirror), float2(-0.8, 0.7), Inner, Color);
                else if (_Mode < 4.85) SG_Outer(Base, UnityBuildSamplerStateStruct(SamplerState_Linear_Repeat), float2(-0.8, 0.7), Inner, Color);
                else if (_Mode < 5.5) Color = float4(IN.Custom * 0.5 + 0.5, IN.FaceSign > 0.0 ? 1.0 : 0.0, 1);
                else { Color = float4(Tint.rgb, 1); surface.NormalTS = normalize(float3(IN.Custom.x * 0.6, 0.3, 1.0)); }
                Color *= IN.VertexColor * (_Mode < 5.5 ? Tint : 1);
                surface.BaseColor = Color.rgb; surface.Alpha = Color.a; surface.AlphaClipThreshold = 0.5;
                surface.Metallic = _Metal; surface.Smoothness = _Smooth; surface.Occlusion = 1; surface.Emission = _Mode > 5.5 ? 0.05 : 0.0;
                return surface;
            }
            VertexDescriptionInputs BuildVertexDescriptionInputs(Attributes input)
            {
                VertexDescriptionInputs output;
                ZERO_INITIALIZE(VertexDescriptionInputs, output);
                output.ObjectSpaceNormal = input.normalOS; output.ObjectSpaceTangent = input.tangentOS.xyz; output.ObjectSpacePosition = input.positionOS; output.uv0 = input.uv0;
                return output;
            }
            SurfaceDescriptionInputs BuildSurfaceDescriptionInputs(Varyings input)
            {
                SurfaceDescriptionInputs output;
                ZERO_INITIALIZE(SurfaceDescriptionInputs, output);
                output.Custom = input.Custom; output.TangentSpaceNormal = float3(0.0f, 0.0f, 1.0f); output.WorldSpacePosition = input.positionWS; output.uv0 = input.texCoord0; output.VertexColor = input.color;
                #if defined(SHADER_STAGE_FRAGMENT) && defined(VARYINGS_NEED_CULLFACE)
                output.FaceSign = IS_FRONT_VFACE(input.cullFace, true, false);
                #endif
                return output;
            }
            #include "Packages/com.unity.render-pipelines.universal/Editor/ShaderGraph/Includes/Varyings.hlsl"
            #if GRAPH_KIND
            #include "Packages/com.unity.render-pipelines.universal/Editor/ShaderGraph/Includes/PBRForwardPass.hlsl"
            #else
            #include "Packages/com.unity.render-pipelines.universal/Editor/ShaderGraph/Includes/UnlitPass.hlsl"
            #endif
            ENDHLSL
        }
    }
}
