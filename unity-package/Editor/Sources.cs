using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace ParticleWeb
{
    /// <summary>The objects without a particle system that particles are born on: meshes, sprites and characters.</summary>
    static class Sources
    {
        /// <summary>Puts the renderer that a node asks for onto its GameObject.</summary>
        public static void Show(GameObject go, Sys s, ModelData[] models, string folder, string prefab, List<string> path, List<string> warnings, Func<string, Texture2D> tex, Func<string, Mesh> meshes, Func<Material, string, Material> save, Func<Mesh, Mesh> keep)
        {
            var o = s.source;
            if (o == null || string.IsNullOrEmpty(o.kind) || o.kind == "None") return;
            if (o.kind == "MeshRenderer")
            {
                var mesh = Builder.GetMesh(o.mesh, meshes);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                Dress(go.AddComponent<MeshRenderer>(), mesh, o.visible, save(Paint(o.color, tex(o.baseMap)), s.name));
            }
            else if (o.kind == "SpriteRenderer")
            {
                var r = go.AddComponent<SpriteRenderer>();
                if (!string.IsNullOrEmpty(o.sprite)) r.sprite = SaveSprite(NewSprite(tex(o.sprite), o.pixelsPerUnit, o.pivot), folder);
                r.color = o.color; r.flipX = o.flipX; r.flipY = o.flipY; r.sortingOrder = o.sortingOrder; r.enabled = o.visible;
                if (SortingLayer.layers.Any(l => l.name == o.sortingLayer)) r.sortingLayerName = o.sortingLayer;
                else warnings.Add(s.name + "：專案沒有 Sorting Layer「" + o.sortingLayer + "」，改用 Default。");
            }
            else if (o.kind == "SkinnedMeshRenderer")
            {
                var m = models?.FirstOrDefault(x => x.@ref == o.model);
                if (m != null && m.whole) Build(go, m, o, folder, tex, save, keep);
                else Adopt(go, s, m, prefab, path, warnings);
            }
        }

        /// <summary>One material for each submesh; the last one also goes to all that follow.</summary>
        static void Dress(Renderer r, Mesh mesh, bool visible, params Material[] materials)
        {
            r.sharedMaterials = Enumerable.Range(0, Mathf.Max(1, mesh.subMeshCount)).Select(i => materials[Mathf.Min(i, materials.Length - 1)]).ToArray();
            r.enabled = visible;
        }

        /// <summary>Plain and without highlights, as the web version shows it.</summary>
        static Material Paint(Color color, Texture2D map)
        {
            var shader = Shader.Find("Universal Render Pipeline/Simple Lit");
            if (!shader) throw new Exception("找不到 shader「Universal Render Pipeline/Simple Lit」，這個專案需要使用 URP。");
            var m = new Material(shader);
            m.SetColor("_BaseColor", color);
            // This one is hidden in URP, yet it is what particles take their colour from.
            m.SetColor("_Color", color);
            m.SetTexture("_BaseMap", map);
            m.SetFloat("_SpecularHighlights", 1); /* the second of "Specular" and "None" */ m.SetColor("_SpecColor", Color.black); m.SetFloat("_Smoothness", 0);
            return m;
        }

        /// <summary>The whole picture on two triangles.</summary>
        public static Sprite NewSprite(Texture2D t, float perUnit, Vector2 pivot)
        {
            return Sprite.Create(t, new Rect(0, 0, t.width, t.height), pivot, perUnit, 0, SpriteMeshType.FullRect);
        }
        public static Sprite SaveSprite(Sprite made, string folder)
        {
            // Pivot and scale belong to the sprite, so each combination is one of its own.
            string name = (made.texture ? made.texture.name : "Sprite") + " " + made.pixelsPerUnit + " " + (made.pivot.x / made.rect.width).ToString("0.###") + " " + (made.pivot.y / made.rect.height).ToString("0.###");
            string path = folder + "/" + Importer.Safe(name, "Sprite") + ".asset";
            made.name = Path.GetFileNameWithoutExtension(path);
            var old = AssetDatabase.LoadAssetAtPath<Sprite>(path);
            if (!old) { AssetDatabase.CreateAsset(made, path); return made; }
            EditorUtility.CopySerialized(made, old);
            EditorUtility.SetDirty(old);
            AssetDatabase.SaveAssetIfDirty(old);
            UnityEngine.Object.DestroyImmediate(made);
            return old;
        }

        // ---- characters

        static Quaternion Turn(float[] r) { return new Quaternion(r[0], r[1], r[2], r[3]); }

        static void Build(GameObject go, ModelData m, Source o, string folder, Func<string, Texture2D> tex, Func<Material, string, Material> save, Func<Mesh, Mesh> keep)
        {
            var nodes = new List<Transform>();
            var paths = new List<string>();
            foreach (var n in m.nodes)
            {
                var parent = n.parent < 0 ? go.transform : nodes[n.parent];
                // A clip finds its bones by name, so siblings must not share one.
                string name = string.IsNullOrEmpty(n.name) ? "Node" : n.name.Replace('/', '_'), free = name;
                for (int i = 1; parent.Find(free); i++) free = name + " " + i;
                var t = new GameObject(free).transform;
                t.SetParent(parent, false);
                t.localPosition = n.t; t.localRotation = Turn(n.r); t.localScale = n.s;
                nodes.Add(t); paths.Add(n.parent < 0 ? free : paths[n.parent] + "/" + free);
            }
            var known = new Dictionary<string, Material>();
            foreach (var p in m.meshes)
            {
                var mesh = Builder.NewMesh(p.mesh);
                mesh.name = Importer.Safe(m.name + " " + p.name, "Mesh");
                var look = p.looks.Select(l =>
                {
                    // The parts of a character mostly share what they look like.
                    string map = string.IsNullOrEmpty(o.baseMap) ? l.map : o.baseMap, key = l.color + "|" + map;
                    return known.TryGetValue(key, out var made) ? made : known[key] = save(Paint(l.color, tex(map)), m.name);
                }).ToArray();
                var at = nodes[p.node].gameObject;
                if (!Skinned(p)) { mesh = keep(mesh); at.AddComponent<MeshFilter>().sharedMesh = mesh; Dress(at.AddComponent<MeshRenderer>(), mesh, o.visible, look); continue; }
                mesh.boneWeights = Enumerable.Range(0, mesh.vertexCount).Select(i => new BoneWeight
                {
                    boneIndex0 = p.skin.indices[i * 4], boneIndex1 = p.skin.indices[i * 4 + 1], boneIndex2 = p.skin.indices[i * 4 + 2], boneIndex3 = p.skin.indices[i * 4 + 3],
                    weight0 = p.skin.weights[i * 4], weight1 = p.skin.weights[i * 4 + 1], weight2 = p.skin.weights[i * 4 + 2], weight3 = p.skin.weights[i * 4 + 3],
                }).ToArray();
                mesh.bindposes = Enumerable.Range(0, p.skin.bones.Length).Select(i =>
                {
                    var b = Matrix4x4.identity;
                    for (int k = 0; k < 12; k++) b[k / 4, k % 4] = p.skin.bind[i * 12 + k];
                    return b;
                }).ToArray();
                mesh = keep(mesh);
                var r = at.AddComponent<SkinnedMeshRenderer>();
                r.sharedMesh = mesh; r.bones = p.skin.bones.Select(b => nodes[b]).ToArray(); r.rootBone = p.skin.root < 0 ? null : nodes[p.skin.root];
                r.localBounds = new Bounds(p.box.center, p.box.half * 2);
                r.quality = SkinQuality.Bone4; r.updateWhenOffscreen = false;
                Dress(r, mesh, o.visible, look);
            }
            var clip = o.clip == NoClip ? null : m.clips.FirstOrDefault(c => c.name == o.clip) ?? m.clips.FirstOrDefault();
            if (clip == null) return;
            var player = go.AddComponent<Animation>();
            player.clip = SaveClip(NewClip(clip, o, paths, m.name), folder);
            player.AddClip(player.clip, player.clip.name);
            player.playAutomatically = true; player.cullingType = AnimationCullingType.AlwaysAnimate;
        }
        const string NoClip = "\u2014";
        static bool Skinned(ModelPart p) { return p.skin?.bones != null && p.skin.bones.Length > 0; }

        /// <summary>A clip that plays from where the web version does, and at its speed.</summary>
        static AnimationClip NewClip(ClipData c, Source o, List<string> paths, string model)
        {
            var clip = new AnimationClip { legacy = true, name = Importer.Safe(model + " " + c.name, "Clip"), wrapMode = o.clipLoop ? WrapMode.Loop : WrapMode.ClampForever, frameRate = 60 };
            float speed = Mathf.Abs(o.clipSpeed), length = Mathf.Max(1e-4f, c.length);
            foreach (var t in c.tracks)
            {
                int size = t.path == "r" ? 4 : 3;
                string property = t.path == "t" ? "localPosition." : t.path == "r" ? "localRotation." : "localScale.";
                for (int k = 0; k < size; k++) clip.SetCurve(paths[t.node], typeof(Transform), property + "xyzw"[k], Line(Moments(t, size, k, o, speed, length)));
            }
            return clip;
        }
        static float At(TrackData t, int size, int k, float time)
        {
            int n = t.times.Length, i = 0;
            if (time <= t.times[0]) return t.values[k];
            if (time >= t.times[n - 1]) return t.values[(n - 1) * size + k];
            while (t.times[i + 1] <= time) i++;
            return Mathf.Lerp(t.values[i * size + k], t.values[(i + 1) * size + k], Mathf.InverseLerp(t.times[i], t.times[i + 1], time));
        }
        /// <summary>Time and value, from Start Time on. A loop is cut there and put together again; one that does not loop holds still outside of the clip.</summary>
        static List<Vector2> Moments(TrackData t, int size, int k, Source o, float speed, float length)
        {
            var list = new List<Vector2>();
            if (speed == 0) { float at = o.clipLoop ? Mathf.Repeat(o.clipOffset, length) : Mathf.Clamp(o.clipOffset, 0, length); list.Add(new Vector2(0, At(t, size, k, at))); list.Add(new Vector2(1, list[0].y)); return list; }
            bool back = o.clipSpeed < 0;
            var keys = t.times.Where(x => x > 0 && x < length).Concat(new[] { 0f, length }).Distinct().OrderBy(x => x);
            if (!o.clipLoop)
            {
                foreach (var x in keys) list.Add(new Vector2((x - o.clipOffset) * (back ? -1 : 1) / speed, At(t, size, k, x)));
                list.Sort((a, b) => a.x.CompareTo(b.x));
                var start = new Vector2(0, At(t, size, k, Mathf.Clamp(o.clipOffset, 0, length)));
                list.RemoveAll(p => p.x <= 0); list.Insert(0, start);
                return list;
            }
            float from = Mathf.Repeat(o.clipOffset, length);
            float When(float x) { return Mathf.Repeat(back ? from - x : x - from, length) / speed; }
            list.Add(new Vector2(0, At(t, size, k, from))); list.Add(new Vector2(length / speed, At(t, size, k, from)));
            foreach (var x in keys)
            {
                if (x == 0 || x == length)
                {
                    // Where the clip starts over there may be a jump.
                    if (from == 0) continue;
                    float seam = When(0);
                    list.Add(new Vector2(seam - 1e-4f, At(t, size, k, back ? 0 : length))); list.Add(new Vector2(seam, At(t, size, k, back ? length : 0)));
                }
                else if (x != from) list.Add(new Vector2(When(x), At(t, size, k, x)));
            }
            if (from == 0) { list[0] = new Vector2(0, At(t, size, k, back ? length : 0)); list[1] = new Vector2(length / speed, At(t, size, k, back ? 0 : length)); }
            return list.GroupBy(p => p.x).Select(g => g.First()).OrderBy(p => p.x).ToList();
        }
        static AnimationCurve Line(List<Vector2> p)
        {
            float Slope(int a, int b) { return a < 0 || b >= p.Count ? 0 : (p[b].y - p[a].y) / (p[b].x - p[a].x); }
            return new AnimationCurve(p.Select((v, i) => new Keyframe(v.x, v.y, Slope(i - 1, i), Slope(i, i + 1))).ToArray());
        }
        static AnimationClip SaveClip(AnimationClip made, string folder)
        {
            string path = AssetDatabase.GenerateUniqueAssetPath(folder + "/" + made.name + ".anim"), same = folder + "/" + made.name + ".anim";
            var old = AssetDatabase.LoadAssetAtPath<AnimationClip>(same);
            if (!old) { AssetDatabase.CreateAsset(made, path); return made; }
            EditorUtility.CopySerialized(made, old);
            EditorUtility.SetDirty(old);
            AssetDatabase.SaveAssetIfDirty(old);
            UnityEngine.Object.DestroyImmediate(made);
            return old;
        }

        /// <summary>Without the model in the file: what was under this node in the prefab before, or a model of that name in the project.</summary>
        static void Adopt(GameObject go, Sys s, ModelData m, string prefab, List<string> path, List<string> warnings)
        {
            var old = AssetDatabase.LoadAssetAtPath<GameObject>(prefab);
            var there = old ? old.transform : null;
            foreach (var n in path) there = there ? there.Cast<Transform>().FirstOrDefault(c => c.name == n) : null;
            if (there)
            {
                bool any = false;
                var linked = PrefabUtility.LoadPrefabContents(prefab);
                try
                {
                    var from = linked.transform;
                    foreach (var n in path) from = from.Cast<Transform>().First(c => c.name == n);
                    foreach (var child in from.Cast<Transform>().Where(c => c.GetComponentInChildren<SkinnedMeshRenderer>(true)).ToArray())
                    {
                        // A nested prefab stays linked to its asset, with whatever was changed on it.
                        GameObject copy;
                        var asset = PrefabUtility.IsAnyPrefabInstanceRoot(child.gameObject) ? PrefabUtility.GetCorrespondingObjectFromSource(child.gameObject) : null;
                        if (asset)
                        {
                            copy = (GameObject)PrefabUtility.InstantiatePrefab(asset, go.scene);
                            PrefabUtility.SetPropertyModifications(copy, PrefabUtility.GetPropertyModifications(child.gameObject));
                            foreach (var extra in child.GetComponents<Component>().Where(c => PrefabUtility.IsAddedComponentOverride(c))) { UnityEditorInternal.ComponentUtility.CopyComponent(extra); UnityEditorInternal.ComponentUtility.PasteComponentAsNew(copy); }
                        }
                        else { copy = UnityEngine.Object.Instantiate(child.gameObject); copy.name = child.name; UnityEngine.SceneManagement.SceneManager.MoveGameObjectToScene(copy, go.scene); }
                        copy.transform.SetParent(go.transform, false);
                        any = true;
                    }
                }
                finally { PrefabUtility.UnloadPrefabContents(linked); }
                if (any) return;
            }
            string name = m?.name ?? "";
            var found = name == "" ? null : AssetDatabase.FindAssets("t:Model").Concat(AssetDatabase.FindAssets("t:Prefab")).Select(AssetDatabase.GUIDToAssetPath)
                .Where(p => p != prefab && string.Equals(Path.GetFileNameWithoutExtension(p), name, StringComparison.OrdinalIgnoreCase)).Select(AssetDatabase.LoadAssetAtPath<GameObject>).FirstOrDefault(g => g && g.GetComponentInChildren<SkinnedMeshRenderer>(true));
            if (!found)
            {
                warnings.Add(s.name + "：設定檔沒有包含角色模型" + (name == "" ? "" : "「" + name + "」") + "，專案裡也找不到同名的模型。請把角色放到 prefab 的「" + s.name + "」下面，再重新匯入一次，粒子就會從它身上發射。");
                return;
            }
            ((GameObject)PrefabUtility.InstantiatePrefab(found, go.scene)).transform.SetParent(go.transform, false);
            warnings.Add(s.name + "：使用專案裡的模型 " + AssetDatabase.GetAssetPath(found) + "。它的動畫要在 Unity 另外設定播放。");
        }

        /// <summary>Connects a shape with the renderer it emits from, once every node is there.</summary>
        public static void Link(ParticleSystem ps, Sys s, Sys[] systems, List<Transform> nodes, List<string> warnings)
        {
            var sh = s.shape;
            if (sh.shapeType != "MeshRenderer" && sh.shapeType != "SkinnedMeshRenderer" && sh.shapeType != "SpriteRenderer") return;
            var h = ps.shape;
            int k = Array.FindIndex(systems, n => !n.particles && n.source != null && n.source.kind == sh.shapeType && n.name == sh.source);
            if (k < 0) { if (sh.enabled) warnings.Add(s.name + "：找不到 Shape 要用的物件「" + sh.source + "」，粒子會從系統的中心發射。"); return; }
            if (sh.shapeType == "MeshRenderer") h.meshRenderer = nodes[k].GetComponent<MeshRenderer>();
            else if (sh.shapeType == "SpriteRenderer") h.spriteRenderer = nodes[k].GetComponent<SpriteRenderer>();
            else
            {
                var all = nodes[k].GetComponentsInChildren<SkinnedMeshRenderer>(true);
                var r = all.FirstOrDefault(x => x.name == sh.sourceMesh || x.sharedMesh && x.sharedMesh.name == sh.sourceMesh) ?? all.FirstOrDefault();
                h.skinnedMeshRenderer = r;
                if (r && r.sharedMesh && !r.sharedMesh.isReadable) warnings.Add(s.name + "：模型「" + r.sharedMesh.name + "」沒有開啟 Read/Write，遊戲建置後可能無法從它發射粒子。請在模型的匯入設定勾選 Read/Write。");
            }
        }
    }
}
