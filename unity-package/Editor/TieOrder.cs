using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.RendererUtils;

namespace ParticleWeb
{
    /// <summary>
    /// In which order Unity draws transparent materials when nothing else decides (docs/BENCH.md): by shader, then by material, both going by
    /// something inside the engine that no script can read. So it has to be looked at:
    /// one particle for each material, all in one place, sorted by Unity and drawn with a shader that shows which came last.
    /// </summary>
    public static class TieOrder
    {
        const int Layer = 31;
        /** Where nothing of the scene should be. */ static readonly Vector3 Away = new Vector3(0, -50000, 0);
        // Each pixel of a row belongs to two of them, and keeps the one that comes last.
        const string Source = @"Shader ""Hidden/ParticleWeb/Tie"" { SubShader { Pass { Blend One Zero Cull Off ZWrite Off ZTest Always
CGPROGRAM
#pragma vertex vert
#pragma fragment frag
#include ""UnityCG.cginc""
float _Count;
struct V { float4 at : SV_POSITION; float id : TEXCOORD0; };
V vert(float4 p : POSITION, float2 uv : TEXCOORD0, float4 c : COLOR) { V o; o.at = float4(uv * 2 - 1, 0.5, 1); o.id = round(c.r * 255) + round(c.g * 255) * 256; return o; }
float4 frag(V i) : SV_Target { float2 k = floor(i.at.xy); if (abs(k.x - i.id) > 0.5 && abs(k.y - i.id) > 0.5) discard; return float4(i.id + 1, 0, 0, 1); }
ENDCG } } }";

        /// <summary>For each system the place of the material of its particles, and of its trails: -1 where there is none, or it cannot be told.</summary>
        public static int[] Of(IReadOnlyList<ParticleSystem> systems)
        {
            var both = systems.SelectMany(p => { var r = p ? p.GetComponent<ParticleSystemRenderer>() : null; return new[] { r ? r.sharedMaterial : null, r && p.trails.enabled ? r.trailMaterial : null }; }).ToArray();
            var places = Of(both);
            return both.Select(m => m && places != null ? places[m] : -1).ToArray();
        }

        /// <summary>A place for each material, from the one drawn first; null if it cannot be told.</summary>
        public static Dictionary<Material, int> Of(IEnumerable<Material> materials)
        {
            var list = materials.Where(m => m).Distinct().ToArray();
            if (list.Length == 0 || list.Length > 256 || GraphicsSettings.currentRenderPipeline == null) return null;
            int n = list.Length;
            var made = new List<UnityEngine.Object>();
            var active = RenderTexture.active;
            Action<ScriptableRenderContext, Camera> draw = null;
            try
            {
                T Keep<T>(T o) where T : UnityEngine.Object { o.hideFlags = HideFlags.HideAndDontSave; made.Add(o); return o; }
                var shader = Keep(ShaderUtil.CreateShaderAsset(Source, false));
                var target = Keep(new RenderTexture(n, n, 0, RenderTextureFormat.RFloat)); var own = Keep(new RenderTexture(16, 16, 16));
                var cam = Keep(new GameObject("Tie Camera")).AddComponent<Camera>();
                cam.enabled = false; cam.orthographic = true; cam.orthographicSize = 1; cam.nearClipPlane = 0.1f; cam.farClipPlane = 10; cam.cullingMask = 1 << Layer; cam.targetTexture = own;
                cam.transform.position = Away + Vector3.back * 5; cam.clearFlags = CameraClearFlags.SolidColor;
                for (int i = 0; i < n; i++)
                {
                    var g = Keep(new GameObject("Tie " + i)); g.layer = Layer; g.transform.position = Away; g.SetActive(false);
                    var p = g.AddComponent<ParticleSystem>();
                    var main = p.main; main.playOnAwake = false; main.startSpeed = 0; main.startLifetime = 1000; main.startSize = 1; main.startColor = (Color)new Color32((byte)(i % 256), (byte)(i / 256), 0, 255);
                    var emission = p.emission; emission.enabled = false;
                    var shape = p.shape; shape.enabled = false;
                    var r = g.GetComponent<ParticleSystemRenderer>();
                    r.sharedMaterial = list[i]; r.applyActiveColorSpace = false; r.maxParticleSize = 10;
                    g.SetActive(true); p.Emit(1); p.Simulate(0.01f, false, false);
                }
                bool drawn = false;
                draw = (context, c) =>
                {
                    if (c != cam || !cam.TryGetCullingParameters(out var how)) return;
                    var found = context.Cull(ref how);
                    // Every pass of theirs, whatever its LightMode: only the order counts.
                    var tags = list.SelectMany(m => Enumerable.Range(0, m.passCount).Select(k => m.shader.FindPassTagValue(k, new ShaderTagId("LightMode")).name)).Append("SRPDefaultUnlit").Append("UniversalForward").Where(t => !string.IsNullOrEmpty(t)).Distinct().Select(t => new ShaderTagId(t)).ToArray();
                    var what = context.CreateRendererList(new RendererListDesc(tags, found, c) { sortingCriteria = SortingCriteria.CommonTransparent & ~SortingCriteria.RenderQueue, renderQueueRange = RenderQueueRange.all, overrideShader = shader, overrideShaderPassIndex = 0 });
                    var cmd = new CommandBuffer { name = "Tie" };
                    cmd.SetRenderTarget(target); cmd.ClearRenderTarget(false, true, Color.clear); cmd.DrawRendererList(what);
                    context.ExecuteCommandBuffer(cmd); context.Submit(); cmd.Release(); drawn = true;
                };
                RenderPipelineManager.endCameraRendering += draw;
                cam.Render();
                if (!drawn) return null;
                RenderTexture.active = target;
                var seen = Keep(new Texture2D(n, n, TextureFormat.RFloat, false)); seen.ReadPixels(new Rect(0, 0, n, n), 0, 0); seen.Apply();
                var last = seen.GetPixelData<float>(0).ToArray();
                // Who comes after how many others. Both halves of the square must agree, and no two may have the same place.
                var place = new int[n];
                for (int i = 0; i < n; i++) for (int j = 0; j < n; j++)
                {
                    int who = Mathf.RoundToInt(last[j * n + i]) - 1;
                    if (who != i && who != j || who != Mathf.RoundToInt(last[i * n + j]) - 1) return null;
                    if (i != j && who == i) place[i]++;
                }
                if (place.Distinct().Count() != n) return null;
                return Enumerable.Range(0, n).ToDictionary(i => list[i], i => place[i]);
            }
            catch (Exception e) { Debug.LogWarning("Particle Web: the order of materials could not be told: " + e.Message); return null; }
            finally
            {
                if (draw != null) RenderPipelineManager.endCameraRendering -= draw;
                RenderTexture.active = active;
                foreach (var o in Enumerable.Reverse(made)) if (o) UnityEngine.Object.DestroyImmediate(o);
            }
        }
    }
}
