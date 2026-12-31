using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;

namespace ParticleWeb
{
    /// <summary>
    /// A variable that a script has set for all shaders at once, like Shader.SetGlobalFloat does. No material tells of it, so without this it would be 0 on the web.
    /// </summary>
    [Serializable] public class Global
    {
        public string name;
        /// <summary>One, four or sixteen numbers as the shader gets them, a matrix by rows; none for a texture.</summary>
        public float[] value;

        static readonly Regex Comment = new Regex(@"//[^\n]*|/\*.*?\*/", RegexOptions.Singleline);
        static readonly Regex Number = new Regex(@"\b(?:float|half|fixed|real|int|uint|min16float)([1-4]?)(x[1-4])?\s+(\w+(?:\s*,\s*\w+)*)\s*;");
        static readonly Regex Picture = new Regex(@"\b(?:sampler2D|sampler2D_float|sampler2D_half|samplerCUBE|Texture2D(?:\s*<\w+>)?|TextureCube)\s+(\w+)\s*;|\b(?:TEXTURE2D|TEXTURE2D_FLOAT|TEXTURECUBE|UNITY_DECLARE_TEX2D|UNITY_DECLARE_TEXCUBE|UNITY_DECLARE_SCREENSPACE_TEXTURE)\s*\(\s*(\w+)\s*\)");

        /// <summary>Of all that the shaders of these materials name: what has a value now. Unity's own are left out.</summary>
        public static Global[] Of(IEnumerable<Material> materials)
        {
            var found = new SortedDictionary<string, Global>(StringComparer.Ordinal);
            foreach (var shader in materials.Where(m => m && m.shader).Select(m => m.shader).Distinct())
            {
                string path = AssetDatabase.GetAssetPath(shader), text;
                try { text = path.EndsWith(".shader", StringComparison.OrdinalIgnoreCase) ? Text(path, new[] { Exporter.Folder(path) }, new HashSet<string>()) : ""; }
                catch (IOException) { continue; }
                bool Skip(string n) => found.ContainsKey(n) || shader.FindPropertyIndex(n) >= 0 || Regex.IsMatch(n, @"^(unity_|UNITY_|glstate_|_(Sin|Cos)?Time$|_Camera|_ScreenParams$|_ScaledScreenParams$|_ZBufferParams$|_ProjectionParams$|_WorldSpaceCameraPos$|_MainLight|_AdditionalLight|_GlossyEnvironment)");
                foreach (Match m in Number.Matches(text)) foreach (var n in m.Groups[3].Value.Split(',').Select(x => x.Trim()))
                {
                    if (Skip(n)) continue;
                    float[] v;
                    if (m.Groups[2].Success) { var a = Shader.GetGlobalMatrix(n); v = Enumerable.Range(0, 16).Select(i => a[i / 4, i % 4]).ToArray(); }
                    else if (m.Groups[1].Value == "" || m.Groups[1].Value == "1") { float a = Shader.GetGlobalFloat(n); v = new[] { a != 0 ? a : Shader.GetGlobalInteger(n) }; }
                    else { var a = Shader.GetGlobalVector(n); v = new[] { a.x, a.y, a.z, a.w }; }
                    if (v.Any(x => x != 0) && v.All(x => !float.IsNaN(x) && !float.IsInfinity(x))) found[n] = new Global { name = n, value = v };
                }
                foreach (Match m in Picture.Matches(text))
                {
                    string n = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
                    if (!Skip(n) && Shader.GetGlobalTexture(n)) found[n] = new Global { name = n, value = new float[0] };
                }
            }
            return found.Values.ToArray();
        }

        /// <summary>A file with what it includes, other than from Unity's own packages; without comments.</summary>
        static string Text(string path, string[] folders, HashSet<string> seen)
        {
            string full = Exporter.Disk(path);
            if (full == null || !seen.Add(full.Replace('\\', '/').ToLowerInvariant())) return "";
            var text = File.ReadAllText(full); var all = Comment.Replace(text, " ");
            foreach (Match m in Regex.Matches(text, Importer.IncludePath))
            {
                string to = m.Groups[2].Value.Trim().Replace('\\', '/');
                var at = folders.Reverse().Select(d => d + "/" + to).Append(to.TrimStart('/')).FirstOrDefault(p => Exporter.Disk(p) != null);
                if (at != null && !Exporter.Disk(at).Replace('\\', '/').Contains("/com.unity.")) all += "\n" + Text(at, folders.Append(Exporter.Folder(at)).ToArray(), seen);
            }
            return all;
        }
    }
}
