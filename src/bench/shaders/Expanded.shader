// A lit shader of the Built-in pipeline as it looks once its surface function has been written out into a vertex and a fragment program.
// No light of URP's reaches it: the right half brings one of its own.
Shader "UPW/Bench/Expanded"
{
    Properties { _MainTex ("Texture", 2D) = "white" {} _Tint ("Tint", Color) = (0.9, 0.5, 0.3, 1) _SpecColor ("Specular", Color) = (0.4, 0.7, 0.5, 1) _Own ("Own Light", Float) = 1 }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" }
        Pass
        {
            Blend One Zero
            Cull Off ZWrite Off
            CGPROGRAM
            #pragma vertex vert_surf
            #pragma fragment frag_surf
            #pragma multi_compile_fog
            #pragma multi_compile_fwdbase
            #pragma shader_feature_local MODE_LAMBERT MODE_BLINN MODE_STANDARD MODE_SPECULAR
            #include "HLSLSupport.cginc"
            #include "UnityShaderVariables.cginc"
            #include "UnityShaderUtilities.cginc"
            #include "UnityCG.cginc"
            #include "Lighting.cginc"
            #include "UnityPBSLighting.cginc"
            #include "AutoLight.cginc"
            #define INTERNAL_DATA
            #define WorldReflectionVector(data,normal) data.worldRefl
            #define WorldNormalVector(data,normal) normal
            sampler2D _MainTex; float4 _MainTex_ST, _Tint; float _Own;
            struct Input { float2 uv; float4 color; };
            #if defined(MODE_STANDARD)
            #define OUTPUT SurfaceOutputStandard
            #elif defined(MODE_SPECULAR)
            #define OUTPUT SurfaceOutputStandardSpecular
            #else
            #define OUTPUT SurfaceOutput
            #endif
            void surf(Input IN, inout OUTPUT o)
            {
                o.Albedo = _Tint.rgb * IN.color.rgb;
                o.Alpha = 1;
                o.Emission = float3(0, 0.02, 0.05);
            #if defined(MODE_STANDARD)
                o.Metallic = floor(IN.uv.y * 4) / 4; o.Smoothness = 0.2 + 0.6 * frac(IN.uv.y * 4); o.Occlusion = 0.8;
            #elif defined(MODE_SPECULAR)
                o.Specular = _SpecColor.rgb * IN.uv.y; o.Smoothness = 0.2 + 0.6 * frac(IN.uv.y * 4); o.Occlusion = 0.8;
            #else
                o.Specular = 0.1 + IN.uv.y * 0.6; o.Gloss = 0.8;
            #endif
            }
            struct v2f_surf
            {
                UNITY_POSITION(pos);
                float2 pack0 : TEXCOORD0;
                float3 worldNormal : TEXCOORD1;
                float3 worldPos : TEXCOORD2;
                fixed4 color : COLOR0;
            #if UNITY_SHOULD_SAMPLE_SH
                half3 sh : TEXCOORD3;
            #endif
                UNITY_FOG_COORDS(4)
                UNITY_SHADOW_COORDS(5)
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };
            v2f_surf vert_surf(appdata_full v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                v2f_surf o;
                UNITY_INITIALIZE_OUTPUT(v2f_surf, o);
                UNITY_TRANSFER_INSTANCE_ID(v, o);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.pos = UnityObjectToClipPos(v.vertex);
                o.pack0.xy = TRANSFORM_TEX(v.texcoord, _MainTex);
                o.worldPos.xyz = mul(unity_ObjectToWorld, v.vertex).xyz;
                o.worldNormal = UnityObjectToWorldNormal(v.normal);
                o.color = v.color;
            #ifndef LIGHTMAP_ON
              #if UNITY_SHOULD_SAMPLE_SH && !UNITY_SAMPLE_FULL_SH_PER_PIXEL
                o.sh = 0;
                #ifdef VERTEXLIGHT_ON
                o.sh += Shade4PointLights(unity_4LightPosX0, unity_4LightPosY0, unity_4LightPosZ0, unity_LightColor[0].rgb, unity_LightColor[1].rgb, unity_LightColor[2].rgb, unity_LightColor[3].rgb, unity_4LightAtten0, o.worldPos, o.worldNormal);
                #endif
                o.sh = ShadeSHPerVertex(o.worldNormal, o.sh);
              #endif
            #endif
                UNITY_TRANSFER_LIGHTING(o, v.texcoord1.xy);
            #ifdef FOG_COMBINED_WITH_TSPACE
                UNITY_TRANSFER_FOG_COMBINED_WITH_TSPACE(o, o.pos);
            #elif defined(FOG_COMBINED_WITH_WORLD_POS)
                UNITY_TRANSFER_FOG_COMBINED_WITH_WORLD_POS(o, o.pos);
            #else
                UNITY_TRANSFER_FOG(o, o.pos);
            #endif
                return o;
            }
            fixed4 frag_surf(v2f_surf IN) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(IN);
                Input surfIN;
            #ifdef FOG_COMBINED_WITH_TSPACE
                UNITY_EXTRACT_FOG_FROM_TSPACE(IN);
            #elif defined(FOG_COMBINED_WITH_WORLD_POS)
                UNITY_EXTRACT_FOG_FROM_WORLD_POS(IN);
            #else
                UNITY_EXTRACT_FOG(IN);
            #endif
                UNITY_INITIALIZE_OUTPUT(Input, surfIN);
                surfIN.uv = IN.pack0.xy;
                surfIN.color = IN.color;
                float3 worldPos = IN.worldPos.xyz;
            #ifndef USING_DIRECTIONAL_LIGHT
                fixed3 lightDir = normalize(UnityWorldSpaceLightDir(worldPos));
            #else
                fixed3 lightDir = _WorldSpaceLightPos0.xyz;
            #endif
                float3 worldViewDir = normalize(UnityWorldSpaceViewDir(worldPos));
            #ifdef UNITY_COMPILER_HLSL
                OUTPUT o = (OUTPUT)0;
            #else
                OUTPUT o;
            #endif
                o.Normal = normalize(IN.worldNormal + float3(IN.pack0.xy - 0.5, 0));
                surf(surfIN, o);
                UNITY_LIGHT_ATTENUATION(atten, IN, worldPos)
                fixed4 c = 0;
                UnityGI gi;
                UNITY_INITIALIZE_OUTPUT(UnityGI, gi);
                gi.indirect.diffuse = 0;
                gi.indirect.specular = 0;
                gi.light.color = _LightColor0.rgb;
                gi.light.dir = lightDir;
                if (_Own > 0.5 && IN.pack0.x > 0.5) { gi.light.color = float3(0.9, 0.8, 0.6); gi.light.dir = normalize(float3(0.4, 0.5, -0.8)); }
                UnityGIInput giInput;
                UNITY_INITIALIZE_OUTPUT(UnityGIInput, giInput);
                giInput.light = gi.light;
                giInput.worldPos = worldPos;
                giInput.worldViewDir = worldViewDir;
                giInput.atten = atten;
            #if defined(LIGHTMAP_ON) || defined(DYNAMICLIGHTMAP_ON)
                giInput.lightmapUV = IN.lmap;
            #else
                giInput.lightmapUV = 0.0;
            #endif
            #if UNITY_SHOULD_SAMPLE_SH && !UNITY_SAMPLE_FULL_SH_PER_PIXEL
                giInput.ambient = IN.sh;
            #else
                giInput.ambient.rgb = 0.0;
            #endif
                giInput.probeHDR[0] = unity_SpecCube0_HDR;
                giInput.probeHDR[1] = unity_SpecCube1_HDR;
            #if defined(UNITY_SPECCUBE_BLENDING) || defined(UNITY_SPECCUBE_BOX_PROJECTION)
                giInput.boxMin[0] = unity_SpecCube0_BoxMin;
            #endif
            #ifdef UNITY_SPECCUBE_BOX_PROJECTION
                giInput.boxMax[0] = unity_SpecCube0_BoxMax;
                giInput.probePosition[0] = unity_SpecCube0_ProbePosition;
                giInput.boxMax[1] = unity_SpecCube1_BoxMax;
                giInput.boxMin[1] = unity_SpecCube1_BoxMin;
                giInput.probePosition[1] = unity_SpecCube1_ProbePosition;
            #endif
            #if defined(MODE_STANDARD)
                LightingStandard_GI(o, giInput, gi);
                c += LightingStandard(o, worldViewDir, gi);
            #elif defined(MODE_SPECULAR)
                LightingStandardSpecular_GI(o, giInput, gi);
                c += LightingStandardSpecular(o, worldViewDir, gi);
            #elif defined(MODE_BLINN)
                LightingBlinnPhong_GI(o, giInput, gi);
                c += LightingBlinnPhong(o, worldViewDir, gi);
            #else
                LightingLambert_GI(o, giInput, gi);
                c += LightingLambert(o, gi);
            #endif
                c.rgb += o.Emission;
                UNITY_APPLY_FOG(_unity_fogCoord, c);
                UNITY_OPAQUE_ALPHA(c.a);
                return c;
            }
            ENDCG
        }
    }
}
