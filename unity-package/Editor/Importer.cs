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
    /// Turns a file exported by UnityParticleWeb into a prefab with its materials and textures. From a script:
    /// <c>ParticleWeb.Importer.Import("C:/fire.unity.json")</c>.
    /// </summary>
    public static class Importer
    {
        public const string Format = "unity-particle-web";
        public const int Version = 10;
        const string Root = "Assets/ParticleWeb";
        const string Title = "Particle Web";

        [MenuItem("Tools/Particle Web/匯入設定檔…")]
        static void Pick()
        {
            var file = EditorUtility.OpenFilePanel("選擇網頁匯出的設定檔", EditorPrefs.GetString("ParticleWeb.Folder"), "json");
            if (string.IsNullOrEmpty(file)) return;
            EditorPrefs.SetString("ParticleWeb.Folder", Path.GetDirectoryName(file));
            Ask(new[] { file });
        }

        static string[] Chosen() { return Selection.assetGUIDs.Select(AssetDatabase.GUIDToAssetPath).Where(p => p.EndsWith(".json", StringComparison.OrdinalIgnoreCase)).ToArray(); }
        [MenuItem("Assets/Particle Web/建立 Prefab", true)] static bool CanConvert() { return Chosen().Length > 0; }
        [MenuItem("Assets/Particle Web/建立 Prefab")] static void Convert() { Ask(Chosen()); }

        static void Ask(string[] files)
        {
            foreach (var file in files)
            {
                try
                {
                    var data = Read(file);
                    var folder = Folder(data);
                    if (AssetDatabase.IsValidFolder(folder) && !EditorUtility.DisplayDialog(Title, folder + " 已經存在。\n\n更新會覆蓋裡面同名的 prefab、材質和貼圖，包括你在 Unity 做的修改。", "更新", "取消")) continue;
                    var warnings = new List<string>();
                    var prefab = Import(data, folder, warnings);
                    foreach (var w in warnings) Debug.LogWarning(Title + "：" + w, prefab);
                    Debug.Log(Title + "：已建立 " + AssetDatabase.GetAssetPath(prefab), prefab);
                    Selection.activeObject = prefab;
                    EditorGUIUtility.PingObject(prefab);
                }
                catch (Exception e)
                {
                    Debug.LogException(e);
                    EditorUtility.DisplayDialog(Title, "無法匯入 " + Path.GetFileName(file) + "\n\n" + e.Message, "確定");
                }
            }
        }

        /// <summary>Imports without asking: assets of the same name in the target folder are replaced and keep their GUID.</summary>
        public static GameObject Import(string file, string folder = null)
        {
            var data = Read(file);
            var warnings = new List<string>();
            var prefab = Import(data, folder ?? Folder(data), warnings);
            foreach (var w in warnings) Debug.LogWarning(Title + "：" + w, prefab);
            return prefab;
        }

        static string Folder(EffectData data) { return Root + "/" + Safe(data.name, "Effect"); }

        public static EffectData Read(string file)
        {
            // A stepped tangent is null, which JsonUtility would read as 0.
            var json = Regex.Replace(File.ReadAllText(file), "\"(inTangent|outTangent)\"\\s*:\\s*null", "\"$1\":1e30");
            EffectData data;
            try { data = JsonUtility.FromJson<EffectData>(json); }
            catch (ArgumentException) { throw new Exception("檔案不是有效的 JSON。"); }
            if (data == null || data.format != Format) throw new Exception("這不是 UnityParticleWeb 的設定檔。");
            if (data.version > Version) throw new Exception("這個檔案由較新的網頁版本匯出，請更新 Unity 工具。");
            if (data.systems == null || data.systems.Length == 0) throw new Exception("檔案裡沒有任何粒子系統。");
            return data;
        }

        public static GameObject Import(EffectData data, string folder, List<string> warnings)
        {
            // Everything that can fail for want of a shader or texture fails before the first asset is written.
            var systems = data.systems.Where(s => s.particles).ToArray();
            foreach (var m in systems.SelectMany(Used))
            {
                if (Builder.Own(m)) { if (ShaderText(data, m.shader) == null && !Shader.Find(m.shader)) throw new Exception("設定檔裡沒有 shader「" + m.shader + "」，這個專案裡也沒有。"); }
                else if (!Shader.Find(m.shader)) throw new Exception(m.shader == "PixelFX/Sprite" ? "找不到 shader「PixelFX/Sprite」，請先安裝 PixelFX 套件（com.baroncyrus.pixelfx）。" : "找不到 shader「" + m.shader + "」，這個專案需要使用 URP。");
                foreach (var r in Maps(m, null)) Bytes(data, r, out _, out _);
            }
            foreach (var r in systems.SelectMany(ShapeMap).Concat(SourceMaps(data))) Bytes(data, r, out _, out _);
            if (data.systems.Any(s => !s.particles && s.source != null && (s.source.kind == "MeshRenderer" || s.source.kind == "SkinnedMeshRenderer")) && !Shader.Find("Universal Render Pipeline/Simple Lit")) throw new Exception("找不到 shader「Universal Render Pipeline/Simple Lit」，這個專案需要使用 URP。");
            var order = SortingLayer.layers.Select(l => l.name).Where(n => data.sortingLayers != null && data.sortingLayers.Contains(n)).ToArray();
            if (data.sortingLayers != null && !data.sortingLayers.Where(order.Contains).SequenceEqual(order)) warnings.Add("Sorting Layer 的順序和網頁不同，畫面前後可能不一樣。網頁的順序由後到前是：" + string.Join("、", data.sortingLayers) + "。");
            if (!UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline) warnings.Add("專案沒有啟用 URP（Project Settings > Graphics），材質不會正確顯示，自訂 shader 的 Render Queue 也可能不對；啟用後請重新匯入。");
            if (QualitySettings.activeColorSpace != ColorSpace.Linear) warnings.Add("專案的 Color Space 是 Gamma，顏色會和網頁不同；網頁以 Linear 顯示。");

            // Read by name, so that this package does without a reference to URP.
            var pipeline = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline ? new SerializedObject(UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline) : null;
            var clear = systems.SelectMany(Used).Where(m => m.surfaceType == "Transparent").ToArray();
            bool Off(string setting) { return pipeline?.FindProperty(setting) is SerializedProperty p && !p.boolValue; }
            bool own = systems.SelectMany(Used).Where(Builder.Own).Any(m => ReadsDepth(data, m.shader));
            if (own || clear.Any(m => m.softParticles))
            {
                if (!own && Off("m_RequireDepthTexture")) warnings.Add("Soft Particles 需要在 URP Asset 勾選 Depth Texture（或在相機上開啟）。");
                var list = pipeline?.FindProperty("m_RendererDataList");
                var first = list != null && list.arraySize > 0 ? list.GetArrayElementAtIndex(0).objectReferenceValue : null;
                if (first && new SerializedObject(first).FindProperty("m_CopyDepthMode") is SerializedProperty mode && mode.intValue == 1) warnings.Add("Universal Renderer 的 Depth Texture Mode 是 After Transparents，粒子讀不到場景深度：使用 Soft Particles 的會看不到，自訂 shader 的接觸邊緣會出錯。請改成 After Opaques。");
            }
            if (clear.Any(m => m.distortion) && Off("m_RequireOpaqueTexture")) warnings.Add("Distortion 需要在 URP Asset 勾選 Opaque Texture（或在相機上開啟）。");

            MakeFolder(folder);
            var shaders = Shaders(data, systems.SelectMany(Used), folder, warnings);
            if (own && Off("m_RequireDepthTexture")) warnings.Add("有 shader 會讀場景深度，需要在 URP Asset 勾選 Depth Texture（或在相機上開啟）。");
            string name = Safe(data.name, "Effect");
            var textures = new Dictionary<string, Texture>();
            foreach (var r in systems.SelectMany(Used).SelectMany(m => Maps(m, shaders)).Concat(systems.SelectMany(ShapeMap)).Concat(SourceMaps(data)).Distinct()) textures[r] = SaveTexture(data, r, folder, textures.Values);
            // Unity can only emit from a texture that scripts may read.
            foreach (var r in systems.Where(s => s.shape != null && s.shape.enabled && !string.IsNullOrEmpty(s.shape.texture)).Select(s => s.shape.texture).Distinct())
            {
                var importer = (TextureImporter)AssetImporter.GetAtPath(AssetDatabase.GetAssetPath(textures[r]));
                if (importer.isReadable) continue;
                importer.isReadable = true; importer.SaveAndReimport();
                textures[r] = AssetDatabase.LoadAssetAtPath<Texture2D>(importer.assetPath);
            }
            var meshes = new Dictionary<string, Mesh>();
            foreach (var m in data.meshes ?? new MeshData[0]) meshes[m.@ref] = SaveMesh(Builder.NewMesh(m), folder, Safe(m.name, "Mesh"), meshes.Values);
            Mesh MeshOf(string r) { return r != null && meshes.TryGetValue(r, out var m) ? m : throw new Exception("設定檔裡沒有需要的網格。請在網頁按「匯出 Unity」，不要用「儲存」。"); }
            Texture AnyOf(string r) { return r != null && textures.TryGetValue(r, out var t) ? t : null; }
            Texture2D TextureOf(string r) { return AnyOf(r) as Texture2D; }

            var materials = new Dictionary<string, Material>();
            var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var root = new GameObject(name);
            try
            {
                if (systems.Length > 0) Parent(root, systems);
                // Listed from top to bottom: the parent is the last node that was one level less deep.
                var path = new List<Transform> { root.transform };
                var nodes = new List<Transform>();
                string target = folder + "/" + name + ".prefab";
                int parts = 0;
                Material Keep(Material made, string called)
                {
                    // One for each object, so that it can be given a look of its own in Unity.
                    string file = Safe(called, "Object"), free = file;
                    for (int i = 2; !used.Add(free); i++) free = file + " " + i;
                    return SaveMaterial(made, folder + "/" + free + ".mat");
                }
                foreach (var s in data.systems)
                {
                    int depth = Mathf.Clamp(s.depth, 0, path.Count - 1);
                    path.RemoveRange(depth + 1, path.Count - depth - 1);
                    if (!s.particles)
                    {
                        var empty = Builder.Empty(s);
                        empty.transform.SetParent(path[depth], false);
                        path.Add(empty.transform); nodes.Add(empty.transform);
                        Sources.Show(empty, s, data.models, data.outlines, folder, target, path.Skip(1).Select(t => t.name).ToList(), warnings, TextureOf, MeshOf, Keep, m => meshes["model " + parts++] = SaveMesh(m, folder, Safe(m.name, "Mesh"), meshes.Values));
                        continue;
                    }
                    // Systems with the same settings share one material.
                    Material Get(Mat m, string called)
                    {
                        string key = JsonUtility.ToJson(m);
                        if (materials.TryGetValue(key, out var material)) return material;
                        string file = Safe(called, "Particle System"), free = file;
                        for (int i = 2; !used.Add(free); i++) free = file + " " + i;
                        return materials[key] = SaveMaterial(Builder.Material(m, AnyOf, n => shaders[n]), folder + "/" + free + ".mat");
                    }
                    var both = Used(s).Select((m, i) => Get(m, i == 0 ? s.name : s.name + " Trail")).ToArray();
                    var made = Builder.System(s, both[0], both.Length > 1 ? both[1] : null, warnings, TextureOf, MeshOf, sprite => Sources.SaveSprite(sprite, folder), data.outlines).transform;
                    made.SetParent(path[depth], false);
                    path.Add(made); nodes.Add(made);
                    if (s.externalForces?.fields != null && s.externalForces.enabled) for (int i = 0; i < s.externalForces.fields.Length; i++)
                    {
                        var field = Builder.Field(s.externalForces.fields[i], s.name + " Force Field " + (i + 1));
                        field.transform.SetParent(root.transform, false);
                        made.GetComponent<ParticleSystem>().externalForces.AddInfluence(field);
                    }
                    if (s.trigger?.colliders != null && s.trigger.enabled) for (int i = 0; i < s.trigger.colliders.Length; i++)
                    {
                        var collider = Builder.Collider(s.trigger.colliders[i], s.name + " Trigger " + (i + 1));
                        collider.transform.SetParent(root.transform, false);
                        made.GetComponent<ParticleSystem>().trigger.AddCollider(collider);
                    }
                    if (s.collision?.planes != null && s.collision.enabled) for (int i = 0; i < s.collision.planes.Length; i++)
                    {
                        var plane = new GameObject(s.name + " Plane " + (i + 1)).transform;
                        plane.SetParent(root.transform, false);
                        plane.localPosition = s.collision.planes[i].position; plane.localEulerAngles = s.collision.planes[i].rotation;
                        made.GetComponent<ParticleSystem>().collision.AddPlane(plane);
                    }
                }
                for (int i = 0; i < data.systems.Length; i++) if (data.systems[i].particles) Sources.Link(nodes[i].GetComponent<ParticleSystem>(), data.systems[i], data.systems, nodes, warnings);
                for (int i = 0; i < data.systems.Length; i++) SubEmitters(data.systems, nodes, i, warnings);
                var prefab = PrefabUtility.SaveAsPrefabAsset(root, target, out bool ok);
                if (!ok) throw new Exception("無法儲存 prefab。");
                return prefab;
            }
            finally { UnityEngine.Object.DestroyImmediate(root); }
        }

        static void SubEmitters(Sys[] systems, List<Transform> nodes, int i, List<string> warnings)
        {
            var s = systems[i];
            if (!s.particles || s.subEmitters == null || !s.subEmitters.enabled || s.subEmitters.items == null) return;
            var module = nodes[i].GetComponent<ParticleSystem>().subEmitters;
            module.enabled = true;
            foreach (var item in s.subEmitters.items)
            {
                int k = i + 1;
                while (k < systems.Length && systems[k].depth > s.depth && !(systems[k].particles && systems[k].name == item.target)) k++;
                if (k >= systems.Length || systems[k].depth <= s.depth) { if (!string.IsNullOrEmpty(item.target)) warnings.Add("「" + s.name + "」下面沒有名為「" + item.target + "」的粒子系統，已略過這個 Sub Emitter。"); continue; }
                var inherit = ParticleSystemSubEmitterProperties.InheritNothing;
                if (item.inheritColor) inherit |= ParticleSystemSubEmitterProperties.InheritColor;
                if (item.inheritSize) inherit |= ParticleSystemSubEmitterProperties.InheritSize;
                if (item.inheritRotation) inherit |= ParticleSystemSubEmitterProperties.InheritRotation;
                if (item.inheritLifetime) inherit |= ParticleSystemSubEmitterProperties.InheritLifetime;
                if (item.inheritDuration) inherit |= ParticleSystemSubEmitterProperties.InheritDuration;
                module.AddSubEmitter(nodes[k].GetComponent<ParticleSystem>(), (ParticleSystemSubEmitterType)Enum.Parse(typeof(ParticleSystemSubEmitterType), item.type), inherit, item.probability);
            }
        }

        /// <summary>A silent system at the top, so that the whole effect previews, plays and stops as one.</summary>
        static void Parent(GameObject root, Sys[] systems)
        {
            var ps = root.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = ps.main;
            main.duration = systems.Max(s => s.main.duration);
            main.loop = systems.Any(s => s.main.loop);
            main.maxParticles = 1;
            var emission = ps.emission; emission.enabled = false;
            var shape = ps.shape; shape.enabled = false;
            var renderer = root.GetComponent<ParticleSystemRenderer>();
            renderer.enabled = false;
            renderer.sharedMaterial = null;
        }

        /// <summary>The materials a system draws with: its own, then that of its trails.</summary>
        static IEnumerable<Mat> Used(Sys s)
        {
            yield return s.renderer.material;
            if (s.trails != null && s.trails.enabled && !string.IsNullOrEmpty(s.renderer.trailMaterial?.shader)) yield return s.renderer.trailMaterial;
        }
        static ShaderFile ShaderText(EffectData data, string name) { return data.shaders?.FirstOrDefault(s => s.name == name); }
        static bool ReadsDepth(EffectData data, string name) { return Regex.IsMatch(Whole(data.shaders, name), "_CameraDepthTexture|SCENE_DEPTH|SampleSceneDepth"); }
        static bool Include(ShaderFile s) { return Regex.IsMatch(s.name, @"\.(hlsl|cginc|glslinc|cg|hlslinc|inc)$"); }
        internal const string IncludePath = @"(#[ \t]*include(?:_with_pragmas)?[ \t]*)[""<](?!Packages/com\.unity\.)([^"">\r\n]+)["">]";
        /// <summary>A shader with all that it includes from the effect.</summary>
        public static string Whole(ShaderFile[] files, string name)
        {
            var text = new System.Text.StringBuilder();
            var seen = new HashSet<string>();
            var next = new Queue<string>(new[] { name });
            while (next.Count > 0)
            {
                var at = next.Dequeue();
                var file = seen.Add(at) && files != null ? files.FirstOrDefault(f => f.name == at) : null;
                if (file == null) continue;
                text.AppendLine(file.source);
                foreach (Match m in Regex.Matches(file.source, IncludePath)) next.Enqueue(m.Groups[2].Value.Split('/').Last());
            }
            return text.ToString();
        }
        /// <summary>Everything lands in one folder, so what is included from the effect goes by its bare name.</summary>
        static string Flat(ShaderFile[] files, string source)
        {
            return Regex.Replace(source, IncludePath, m =>
            {
                var file = m.Groups[2].Value.Split('/').Last();
                return files.Any(f => f.name == file) ? m.Groups[1].Value + "\"" + Safe(file, "Include.hlsl") + "\"" : m.Value;
            });
        }

        /// <summary>The shaders that come with the effect. One of the same name that the project has already is used as it is.</summary>
        static Dictionary<string, Shader> Shaders(EffectData data, IEnumerable<Mat> used, string folder, List<string> warnings)
        {
            var found = new Dictionary<string, Shader>();
            foreach (var name in used.Where(Builder.Own).Select(m => m.shader).Distinct())
            {
                var text = ShaderText(data, name);
                string path = folder + "/" + Safe(name.Split('/').Last(), "Shader") + ".shader";
                for (int i = 2; found.Values.Any(s => AssetDatabase.GetAssetPath(s) == path); i++) path = folder + "/" + Safe(name.Split('/').Last(), "Shader") + " " + i + ".shader";
                var there = Shader.Find(name);
                if (there && (text == null || AssetDatabase.GetAssetPath(there) != path)) { found[name] = there; if (text != null) warnings.Add("專案裡已經有 shader「" + name + "」，直接使用它，沒有用設定檔裡的。"); continue; }
                if (string.IsNullOrEmpty(text?.source)) throw new Exception("設定檔裡沒有 shader「" + name + "」的原始碼（Shader Graph 或 Unity 內建的），請先把它放進專案。");
                foreach (var s in data.shaders.Where(Include)) Write(folder + "/" + Safe(s.name, "Include.hlsl"), Flat(data.shaders, s.source));
                var source = Flat(data.shaders, text.source);
#if UNITY_6000_0_OR_NEWER
                // Older versions of Amplify Shader Editor declare what URP declares itself since Unity 6.
                source = Regex.Replace(source, @"^[ \t]*uniform\s+float4\s+_CameraDepthTexture_TexelSize\s*;[ \t]*\r?$", "", RegexOptions.Multiline);
#endif
                Write(path, source);
                var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
                if (!shader) throw new Exception("shader「" + name + "」無法匯入。");
                if (ShaderUtil.ShaderHasError(shader)) warnings.Add("shader「" + name + "」有編譯錯誤，請看 Console。");
                found[name] = shader;
            }
            return found;
        }
        static void Write(string path, string text)
        {
            string full = Path.GetFullPath(path);
            if (File.Exists(full) && File.ReadAllText(full) == text) return;
            File.WriteAllText(full, text);
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport);
        }

        /// <summary>Without the shaders this only tells which pictures there are, not how they are read.</summary>
        static IEnumerable<string> Maps(Mat m, Dictionary<string, Shader> shaders)
        {
            if (Builder.Own(m))
            {
                foreach (var p in m.properties ?? new Prop[0]) if (!string.IsNullOrEmpty(p.texture)) yield return Builder.Kind(p, shaders == null ? null : shaders[m.shader]) + p.texture;
                yield break;
            }
            if (!string.IsNullOrEmpty(m.baseMap)) yield return m.baseMap;
            if (m.shader != "PixelFX/Sprite" && !string.IsNullOrEmpty(m.emissionMap)) yield return m.emissionMap;
            // Numbers instead of colours, so these need import settings (and a file) of their own.
            if (m.shader == "PixelFX/Sprite") yield break;
            if ((Builder.Lit(m) || m.distortion) && !string.IsNullOrEmpty(m.normalMap)) yield return Builder.Normal + m.normalMap;
            if (Builder.Lit(m) && !string.IsNullOrEmpty(m.specularMap)) yield return Builder.Data + m.specularMap;
        }

        static IEnumerable<string> ShapeMap(Sys s)
        {
            if (Builder.SpritesOf(s)) yield return s.textureSheetAnimation.spriteSheet;
            if (s.shape == null || !s.shape.enabled) yield break;
            if (!string.IsNullOrEmpty(s.shape.texture)) yield return s.shape.texture;
            if (s.shape.shapeType == "Sprite" && !string.IsNullOrEmpty(s.shape.sprite)) yield return s.shape.sprite;
        }
        /// <summary>Of the objects without a particle system.</summary>
        static IEnumerable<string> SourceMaps(EffectData data)
        {
            foreach (var s in data.systems.Where(s => !s.particles && s.source != null))
            {
                if ((s.source.kind == "MeshRenderer" || s.source.kind == "SkinnedMeshRenderer") && !string.IsNullOrEmpty(s.source.baseMap)) yield return s.source.baseMap;
                if ((s.source.kind == "SpriteRenderer" || s.source.kind == "SpriteMask") && !string.IsNullOrEmpty(s.source.sprite)) yield return s.source.sprite;
                if (s.source.kind != "SkinnedMeshRenderer" || data.models == null || !string.IsNullOrEmpty(s.source.baseMap)) continue;
                foreach (var p in data.models.Where(m => m.@ref == s.source.model && m.whole).SelectMany(m => m.meshes).SelectMany(p => p.looks)) if (!string.IsNullOrEmpty(p.map)) yield return p.map;
            }
        }

        static byte[] Bytes(EffectData data, string reference, out string file, out bool point)
        {
            string suffix = reference.StartsWith(Builder.Normal) ? " Normal" : reference.StartsWith(Builder.Data) ? " Data" : "";
            reference = reference.Substring(suffix == " Normal" ? Builder.Normal.Length : suffix == " Data" ? Builder.Data.Length : 0);
            var t = data.textures == null ? null : data.textures.FirstOrDefault(x => x.@ref == reference);
            point = t != null && t.point;
            if (t != null) { file = Safe(t.name, "Texture") + suffix + ".png"; return System.Convert.FromBase64String(t.png); }
            var m = Regex.Match(reference, "^data:image/(png|jpeg)(;(wrapu|wrapv|filter|mips|aniso|cube)=\\w+)*;base64,");
            if (!m.Success) throw new Exception("設定檔裡沒有貼圖「" + (reference.Length > 60 ? reference.Substring(0, 60) + "…" : reference) + "」。請在網頁按「匯出 Unity」，不要用「儲存」。");
            file = "Texture" + suffix + (m.Groups[1].Value == "png" ? ".png" : ".jpg");
            return System.Convert.FromBase64String(reference.Substring(m.Length));
        }

        static Texture SaveTexture(EffectData data, string reference, string folder, IEnumerable<Texture> taken)
        {
            var bytes = Bytes(data, reference, out var file, out bool point);
            string path = folder + "/" + file;
            var others = new HashSet<string>(taken.Select(AssetDatabase.GetAssetPath), StringComparer.OrdinalIgnoreCase);
            for (int i = 2; others.Contains(path); i++) path = folder + "/" + Path.GetFileNameWithoutExtension(file) + " " + i + Path.GetExtension(file);
            string full = Path.GetFullPath(path);
            bool exists = AssetImporter.GetAtPath(path) is TextureImporter;
            if (!exists || !File.ReadAllBytes(full).SequenceEqual(bytes))
            {
                File.WriteAllBytes(full, bytes);
                AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport);
            }
            if (!exists)
            {
                // Only the first time, so that import settings chosen later in Unity survive an update.
                var importer = (TextureImporter)AssetImporter.GetAtPath(path);
                importer.textureCompression = TextureImporterCompression.Uncompressed;
                importer.npotScale = TextureImporterNPOTScale.None;
                importer.maxTextureSize = 8192;
                if (reference.StartsWith(Builder.Normal)) importer.textureType = TextureImporterType.NormalMap;
                else if (reference.StartsWith(Builder.Data)) importer.sRGBTexture = false;
                if (point) { importer.filterMode = FilterMode.Point; importer.wrapMode = TextureWrapMode.Clamp; importer.mipmapEnabled = false; }
                string Look(string what) { var m = Regex.Match(reference.Substring(0, Mathf.Min(200, reference.Length)), "^[^,]*;" + what + "=(\\w+)"); return m.Success ? m.Groups[1].Value : null; }
                if (Look("wrapu") is string u) importer.wrapModeU = (TextureWrapMode)Enum.Parse(typeof(TextureWrapMode), u, true);
                if (Look("wrapv") is string v) importer.wrapModeV = (TextureWrapMode)Enum.Parse(typeof(TextureWrapMode), v, true);
                if (Look("filter") is string f) importer.filterMode = (FilterMode)Enum.Parse(typeof(FilterMode), f, true);
                if (Look("mips") == "0") importer.mipmapEnabled = false;
                if (Look("aniso") is string a) importer.anisoLevel = int.Parse(a);
                if (Look("cube") == "1") { importer.textureShape = TextureImporterShape.TextureCube; importer.generateCubemap = TextureImporterGenerateCubemap.AutoCubemap; }
                importer.SaveAndReimport();
            }
            return AssetDatabase.LoadAssetAtPath<Texture>(path);
        }

        static Mesh SaveMesh(Mesh made, string folder, string name, IEnumerable<Mesh> taken)
        {
            string path = folder + "/" + name + ".asset";
            var others = new HashSet<string>(taken.Select(AssetDatabase.GetAssetPath), StringComparer.OrdinalIgnoreCase);
            for (int i = 2; others.Contains(path); i++) path = folder + "/" + name + " " + i + ".asset";
            var old = AssetDatabase.LoadAssetAtPath<Mesh>(path);
            if (!old) { AssetDatabase.CreateAsset(made, path); return made; }
            made.name = old.name;
            EditorUtility.CopySerialized(made, old);
            EditorUtility.SetDirty(old);
            AssetDatabase.SaveAssetIfDirty(old);
            UnityEngine.Object.DestroyImmediate(made);
            return old;
        }

        static Material SaveMaterial(Material made, string path)
        {
            var old = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (!old) { AssetDatabase.CreateAsset(made, path); return made; }
            made.name = old.name;
            EditorUtility.CopySerialized(made, old);
            EditorUtility.SetDirty(old);
            AssetDatabase.SaveAssetIfDirty(old);
            UnityEngine.Object.DestroyImmediate(made);
            return old;
        }

        static void MakeFolder(string path)
        {
            if (AssetDatabase.IsValidFolder(path)) return;
            string parent = Path.GetDirectoryName(path).Replace('\\', '/');
            MakeFolder(parent);
            AssetDatabase.CreateFolder(parent, Path.GetFileName(path));
        }

        /// <summary>Names come from the file, so nothing in them may lead out of the folder.</summary>
        internal static string Safe(string name, string fallback)
        {
            var s = Regex.Replace(name ?? "", "[\\\\/:*?\"<>|\\x00-\\x1f]", "_").Trim().Trim('.').Trim();
            if (s.Length > 80) s = s.Substring(0, 80).Trim();
            return s == "" ? fallback : s;
        }
    }
}
