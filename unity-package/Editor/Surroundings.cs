using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.Rendering;

namespace ParticleWeb
{
    /// <summary>
    /// The light that comes from everywhere, as shaders get it: all numbers are linear. RenderSettings.ambientLight alone does not tell,
    /// for it counts only where the ambient light is one colour; with a skybox it keeps the value that new scenes have.
    /// </summary>
    [Serializable] public class Surroundings
    {
        /// <summary>Seven times four: unity_SHAr, SHAg, SHAb, SHBr, SHBg, SHBb and SHC.</summary>
        public float[] sh;
        public Vector4 sky, equator, ground, /* _GlossyEnvironmentColor */ gloss;
        /// <summary>What is mirrored where no reflection probe is. '' if that is black. Base64 of red, green and blue as half floats, brightness already undone:
        /// from the largest size down to 1, each with the sides +X, -X, +Y, -Y, +Z and -Z next to each other, rows as graphics cards count them.</summary>
        public string cube = ""; public int cubeSize;
        /// <summary>The main light as shaders get it, with its intensity and temperature, and where it is. As of the picture drawn last.</summary>
        public Vector4 sun, sunAt;
        public string mode; public bool fog;
        /// <summary>Whether some of the systems may get light or reflections from probes, which are not in here.</summary>
        public bool probes;

        const int Largest = 128;
        const string Source = @"Shader ""Hidden/ParticleWeb/Surroundings"" { SubShader { Pass { Cull Off ZWrite Off ZTest Always
CGPROGRAM
#pragma target 3.0
#pragma vertex vert_img
#pragma fragment frag
#include ""UnityCG.cginc""
samplerCUBE _Around; float4 _Decode; float _Level;
float4 frag(v2f_img i) : SV_Target { int side = (int)floor(i.uv.x * 6); float s = frac(i.uv.x * 6) * 2 - 1, t = i.uv.y * 2 - 1;
  float3 d = side == 0 ? float3(1, -t, -s) : side == 1 ? float3(-1, -t, s) : side == 2 ? float3(s, 1, t) : side == 3 ? float3(s, -1, -t) : side == 4 ? float3(s, -t, 1) : float3(-s, -t, -1);
  return float4(DecodeHDR(texCUBElod(_Around, float4(d, _Level)), _Decode), 1); }
ENDCG } } }";

        public static Surroundings Of(IEnumerable<ParticleSystem> systems)
        {
            var p = RenderSettings.ambientProbe; bool linear = QualitySettings.activeColorSpace == ColorSpace.Linear;
            Vector4 Shown(Color c) => linear ? c.linear : c;
            // The way that shaders want the coefficients.
            var sh = new List<float>();
            for (int c = 0; c < 3; c++) sh.AddRange(new[] { p[c, 3], p[c, 1], p[c, 2], p[c, 0] - p[c, 6] });
            for (int c = 0; c < 3; c++) sh.AddRange(new[] { p[c, 4], p[c, 5], p[c, 6] * 3, p[c, 7] });
            sh.AddRange(new[] { p[0, 8], p[1, 8], p[2, 8], 1 });
            var gloss = new Color(p[0, 0], p[1, 0], p[2, 0]) * RenderSettings.reflectionIntensity;
            var said = new Surroundings
            {
                sh = sh.ToArray(), sky = Shown(RenderSettings.ambientSkyColor), equator = Shown(RenderSettings.ambientEquatorColor), ground = Shown(RenderSettings.ambientGroundColor), gloss = linear ? gloss : gloss.gamma,
                sun = Shader.GetGlobalVector("_MainLightColor"), sunAt = Shader.GetGlobalVector("_MainLightPosition"),
                mode = RenderSettings.ambientMode.ToString(), fog = RenderSettings.fog, probes = Probes(systems),
            };
            try { said.Mirror(); }
            catch (Exception e) { said.cube = ""; Debug.LogWarning("Particle Web: the reflections of the surroundings could not be read: " + e.Message); }
            return said;
        }

        static bool Probes(IEnumerable<ParticleSystem> systems)
        {
            var all = systems.Where(s => s).Select(s => s.GetComponent<ParticleSystemRenderer>()).Where(r => r && r.enabled).ToArray();
#if UNITY_6000_0_OR_NEWER
            var mirrors = UnityEngine.Object.FindObjectsByType<ReflectionProbe>(FindObjectsSortMode.None);
#else
            var mirrors = UnityEngine.Object.FindObjectsOfType<ReflectionProbe>();
#endif
            return LightmapSettings.lightProbes && LightmapSettings.lightProbes.count > 0 && all.Any(r => r.lightProbeUsage != LightProbeUsage.Off)
                || mirrors.Any(m => m.isActiveAndEnabled) && all.Any(r => r.reflectionProbeUsage != ReflectionProbeUsage.Off);
        }

        void Mirror()
        {
            var from = ReflectionProbe.defaultTexture;
            if (!from || from.dimension != TextureDimension.Cube) return;
            var made = new List<UnityEngine.Object>(); var active = RenderTexture.active;
            try
            {
                T Keep<T>(T o) where T : UnityEngine.Object { o.hideFlags = HideFlags.HideAndDontSave; made.Add(o); return o; }
                var draw = Keep(new Material(Keep(UnityEditor.ShaderUtil.CreateShaderAsset(Source, false))));
                draw.SetTexture("_Around", from); draw.SetVector("_Decode", ReflectionProbe.defaultTextureHDRDecodeValues);
                int size = Mathf.Min(Largest, Mathf.ClosestPowerOfTwo(from.width)); var data = new List<byte>(); bool any = false;
                for (int n = size, level = 0; n >= 1; n /= 2, level++)
                {
                    // Smaller at the start only: every level stays the one that a roughness asks for.
                    draw.SetFloat("_Level", Mathf.Min(level, from.mipmapCount - 1));
                    var target = Keep(new RenderTexture(n * 6, n, 0, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear));
                    Graphics.Blit(null, target, draw);
                    RenderTexture.active = target;
                    var seen = Keep(new Texture2D(n * 6, n, TextureFormat.RGBAHalf, false, true)); seen.ReadPixels(new Rect(0, 0, n * 6, n), 0, 0);
                    var raw = seen.GetRawTextureData();
                    for (int i = 0; i < raw.Length; i += 8) for (int k = 0; k < 6; k++) { data.Add(raw[i + k]); any |= raw[i + k] != 0; }
                }
                if (any) { cube = Convert.ToBase64String(data.ToArray()); cubeSize = size; }
            }
            finally
            {
                RenderTexture.active = active;
                foreach (var o in Enumerable.Reverse(made)) if (o) UnityEngine.Object.DestroyImmediate(o);
            }
        }
    }
}
