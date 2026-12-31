using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace ParticleWeb
{
    /// <summary>
    /// What shaders get to see of the scene behind them. URP fills _CameraDepthTexture and _CameraOpaqueTexture only when asked to, and the depth perhaps
    /// too late: until then everybody reads a plain picture, grey at first, but black once the texture has been there and gone. The settings do not tell for sure, since renderer features may ask as well,
    /// so something transparent is drawn with the same camera that looks how large those textures are.
    /// </summary>
    [Serializable] public class SceneMaps
    {
        /// <summary>1: there while transparent things are drawn, 0: not there, -1: cannot be told.</summary>
        public int depth = -1, opaque = -1;
        /// <summary>What is read where it is not there: 1 for black, 0 for grey, -1: cannot be told.</summary>
        public int depthBlack = -1, opaqueBlack = -1;
        /// <summary>The settings, for people to read; '' if they were not found.</summary>
        public string copy = ""; public bool asked, reversedZ; public int msaa;
        /// <summary>What the renderer does besides, by the names of the features that are on.</summary>
        public string[] features = new string[0];
        /// <summary>For reports, if something cannot be told: the colours of the six bars.</summary>
        public string bars = "";

        // Six bars: what yes looks like in the end, what no does, then the four answers.
        const string Source = @"Shader ""Hidden/ParticleWeb/SceneMaps"" { SubShader { Tags { ""Queue""=""Transparent+999"" } Pass { Cull Off ZWrite Off ZTest Always
CGPROGRAM
#pragma target 4.0
#pragma vertex vert
#pragma fragment frag
#include ""UnityCG.cginc""
Texture2D _CameraDepthTexture, _CameraOpaqueTexture; SamplerState sampler_CameraDepthTexture, sampler_CameraOpaqueTexture;
struct V { float4 at : SV_POSITION; float2 uv : TEXCOORD0; };
V vert(float2 uv : TEXCOORD0) { V o; o.at = float4(uv * 2 - 1, 0.5, 1); o.uv = uv; return o; }
float4 frag(V i) : SV_Target { uint a, b, c, d; _CameraDepthTexture.GetDimensions(a, b); _CameraOpaqueTexture.GetDimensions(c, d);
  int k = (int)(i.uv.x * 6); float e = _CameraDepthTexture.SampleLevel(sampler_CameraDepthTexture, 0.5, 0).r, f = _CameraOpaqueTexture.SampleLevel(sampler_CameraOpaqueTexture, 0.5, 0).g;
  bool yes = k == 0 || k == 2 && max(a, b) > 16 || k == 3 && max(c, d) > 16 || k == 4 && e < 0.1 || k == 5 && f < 0.1; return yes ? float4(1, 0, 0, 1) : float4(0, 1, 0, 1); }
ENDCG } } }";

        /// <summary>`hide` is not drawn meanwhile: it might cover what is looked at, or make it glow.</summary>
        public static SceneMaps Of(Camera cam, IEnumerable<Renderer> hide = null)
        {
            var hidden = (hide ?? new Renderer[0]).Where(r => r && !r.forceRenderingOff).ToArray();
            var said = new SceneMaps { reversedZ = SystemInfo.usesReversedZBuffer };
            try { said.Settings(cam); foreach (var r in hidden) r.forceRenderingOff = true; said.Look(cam); }
            catch (Exception e) { Debug.LogWarning("Particle Web: what shaders see of the scene could not be told: " + e.Message); }
            finally { foreach (var r in hidden) if (r) r.forceRenderingOff = false; }
            return said;
        }

        /// <summary>By name, so that this package does without a reference to URP.</summary>
        void Settings(Camera cam)
        {
            var asset = GraphicsSettings.currentRenderPipeline; if (!asset) return;
            using (var pipeline = new SerializedObject(asset))
            {
                int which = pipeline.FindProperty("m_DefaultRendererIndex")?.intValue ?? 0, option = 2;
                if (cam.GetComponent("UniversalAdditionalCameraData") is Component own) using (var o = new SerializedObject(own))
                {
                    int index = o.FindProperty("m_RendererIndex")?.intValue ?? -1; if (index >= 0) which = index;
                    option = o.FindProperty("m_RequiresDepthTextureOption")?.intValue ?? 2;
                }
                asked = option == 1 || option == 2 && (pipeline.FindProperty("m_RequireDepthTexture")?.boolValue ?? false);
                msaa = cam.allowMSAA ? pipeline.FindProperty("m_MSAA")?.intValue ?? 0 : 1;
                var list = pipeline.FindProperty("m_RendererDataList");
                var data = list != null && which < list.arraySize ? list.GetArrayElementAtIndex(which).objectReferenceValue : null;
                if (data) using (var o = new SerializedObject(data)) if (o.FindProperty("m_RendererFeatures") is SerializedProperty all)
                    features = Enumerable.Range(0, all.arraySize).Select(i => all.GetArrayElementAtIndex(i).objectReferenceValue).Where(f => f && new SerializedObject(f).FindProperty("m_Active")?.boolValue != false).Select(f => f.GetType().Name).ToArray();
                if (data) using (var o = new SerializedObject(data)) if (o.FindProperty("m_CopyDepthMode") is SerializedProperty mode && mode.enumValueIndex >= 0) copy = mode.enumNames[mode.enumValueIndex];
            }
        }

        void Look(Camera cam)
        {
            const int size = 128;
            if (cam.cullingMask == 0) return;
            var made = new List<UnityEngine.Object>(); var was = cam.targetTexture; var active = RenderTexture.active;
            try
            {
                T Keep<T>(T o) where T : UnityEngine.Object { o.hideFlags = HideFlags.HideAndDontSave; made.Add(o); return o; }
                var target = Keep(new RenderTexture(size, size, 24, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear));
                var mesh = Keep(new Mesh { vertices = new[] { Vector3.zero, Vector3.up, Vector3.one, Vector3.right }, uv = new[] { Vector2.zero, Vector2.up, Vector2.one, Vector2.right }, triangles = new[] { 0, 1, 2, 0, 2, 3 } });
                mesh.bounds = new Bounds(Vector3.zero, Vector3.one * (cam.farClipPlane - cam.nearClipPlane) * 0.5f);
                var go = Keep(new GameObject("Scene Maps")); go.layer = Enumerable.Range(0, 32).First(i => (cam.cullingMask >> i & 1) != 0);
                go.transform.position = cam.transform.position + cam.transform.forward * (cam.nearClipPlane + cam.farClipPlane) * 0.5f;
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var r = go.AddComponent<MeshRenderer>(); r.sharedMaterial = Keep(new Material(Keep(ShaderUtil.CreateShaderAsset(Source, false)))); r.sortingOrder = short.MaxValue; r.sortingLayerID = SortingLayer.layers.Last().id; r.shadowCastingMode = ShadowCastingMode.Off;
                cam.targetTexture = target; cam.Render();
                RenderTexture.active = target;
                var seen = Keep(new Texture2D(size, size, TextureFormat.RGBAFloat, false)); seen.ReadPixels(new Rect(0, 0, size, size), 0, 0);
                // Post-processing may have changed the colours, but all bars alike.
                var bars = Enumerable.Range(0, 6).Select(k => seen.GetPixel(size * (2 * k + 1) / 12, size / 2)).Select(c => new Vector3(c.r, c.g, c.b)).ToArray();
                this.bars = string.Join(" ", bars.Select(b => b.ToString("F3")));
                float apart = (bars[0] - bars[1]).magnitude;
                if (!(apart > 0.1f)) return;
                int Answer(Vector3 c) => (c - bars[0]).magnitude < apart * 0.1f ? 1 : (c - bars[1]).magnitude < apart * 0.1f ? 0 : -1;
                depth = Answer(bars[2]); opaque = Answer(bars[3]); depthBlack = depth == 0 ? Answer(bars[4]) : -1; opaqueBlack = opaque == 0 ? Answer(bars[5]) : -1;
            }
            finally
            {
                cam.targetTexture = was; RenderTexture.active = active;
                foreach (var o in Enumerable.Reverse(made)) if (o) UnityEngine.Object.DestroyImmediate(o);
            }
        }
    }
}
