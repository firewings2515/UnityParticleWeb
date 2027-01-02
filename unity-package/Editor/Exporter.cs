using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;

namespace ParticleWeb
{
    /// <summary>
    /// Turns an effect of the project into a file that the web version opens. From a script:
    /// <c>ParticleWeb.Exporter.Export(gameObject, "C:/fire.json")</c>. What the web version cannot show is listed in the file.
    /// </summary>
    public sealed class Exporter
    {
        const string Title = "Particle Web";
        const int Most = 256;

        [MenuItem("Tools/Particle Web/匯出到網頁…", true)] [MenuItem("GameObject/Particle Web/匯出到網頁…", true)] [MenuItem("Assets/Particle Web/匯出到網頁…", true)]
        static bool Can() { return Selection.gameObjects.Any(g => g.GetComponentInChildren<ParticleSystem>(true)); }
        [MenuItem("Tools/Particle Web/匯出到網頁…")] [MenuItem("Assets/Particle Web/匯出到網頁…")] static void Pick() { Ask(); }
        // This menu calls once for every object that is selected.
        [MenuItem("GameObject/Particle Web/匯出到網頁…", false, 30)] static void PickObject(MenuCommand c) { if (!c.context || c.context == Selection.gameObjects.FirstOrDefault()) Ask(); }

        static void Ask()
        {
            var all = Selection.gameObjects.Where(g => g.GetComponentInChildren<ParticleSystem>(true)).ToArray();
            string from = EditorPrefs.GetString("ParticleWeb.Folder");
            var many = all.Where(g => Count(g) > Most).ToArray();
            if (many.Length > 0 && !EditorUtility.DisplayDialog(Title, string.Join("\n", many.Take(10).Select(g => "「" + g.name + "」有 " + Count(g) + " 個物件")) + "\n\n網頁一個檔案最多 " + Most + " 個，後面的不會匯出。要完整匯出，請取消，改成分別選取底下的子物件。", "仍要匯出", "取消")) return;
            if (all.Length == 1)
            {
                var file = EditorUtility.SaveFilePanel("匯出到網頁", from, Importer.Safe(all[0].name, "Effect") + ".json", "json");
                if (string.IsNullOrEmpty(file)) return;
                EditorPrefs.SetString("ParticleWeb.Folder", Path.GetDirectoryName(file));
                Try(all[0], file);
                return;
            }
            var folder = EditorUtility.OpenFolderPanel("匯出 " + all.Length + " 個特效到資料夾", from, "");
            if (string.IsNullOrEmpty(folder)) return;
            var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var g in all)
            {
                string name = Importer.Safe(g.name, "Effect"), free = name;
                for (int i = 2; !used.Add(free) || File.Exists(folder + "/" + free + ".json"); i++) free = name + " " + i;
                Try(g, folder + "/" + free + ".json");
            }
        }
        /// <summary>How many objects of the web version an effect takes: those that show something, and all above them.</summary>
        static int Count(GameObject g) { return g.GetComponentsInChildren<Transform>(true).Count(t => t.GetComponentsInChildren<Transform>(true).Any(Shows)) - (Silent(g.transform) ? 1 : 0); }
        static void Try(GameObject g, string file)
        {
            try
            {
                var notes = Export(g, file);
                foreach (var n in notes) Debug.LogWarning(Title + "：" + n, g);
                Debug.Log(Title + "：已匯出 " + file + (notes.Count > 0 ? "，有 " + notes.Count + " 項和網頁不同，請看上面的訊息。" : ""), g);
            }
            catch (Exception e) { Debug.LogException(e, g); if (!Application.isBatchMode) EditorUtility.DisplayDialog(Title, "無法匯出「" + g.name + "」\n\n" + e.Message, "確定"); }
        }

        /// <summary>Writes the file and returns what will not be the same on the web.</summary>
        public static List<string> Export(GameObject effect, string file)
        {
            var json = Json(effect, out var notes);
            File.WriteAllText(file, json, new UTF8Encoding(false));
            return notes;
        }
        public static string Json(GameObject effect, out List<string> notes)
        {
            var e = new Exporter(effect);
            var data = e.Read();
            notes = e.notes.Distinct().ToList();
            data.notes = notes.ToArray();
            // The web version writes a stepped tangent as null, which JsonUtility cannot.
            var json = Regex.Replace(JsonUtility.ToJson(data), "(?<=\":|[\\[,])-?(?:NaN|Infinity|inf)(?=[,}\\]])", "0");
            return Regex.Replace(json, "\"(inTangent|outTangent)\":[^,}]*[eE]\\+?30(?=[,}])", "\"$1\":null");
        }

        readonly GameObject top; readonly List<string> notes = new List<string>();
        readonly List<Transform> nodes = new List<Transform>(); readonly Dictionary<Transform, string> names = new Dictionary<Transform, string>();
        readonly Dictionary<string, string> pictures = new Dictionary<string, string>(); readonly Dictionary<Mesh, string> meshes = new Dictionary<Mesh, string>();
        readonly Dictionary<string, ShaderFile> shaders = new Dictionary<string, ShaderFile>();
        /// <summary>By shader made in Shader Graph: the pictures that are chosen on its nodes.</summary>
        readonly Dictionary<string, Dictionary<string, Texture>> onNodes = new Dictionary<string, Dictionary<string, Texture>>();
        /// <summary>What an included file is called on the web, by where it is on the disk.</summary>
        readonly Dictionary<string, string> files = new Dictionary<string, string>();
        Exporter(GameObject effect) { top = effect; }
        string about = "";
        void Note(string text) { notes.Add((about == "" ? "" : about + "：") + text); }

        // ---- the tree

        /// <summary>The one that the importer puts on top, so that an effect that came from the web goes back as it was.</summary>
        static bool Silent(Transform t)
        {
            var p = t.GetComponent<ParticleSystem>(); var r = t.GetComponent<ParticleSystemRenderer>();
            return p && r && !r.enabled && !p.emission.enabled && !p.shape.enabled && !p.subEmitters.enabled && p.main.maxParticles == 1 && t.childCount > 0 && t.localRotation == Quaternion.identity && t.localScale == Vector3.one;
        }
        /// <summary>Where an object is below another: every name, and which it is of the siblings of that name. The web version finds the layers of a recording by it.</summary>
        internal static string Where(Transform top, Transform t)
        {
            if (t == top) return "/";
            int same = 0; foreach (Transform c in t.parent) { if (c == t) break; if (c.name == t.name) same++; }
            return (t.parent == top ? "" : Where(top, t.parent)) + "/" + t.name.Replace("\\", "\\\\").Replace("/", "\\/") + "#" + same;
        }
        static bool Shows(Transform t) { return t.GetComponent<ParticleSystem>() || t.GetComponent<MeshRenderer>() || t.GetComponent<SpriteRenderer>() || t.GetComponent<SpriteMask>() || t.GetComponent<SkinnedMeshRenderer>(); }

        EffectData Read()
        {
            if (!top.GetComponentInChildren<ParticleSystem>(true)) throw new Exception("「" + top.name + "」裡沒有粒子系統。");
            if (QualitySettings.activeColorSpace != ColorSpace.Linear) Note("專案的 Color Space 是 Gamma，網頁以 Linear 顯示，顏色與混合會不同。");
            if (!GraphicsSettings.currentRenderPipeline) Note("專案沒有啟用 URP，網頁模擬的是 URP。");
            var depths = new Dictionary<Transform, int>();
            void Walk(Transform t, int depth)
            {
                // Force fields, colliders and planes travel with the module that uses them; what is left empty shows nothing.
                if (!t.GetComponentsInChildren<Transform>(true).Any(Shows)) return;
                nodes.Add(t); depths[t] = depth;
                foreach (Transform c in t) Walk(c, depth + 1);
            }
            bool silent = Silent(top.transform);
            if (silent) foreach (Transform c in top.transform) Walk(c, 0); else Walk(top.transform, 0);
            if (nodes.Count > Most) { Note("有 " + nodes.Count + " 個物件，網頁最多 " + Most + " 個，後面的沒有匯出：" + string.Join("、", nodes.Skip(Most).Select(n => n.name)) + "。"); nodes.RemoveRange(Most, nodes.Count - Most); }
            // The web version finds systems by their name.
            foreach (var t in nodes) { string free = t.name; for (int i = 2; names.ContainsValue(free); i++) free = t.name + " " + i; names[t] = free; }

            var data = new EffectData { format = Importer.Format, version = Importer.Version, name = top.name, sortingLayers = SortingLayer.layers.Select(l => l.name).ToArray(), systems = nodes.Select(t => Node(t, depths[t])).ToArray() };
            data.shaders = shaders.Values.ToArray();
            about = "";
            return data;
        }

        Sys Node(Transform t, int depth)
        {
            about = names[t];
            // The first one takes in all that is above it, so that it stands where it does in the scene.
            bool first = depth == 0;
            var s = new Sys { name = names[t], path = Where(top.transform, t), depth = depth, active = t.gameObject.activeSelf, transform = new Tr { position = first ? t.position : t.localPosition, rotation = Turn(first ? t.eulerAngles : t.localEulerAngles), scale = first ? t.lossyScale : t.localScale } };
            s.transform.exact = new Exact { of = s.transform.rotation, turn = first ? t.rotation : t.localRotation };
            var ps = t.GetComponent<ParticleSystem>();
            s.particles = ps;
            if (ps)
            {
                System(s, ps);
                if (t.GetComponent<MeshRenderer>() || t.GetComponent<SkinnedMeshRenderer>()) Note("同一個物件上的模型沒有匯出，網頁的一個物件只能有一種。");
            }
            else s.source = Shown(t);
            foreach (var c in t.GetComponents<Component>())
            {
                if (!c) { Note("有遺失的腳本。"); continue; }
                if (c is Animator || c is Animation) Note(c.GetType().Name + " 不會匯出，物件在網頁是靜止的。");
                else if (c is MonoBehaviour b && b.enabled && !(c is ParticleSystemForceField)) Note("腳本「" + c.GetType().Name + "」不會匯出，它對特效的影響不會出現。");
                else if (c is Light || c is TrailRenderer || c is LineRenderer) Note(c.GetType().Name + " 不會匯出。");
            }
            return s;
        }

        // ---- values

        /// <summary>As one would write it: -90 instead of 270.</summary>
        static Vector3 Turn(Vector3 v) { for (int i = 0; i < 3; i++) if (v[i] > 180) v[i] -= 360; return v; }

        static readonly Key[] Flat = { new Key { time = 0, value = 0 }, new Key { time = 1, value = 0 } };
        static float Tan(float v) { return float.IsInfinity(v) || float.IsNaN(v) ? 1e30f : v; }
        Key[] Keys(AnimationCurve c)
        {
            if (c == null || c.length == 0) return Flat;
            float last = c[c.length - 1].time;
            if (c.preWrapMode != WrapMode.ClampForever && c.preWrapMode != WrapMode.Clamp && c.preWrapMode != WrapMode.Default && c[0].time > 0 || c.postWrapMode != WrapMode.ClampForever && c.postWrapMode != WrapMode.Clamp && c.postWrapMode != WrapMode.Default && last < 1)
                Note("曲線在頭尾之外設為重複，網頁會維持在頭尾的數值。");
            return c.keys.Select(k => new Key { time = k.time, value = k.value, inTangent = Tan(k.inTangent), outTangent = Tan(k.outTangent), inWeight = k.inWeight, outWeight = k.outWeight, weightedMode = (int)k.weightedMode }).ToArray();
        }
        /// <summary>To degrees, and to the round number that it was set to.</summary>
        static float Degrees(float v) { float d = v * Mathf.Rad2Deg, near = (float)Math.Round(d, 3); return Mathf.Abs(near * Mathf.Deg2Rad - v) <= Mathf.Abs(v) * 2.4e-7f ? near : d; }
        Curve Conv(ParticleSystem.MinMaxCurve c, bool degrees = false)
        {
            float To(float v) { return degrees ? Degrees(v) : v; }
            // Only what the mode uses: Unity may leave anything in the rest, even what is no number.
            bool curved = c.mode == ParticleSystemCurveMode.Curve || c.mode == ParticleSystemCurveMode.TwoCurves, two = c.mode == ParticleSystemCurveMode.TwoConstants;
            return new Curve { mode = c.mode.ToString(), constantMin = two ? To(c.constantMin) : 0, constantMax = curved ? 0 : To(c.constantMax), curveMultiplier = curved ? To(c.curveMultiplier) : 1, curveMin = c.mode == ParticleSystemCurveMode.TwoCurves ? Keys(c.curveMin) : Flat, curveMax = curved ? Keys(c.curveMax) : Flat };
        }
        Grad Conv(Gradient g)
        {
            if (g == null) g = new Gradient();
            if (g.mode != GradientMode.Blend && g.mode != GradientMode.Fixed) Note("漸層模式「" + g.mode + "」網頁不支援，改用 Blend。");
            return new Grad { mode = g.mode == GradientMode.Fixed ? "Fixed" : "Blend", colorKeys = g.colorKeys.Select(k => new CKey { r = k.color.r, g = k.color.g, b = k.color.b, time = k.time }).ToArray(), alphaKeys = g.alphaKeys.Select(k => new AKey { alpha = k.alpha, time = k.time }).ToArray() };
        }
        MGrad Conv(ParticleSystem.MinMaxGradient g) { var white = new Gradient(); bool two = g.mode == ParticleSystemGradientMode.TwoColors, both = g.mode == ParticleSystemGradientMode.TwoGradients, flat = two || g.mode == ParticleSystemGradientMode.Color; return new MGrad { mode = g.mode.ToString(), colorMin = two ? g.colorMin : Color.white, colorMax = flat ? g.colorMax : Color.white, gradientMin = Conv(both ? g.gradientMin : white), gradientMax = Conv(flat ? white : g.gradientMax) }; }
        static Range Conv(Vector2 v) { return new Range { min = v.x, max = v.y }; }
        string Space(ParticleSystemSimulationSpace s, string what)
        {
            if (s != ParticleSystemSimulationSpace.Custom) return s.ToString();
            Note(what + "設為 Custom，網頁不支援，改用 World。");
            return "World";
        }

        // ---- a system

        void System(Sys s, ParticleSystem ps)
        {
            var m = ps.main; var r = ps.GetComponent<ParticleSystemRenderer>();
            s.main = new Main
            {
                duration = m.duration, loop = m.loop, prewarm = m.prewarm, startDelay = Conv(m.startDelay), startLifetime = Conv(m.startLifetime), startSpeed = Conv(m.startSpeed), startSize3D = m.startSize3D,
                startSize = Conv(m.startSizeX), startSizeY = Conv(m.startSizeY), startSizeZ = Conv(m.startSizeZ), startRotation3D = m.startRotation3D, startRotation = Conv(m.startRotationZ, true), startRotationX = Conv(m.startRotationX, true), startRotationY = Conv(m.startRotationY, true),
                flipRotation = m.flipRotation, startColor = Conv(m.startColor), gravityModifier = Conv(m.gravityModifier), simulationSpace = Space(m.simulationSpace, "Simulation Space "), simulationSpeed = m.simulationSpeed, scalingMode = m.scalingMode.ToString(), maxParticles = m.maxParticles,
                ringBufferMode = m.ringBufferMode.ToString(), ringBufferLoop = Conv(m.ringBufferLoopRange), stopAction = m.stopAction.ToString(), useUnscaledTime = m.useUnscaledTime, useAutoRandomSeed = ps.useAutoRandomSeed, randomSeed = ps.randomSeed,
            };
            if (m.gravitySource != ParticleSystemGravitySource.Physics3D) Note("Gravity Source 是 2D Physics，網頁用 3D 的重力（9.81，向下）。");
            else if (Physics.gravity != new Vector3(0, -9.81f, 0) && (m.gravityModifier.constantMax != 0 || m.gravityModifier.mode != ParticleSystemCurveMode.Constant)) Note("專案的重力是 " + Physics.gravity + "，網頁用 (0, -9.81, 0)。");

            var e = ps.emission; var bursts = new ParticleSystem.Burst[e.burstCount]; e.GetBursts(bursts);
            s.emission = new Emission { enabled = e.enabled, rateOverTime = Conv(e.rateOverTime), rateOverDistance = Conv(e.rateOverDistance), bursts = bursts.Select(b => new Burst { time = b.time, count = Conv(b.count), cycleCount = b.cycleCount, repeatInterval = b.repeatInterval, probability = b.probability }).ToArray() };
            s.shape = Conv(ps.shape);
            Motion(s, ps);

            var col = ps.colorOverLifetime; s.colorOverLifetime = new ColorMod { enabled = col.enabled, color = Conv(col.color) };
            var size = ps.sizeOverLifetime; s.sizeOverLifetime = new SizeMod { enabled = size.enabled, separateAxes = size.separateAxes, size = Conv(size.x), y = Conv(size.y), z = Conv(size.z) };
            var rot = ps.rotationOverLifetime; s.rotationOverLifetime = new RotMod { enabled = rot.enabled, separateAxes = rot.separateAxes, x = Conv(rot.x, true), y = Conv(rot.y, true), z = Conv(rot.z, true) };
            s.textureSheetAnimation = Conv(ps.textureSheetAnimation);
            s.customData = new CustomMod { enabled = ps.customData.enabled, custom1 = Custom(ps, ParticleSystemCustomData.Custom1), custom2 = Custom(ps, ParticleSystemCustomData.Custom2) };
            if (ps.lights.enabled) Note("Lights 模組網頁不支援。");
            Subs(s, ps);
            s.renderer = Conv(r, ps);
        }

        void Motion(Sys s, ParticleSystem ps)
        {
            var v = ps.velocityOverLifetime;
            s.velocityOverLifetime = new VelocityMod
            {
                enabled = v.enabled, x = Conv(v.x), y = Conv(v.y), z = Conv(v.z), orbitalX = Conv(v.orbitalX), orbitalY = Conv(v.orbitalY), orbitalZ = Conv(v.orbitalZ),
                orbitalOffsetX = Conv(v.orbitalOffsetX), orbitalOffsetY = Conv(v.orbitalOffsetY), orbitalOffsetZ = Conv(v.orbitalOffsetZ), radial = Conv(v.radial), speedModifier = Conv(v.speedModifier), space = Space(v.space, "Velocity over Lifetime 的 Space "),
            };
            var l = ps.limitVelocityOverLifetime;
            s.limitVelocityOverLifetime = new LimitMod { enabled = l.enabled, separateAxes = l.separateAxes, limit = Conv(l.separateAxes ? l.limitX : l.limit), limitY = Conv(l.limitY), limitZ = Conv(l.limitZ), space = Space(l.space, "Limit Velocity 的 Space "), dampen = l.dampen, drag = Conv(l.drag), multiplyDragByParticleSize = l.multiplyDragByParticleSize, multiplyDragByParticleVelocity = l.multiplyDragByParticleVelocity };
            var h = ps.inheritVelocity; s.inheritVelocity = new InheritMod { enabled = h.enabled, mode = h.mode.ToString(), curve = Conv(h.curve) };
            var t = ps.lifetimeByEmitterSpeed; s.lifetimeByEmitterSpeed = new EmitterSpeedMod { enabled = t.enabled, curve = Conv(t.curve), range = Conv(t.range) };
            var f = ps.forceOverLifetime; s.forceOverLifetime = new ForceMod { enabled = f.enabled, x = Conv(f.x), y = Conv(f.y), z = Conv(f.z), space = Space(f.space, "Force over Lifetime 的 Space "), randomized = f.randomized };
            var col = ps.colorBySpeed; s.colorBySpeed = new ColorSpeedMod { enabled = col.enabled, color = Conv(col.color), range = Conv(col.range) };
            var z = ps.sizeBySpeed; s.sizeBySpeed = new SizeSpeedMod { enabled = z.enabled, separateAxes = z.separateAxes, size = Conv(z.x), y = Conv(z.y), z = Conv(z.z), range = Conv(z.range) };
            var r = ps.rotationBySpeed; s.rotationBySpeed = new RotSpeedMod { enabled = r.enabled, separateAxes = r.separateAxes, x = Conv(r.x, true), y = Conv(r.y, true), z = Conv(r.z, true), range = Conv(r.range) };
            var n = ps.noise;
            s.noise = new NoiseMod
            {
                enabled = n.enabled, separateAxes = n.separateAxes, strength = Conv(n.strengthX), strengthY = Conv(n.strengthY), strengthZ = Conv(n.strengthZ), frequency = n.frequency, scrollSpeed = Conv(n.scrollSpeed), damping = n.damping,
                octaveCount = n.octaveCount, octaveMultiplier = n.octaveMultiplier, octaveScale = n.octaveScale, quality = n.quality.ToString(), remapEnabled = n.remapEnabled, remap = Conv(n.remapX), remapY = Conv(n.remapY), remapZ = Conv(n.remapZ),
                positionAmount = Conv(n.positionAmount), rotationAmount = Conv(n.rotationAmount), sizeAmount = Conv(n.sizeAmount),
            };
            var w = ps.trails;
            s.trails = new TrailMod
            {
                enabled = w.enabled, mode = w.mode == ParticleSystemTrailMode.PerParticle ? "Particles" : w.mode.ToString(), ratio = w.ratio, lifetime = Conv(w.lifetime), minVertexDistance = w.minVertexDistance, worldSpace = w.worldSpace, dieWithParticles = w.dieWithParticles, ribbonCount = w.ribbonCount,
                attachRibbonsToTransform = w.attachRibbonsToTransform, textureMode = w.textureMode.ToString(), textureScale = w.textureScale, sizeAffectsWidth = w.sizeAffectsWidth, sizeAffectsLifetime = w.sizeAffectsLifetime, inheritParticleColor = w.inheritParticleColor,
                colorOverLifetime = Conv(w.colorOverLifetime), widthOverTrail = Conv(w.widthOverTrail), colorOverTrail = Conv(w.colorOverTrail),
            };
            if (w.enabled && w.mode == ParticleSystemTrailMode.Ribbon && w.splitSubEmitterRibbons) Note("Split Sub Emitter Ribbons 網頁不支援。");

            var ex = ps.externalForces;
            var fields = new List<ParticleSystemForceField>();
            if (ex.enabled)
            {
                if (ex.influenceFilter != ParticleSystemGameObjectFilter.LayerMask) for (int i = 0; i < ex.influenceCount; i++) { var a = ex.GetInfluence(i); if (a) fields.Add(a); }
                if (ex.influenceFilter != ParticleSystemGameObjectFilter.List)
                {
                    var near = EditorUtility.IsPersistent(top) ? top.GetComponentsInChildren<ParticleSystemForceField>(true) : UnityEngine.Object.FindObjectsByType<ParticleSystemForceField>(FindObjectsSortMode.None);
                    fields.AddRange(near.Where(a => a.isActiveAndEnabled && (ex.influenceMask.value & 1 << a.gameObject.layer) != 0));
                }
                if (UnityEngine.Object.FindObjectsByType<WindZone>(FindObjectsSortMode.None).Length > 0 && !EditorUtility.IsPersistent(top)) Note("場景的 Wind Zone 不會匯出。");
            }
            s.externalForces = new ForcesMod { enabled = ex.enabled, multiplier = ex.multiplierCurve.constantMax, fields = Few(fields.Distinct().ToList(), 8, "Force Field").Select(f2 => Conv(f2)).ToArray() };
            if (ex.enabled && ex.multiplierCurve.mode != ParticleSystemCurveMode.Constant) Note("External Forces 的 Multiplier 是曲線，網頁只有一個數值。");

            var hit = ps.collision; var planes = new List<Transform>();
            for (int i = 0; i < hit.planeCount; i++) if (hit.GetPlane(i)) planes.Add(hit.GetPlane(i));
            bool world = hit.type == ParticleSystemCollisionType.World;
            if (hit.enabled && world) Note("Collision 的 World 模式網頁不支援，粒子不會碰撞。");
            s.collision = new CollisionMod
            {
                enabled = hit.enabled && !world, planes = Few(planes, 6, "碰撞平面").Select(p => new PlaneData { position = p.position, rotation = p.eulerAngles }).ToArray(), dampen = Conv(hit.dampen), bounce = Conv(hit.bounce), lifetimeLoss = Conv(hit.lifetimeLoss),
                minKillSpeed = hit.minKillSpeed, maxKillSpeed = hit.maxKillSpeed, radiusScale = hit.radiusScale,
            };
            var over = ps.trigger; var colliders = new List<ColliderData>();
            if (over.enabled) for (int i = 0; i < over.colliderCount; i++) { var c = Conv(over.GetCollider(i)); if (c != null) colliders.Add(c); }
            s.trigger = new TriggerMod { enabled = over.enabled, inside = Overlap(over.inside), outside = Overlap(over.outside), enter = Overlap(over.enter), exit = Overlap(over.exit), radiusScale = over.radiusScale, colliders = Few(colliders, 6, "Trigger 的 Collider").ToArray() };
        }
        List<T> Few<T>(List<T> all, int most, string what) { if (all.Count > most) Note(what + "有 " + all.Count + " 個，網頁最多 " + most + " 個。"); return all.Take(most).ToList(); }
        /// <summary>A callback only tells scripts.</summary>
        static string Overlap(ParticleSystemOverlapAction a) { return a == ParticleSystemOverlapAction.Kill ? "Kill" : "Ignore"; }

        FieldData Conv(ParticleSystemForceField f)
        {
            if ((f.transform.lossyScale - Vector3.one).sqrMagnitude > 1e-6f) Note("Force Field「" + f.name + "」有縮放，網頁沒有這個設定。");
            if (f.rotationRandomness != Vector2.zero) Note("Force Field「" + f.name + "」的 Rotation Randomness 網頁不支援。");
            if (f.vectorField) Note("Force Field「" + f.name + "」的 Vector Field 網頁不支援。");
            return new FieldData
            {
                position = f.transform.position, rotation = f.transform.eulerAngles, shape = f.shape.ToString(), startRange = f.startRange, endRange = f.endRange, length = f.length, gravityFocus = f.gravityFocus, directionX = Conv(f.directionX), directionY = Conv(f.directionY), directionZ = Conv(f.directionZ),
                gravity = Conv(f.gravity), rotationSpeed = Conv(f.rotationSpeed), rotationAttraction = Conv(f.rotationAttraction), drag = Conv(f.drag), multiplyDragByParticleSize = f.multiplyDragByParticleSize, multiplyDragByParticleVelocity = f.multiplyDragByParticleVelocity,
            };
        }
        ColliderData Conv(Component c)
        {
            if (!c) return null;
            var t = c.transform; var by = t.lossyScale;
            ColliderData Made(string shape, Vector3 center, Vector3 size) { return new ColliderData { shape = shape, position = t.TransformPoint(center), rotation = t.eulerAngles, scale = size }; }
            if (c is SphereCollider s) return Made("Sphere", s.center, Vector3.one * (s.radius * 2 * Mathf.Max(Mathf.Abs(by.x), Mathf.Abs(by.y), Mathf.Abs(by.z))));
            if (c is BoxCollider b) return Made("Box", b.center, Vector3.Scale(b.size, by));
            if (c is CapsuleCollider k && k.direction == 1) return Made("Capsule", k.center, new Vector3(by.x * k.radius * 2, by.y * k.height / 2, by.z * k.radius * 2));
            Note("Trigger 的「" + c.name + "」是 " + c.GetType().Name + "，網頁只支援 Sphere、Box 和沿 Y 軸的 Capsule。");
            return null;
        }

        Shape Conv(ParticleSystem.ShapeModule h)
        {
            string type = h.shapeType.ToString(), cone = "Base", box = "Volume";
            if (type == "ConeVolume") { type = "Cone"; cone = "Volume"; }
            else if (type == "BoxShell" || type == "BoxEdge") { box = type.Substring(3); type = "Box"; }
            var s = new Shape
            {
                enabled = h.enabled, shapeType = type, coneEmitFrom = cone, boxEmitFrom = box, position = h.position, rotation = h.rotation, scale = h.scale, arcMode = h.arcMode.ToString(), arcSpread = h.arcSpread, arcSpeed = Conv(h.arcSpeed), radiusMode = h.radiusMode.ToString(), radiusSpread = h.radiusSpread, radiusSpeed = Conv(h.radiusSpeed),
                donutRadius = h.donutRadius, alignToDirection = h.alignToDirection, angle = h.angle, radius = h.radius, radiusThickness = h.radiusThickness, arc = h.arc, length = h.length, randomDirectionAmount = h.randomDirectionAmount, sphericalDirectionAmount = h.sphericalDirectionAmount, randomPositionAmount = h.randomPositionAmount,
                normalOffset = h.normalOffset, meshShapeType = h.meshShapeType.ToString(), meshSpawnMode = h.meshSpawnMode.ToString(), useMeshColors = h.useMeshColors, useMeshMaterialIndex = h.useMeshMaterialIndex, meshMaterialIndex = h.meshMaterialIndex, mesh = "builtin:Cube",
                textureClipChannel = h.textureClipChannel.ToString(), textureClipThreshold = h.textureClipThreshold, textureColorAffectsParticles = h.textureColorAffectsParticles, textureAlphaAffectsParticles = h.textureAlphaAffectsParticles, textureBilinearFiltering = h.textureBilinearFiltering, spritePivot = new Vector2(0.5f, 0.5f),
            };
            if (!h.enabled) return s;
            if (h.texture) s.texture = Picture(h.texture, "");
            string From(Component c)
            {
                if (c && names.TryGetValue(c.transform, out var name) && !c.GetComponent<ParticleSystem>()) return name;
                Note(c ? "Shape 用的「" + c.name + "」不在匯出的物件裡，粒子會從系統的中心發射。" : "Shape 沒有指定 " + type + "。");
                return "";
            }
            if (type == "Mesh") { if (h.mesh) s.mesh = Model(h.mesh); else Note("Shape 沒有指定 Mesh，網頁會用 Cube。"); }
            else if (type == "MeshRenderer") s.source = From(h.meshRenderer);
            else if (type == "SpriteRenderer") s.source = From(h.spriteRenderer);
            else if (type == "SkinnedMeshRenderer") { s.source = From(h.skinnedMeshRenderer); s.sourceMesh = h.skinnedMeshRenderer ? h.skinnedMeshRenderer.name : ""; }
            else if (type == "Sprite" && h.sprite) { s.sprite = Whole(h.sprite); s.spritePixelsPerUnit = h.sprite.pixelsPerUnit; s.spritePivot = Pivot(h.sprite); s.spriteMeshType = Outline(h.sprite); }
            return s;
        }

        CustomStream Custom(ParticleSystem ps, ParticleSystemCustomData which)
        {
            var d = ps.customData; var mode = d.GetMode(which); var none = new ParticleSystem.MinMaxCurve(0);
            int n = mode == ParticleSystemCustomDataMode.Vector ? d.GetVectorComponentCount(which) : 4;
            Curve At(int i) { return Conv(mode == ParticleSystemCustomDataMode.Vector && i < n ? d.GetVector(which, i) : none); }
            return new CustomStream { customMode = mode.ToString(), components = n, x = At(0), y = At(1), z = At(2), w = At(3), color = Conv(mode == ParticleSystemCustomDataMode.Color ? d.GetColor(which) : new ParticleSystem.MinMaxGradient(Color.white)) };
        }

        void Subs(Sys s, ParticleSystem ps)
        {
            var sub = ps.subEmitters; var items = new List<SubItem>();
            for (int i = 0; sub.enabled && i < sub.subEmittersCount; i++)
            {
                var to = sub.GetSubEmitterSystem(i); var type = sub.GetSubEmitterType(i); var p = sub.GetSubEmitterProperties(i);
                if (!to) continue;
                if (!names.TryGetValue(to.transform, out var name) || !to.transform.IsChildOf(ps.transform) || to == ps) { Note("Sub Emitter「" + to.name + "」不是這個系統的子物件，沒有匯出。"); continue; }
                if (type == ParticleSystemSubEmitterType.Trigger || type == ParticleSystemSubEmitterType.Manual) { Note("Sub Emitter「" + to.name + "」的 " + type + " 網頁不支援，沒有匯出。"); continue; }
                bool Has(ParticleSystemSubEmitterProperties one) { return (p & one) != 0; }
                items.Add(new SubItem
                {
                    target = name, type = type.ToString(), probability = sub.GetSubEmitterEmitProbability(i), inheritColor = Has(ParticleSystemSubEmitterProperties.InheritColor), inheritSize = Has(ParticleSystemSubEmitterProperties.InheritSize),
                    inheritRotation = Has(ParticleSystemSubEmitterProperties.InheritRotation), inheritLifetime = Has(ParticleSystemSubEmitterProperties.InheritLifetime), inheritDuration = Has(ParticleSystemSubEmitterProperties.InheritDuration),
                });
            }
            s.subEmitters = new SubMod { enabled = sub.enabled, items = items.ToArray() };
        }

        Sheet Conv(ParticleSystem.TextureSheetAnimationModule t)
        {
            var s = new Sheet
            {
                enabled = t.enabled, numTilesX = t.numTilesX, numTilesY = t.numTilesY, animation = t.animation.ToString(), rowMode = t.rowMode.ToString(), rowIndex = t.rowIndex, timeMode = t.timeMode.ToString(), fps = t.fps, speedRange = Conv(t.speedRange), frameOverTime = Conv(t.frameOverTime), startFrame = Conv(t.startFrame), cycleCount = t.cycleCount,
                sheetMode = t.mode.ToString(), sprites = new SheetSprite[0],
            };
            if (t.enabled && t.rowMode == ParticleSystemAnimationRowMode.MeshIndex) Note("Row Mode 的 Mesh Index 網頁不支援，改用 Random。");
            if (s.rowMode == "MeshIndex") s.rowMode = "Random";
            if (!t.enabled || t.mode != ParticleSystemAnimationMode.Sprites) return s;
            var all = Enumerable.Range(0, t.spriteCount).Select(t.GetSprite).Where(x => x).ToList();
            if (all.Count == 0) return s;
            var sheet = all[0].texture;
            // The web version keeps them on one picture and at one scale.
            if (all.Any(x => x.texture != sheet)) { Note("Texture Sheet Animation 的 Sprite 在不同貼圖上，網頁只能用同一張；沒有匯出其他貼圖的 Sprite。"); all.RemoveAll(x => x.texture != sheet); }
            if (all.Any(x => x.pixelsPerUnit != all[0].pixelsPerUnit)) Note("Texture Sheet Animation 的 Sprite 有不同的 Pixels Per Unit，網頁用第一個的數值。");
            s.spriteSheet = Picture(sheet, ""); s.pixelsPerUnit = all[0].pixelsPerUnit;
            s.sprites = all.Select(x => { var part = Drawn(x); return new SheetSprite { name = x.name, x = part.x, y = part.y, width = part.width, height = part.height, pivot = Pivot(x) }; }).ToArray();
            return s;
        }

        // ---- how it is drawn

        static readonly ParticleSystemVertexStream[] Usual = { ParticleSystemVertexStream.Position, ParticleSystemVertexStream.Normal, ParticleSystemVertexStream.Color, ParticleSystemVertexStream.UV };
        Rend Conv(ParticleSystemRenderer r, ParticleSystem ps)
        {
            var own = new List<ParticleSystemVertexStream>(); r.GetActiveVertexStreams(own);
            var trail = new List<ParticleSystemVertexStream>(Usual);
#if UNITY_6000_0_OR_NEWER
            r.GetActiveTrailVertexStreams(trail);
#endif
            var o = new Rend
            {
                enabled = r.enabled, enableGPUInstancing = r.enableGPUInstancing, applyActiveColorSpace = Builder.ColorSpaceOf(r), renderMode = r.renderMode.ToString(), sortMode = r.sortMode.ToString(), normalDirection = r.normalDirection, cameraVelocityScale = r.cameraVelocityScale, velocityScale = r.velocityScale, lengthScale = r.lengthScale,
                minParticleSize = r.minParticleSize, maxParticleSize = r.maxParticleSize, sortingOrder = r.sortingOrder, sortingLayer = r.sortingLayerName, sortingFudge = r.sortingFudge, maskInteraction = r.maskInteraction.ToString(), alignment = r.alignment.ToString(), allowRoll = r.allowRoll, pivot = r.pivot, flip = r.flip,
                customStreams = Builder.NamesStreams(r), vertexStreams = own.Select(v => v.ToString()).ToArray(), customTrailStreams = Builder.NamesStreams(r, true), trailVertexStreams = trail.Select(v => v.ToString()).ToArray(),
            };
            if (r.renderMode == ParticleSystemRenderMode.Mesh)
            {
                var list = new Mesh[Mathf.Max(1, r.meshCount)]; r.GetMeshes(list); list = list.Where(x => x).ToArray();
                var weights = new float[4]; r.GetMeshWeightings(weights);
                o.moreMeshes = list.Skip(1).Select(Model).ToArray(); o.meshDistribution = r.meshDistribution.ToString(); o.meshWeightings = weights;
                if (list.Length > 0) o.mesh = Model(list[0]); else { Note("Renderer 沒有指定 Mesh，Unity 不會畫出粒子；網頁的 Render Mode 改為 None。"); o.renderMode = "None"; }
            }
            if (r.renderMode == ParticleSystemRenderMode.Stretch && r.freeformStretching) Note("Freeform Stretching 網頁不支援。");
            var block = new MaterialPropertyBlock(); r.GetPropertyBlock(block);
            // Unity puts something of its own in there; what counts is a property of the material.
            var painted = r.sharedMaterial ? r.sharedMaterial.shader : null;
            if (painted && !block.isEmpty && Enumerable.Range(0, painted.GetPropertyCount()).Any(i => block.HasProperty(painted.GetPropertyName(i)))) Note("Renderer 有腳本設定的 Material Property Block，不會匯出。");
            var all = r.sharedMaterials;
            if (all.Length > 0 && all[0]) o.material = Conv(all[0], r);
            else { if (r.enabled && o.renderMode != "None") Note("沒有指定材質。"); o.material = Blank(); }
            o.trailMaterial = ps.trails.enabled && r.trailMaterial ? Conv(r.trailMaterial, r) : Blank();
            // URP's own shaders get what they need on the web without being told.
            if (!Builder.Own(o.material)) o.customStreams = false;
            if (ps.trails.enabled && !r.trailMaterial) Note("Trails 沒有指定 Trail Material。");
            return o;
        }

        const string Urp = "Universal Render Pipeline/Particles/";
        static Mat Blank() { return new Mat { shader = Urp + "Unlit", surfaceType = "Transparent", blendingMode = "Alpha", renderFace = "Front", colorMode = "Multiply", threshold = 0.5f, baseColor = Color.white, emissionColor = Color.white, intensity = 1, properties = new Prop[0], keywords = new string[0] }; }

        Mat Conv(Material m, Renderer on)
        {
            var o = Blank();
            o.shader = m.shader.name;
            string was = about; about += "，材質「" + m.name + "」";
            try
            {
                if (o.shader == "PixelFX/Sprite") { o.baseMap = Picture(m.mainTexture, ""); o.baseColor = m.GetColor("_Color"); o.intensity = m.GetFloat("_Intensity"); o.hueShift = m.GetFloat("_HueShift"); }
                else if (Builder.Own(o)) Own(o, m);
                else Plain(o, m);
            }
            finally { about = was; }
            return o;
        }

        static readonly string[] Blends = { "Alpha", "Premultiply", "Additive", "Multiply" }, Colours = { "Multiply", "Additive", "Subtractive", "Overlay", "Color", "Difference" };
        void Plain(Mat o, Material m)
        {
            float At(string name, float other = 0) { return m.HasProperty(name) ? m.GetFloat(name) : other; }
            bool On(string name) { return At(name) != 0; }
            bool lit = Builder.Lit(o), simple = o.shader.EndsWith("Simple Lit");
            o.surfaceType = On("_Surface") ? "Transparent" : "Opaque"; o.blendingMode = Blends[Mathf.Clamp((int)At("_Blend"), 0, 3)]; o.renderFace = At("_Cull", 2) == 2 ? "Front" : At("_Cull") == 1 ? "Back" : "Both";
            o.alphaClipping = On("_AlphaClip"); o.threshold = At("_Cutoff", 0.5f); o.queueOffset = (int)At("_QueueOffset"); o.colorMode = Colours[Mathf.Clamp((int)At("_ColorMode"), 0, 5)]; o.flipbookBlending = On("_FlipbookBlending");
            o.baseMap = Picture(m.GetTexture("_BaseMap"), ""); o.baseColor = m.GetColor("_BaseColor");
            o.emission = m.IsKeywordEnabled("_EMISSION");
            var e = m.GetColor("_EmissionColor"); float most = Mathf.Max(e.r, e.g, e.b), power = most > 1 ? Mathf.Log(most, 2) : 0;
            if (o.emission) { o.emissionIntensity = power; var c = e / Mathf.Pow(2, power); c.a = 1; o.emissionColor = c.gamma; }
            o.emissionMap = o.emission ? Picture(m.GetTexture("_EmissionMap"), "") : "";
            o.distortion = On("_DistortionEnabled"); o.distortionStrength = At("_DistortionStrength", 1); o.distortionBlend = At("_DistortionBlend", 0.5f);
            if (lit || o.distortion) o.normalMap = Picture(m.GetTexture("_BumpMap"), Builder.Normal);
            if (lit)
            {
                o.normalScale = At("_BumpScale", 1); o.smoothness = At("_Smoothness", 0.5f); o.specularMap = Picture(m.GetTexture(simple ? "_SpecGlossMap" : "_MetallicGlossMap"), Builder.Data); o.preserveSpecular = On("_BlendModePreserveSpecular");
                if (simple) { o.specularColor = m.GetColor("_SpecColor"); o.specularHighlights = !On("_SpecularHighlights"); } else o.metallic = At("_Metallic");
            }
            o.softParticles = On("_SoftParticlesEnabled"); o.softNear = At("_SoftParticlesNearFadeDistance"); o.softFar = At("_SoftParticlesFarFadeDistance", 1);
            o.cameraFading = On("_CameraFadingEnabled"); o.cameraNear = At("_CameraNearFadeDistance", 1); o.cameraFar = At("_CameraFarFadeDistance", 2);

            // The options are only what the Inspector shows. What draws is the blend state and the queue, and scripts or old versions may have left others.
            var again = new Material(m);
            try
            {
                Builder.Validate(again, simple, lit);
                foreach (var p in new[] { "_SrcBlend", "_DstBlend", "_ZWrite" }) if (m.HasProperty(p) && m.GetFloat(p) != again.GetFloat(p)) { Note("實際的 " + p + " 是 " + m.GetFloat(p) + "，和選項算出來的 " + again.GetFloat(p) + " 不同；網頁依選項顯示。在 Unity 的 Inspector 改動任一選項就會更新。"); break; }
                if (m.renderQueue != again.renderQueue) Note("Render Queue 是 " + m.renderQueue + "，和選項算出來的 " + again.renderQueue + " 不同；網頁依選項排序。");
            }
            finally { UnityEngine.Object.DestroyImmediate(again); }
        }

        void Own(Mat o, Material m)
        {
            var shader = m.shader; var list = new List<Prop>();
            Source(shader);
            for (int i = 0; i < shader.GetPropertyCount(); i++)
            {
                string name = shader.GetPropertyName(i); var type = shader.GetPropertyType(i); var p = new Prop { name = name, texture = "" };
                if (type == ShaderPropertyType.Color || type == ShaderPropertyType.Vector) { var v = type == ShaderPropertyType.Color ? (Vector4)m.GetColor(name) : m.GetVector(name); p.value = new[] { v.x, v.y, v.z, v.w }; }
                else if (type == ShaderPropertyType.Texture)
                {
                    var t = m.GetTexture(name); if (!t && onNodes.TryGetValue(shader.name, out var chosen)) chosen.TryGetValue(name, out t);
                    var at = m.GetTextureScale(name); var by = m.GetTextureOffset(name);
                    p.value = new[] { at.x, at.y, by.x, by.y };
                    if (t)
                    {
                        bool normal = shader.GetPropertyTextureDefaultName(i) == "bump" || (shader.GetPropertyFlags(i) & ShaderPropertyFlags.Normal) != 0;
                        if (!normal && AssetImporter.GetAtPath(AssetDatabase.GetAssetPath(t)) is TextureImporter how && how.textureType == TextureImporterType.NormalMap) normal = true;
                        p.linear = normal || !GraphicsFormatUtility.IsSRGBFormat(t.graphicsFormat);
                        p.texture = Picture(t, normal ? Builder.Normal : p.linear ? Builder.Data : "");
                    }
                }
                else if (type == ShaderPropertyType.Int) p.value = new float[] { m.GetInteger(name) };
                else
                {
                    p.value = new[] { m.GetFloat(name) };
                    // What draws is the keyword, not the box that switches it.
                    foreach (var a in shader.GetPropertyAttributes(i))
                    {
                        var x = Regex.Match(a, @"^(Toggle|MaterialToggle|ToggleOff)(?:\((\w+)\))?$");
                        if (!x.Success || x.Groups[1].Value == "MaterialToggle" && !x.Groups[2].Success) continue;
                        bool off = x.Groups[1].Value == "ToggleOff"; string key = x.Groups[2].Success ? x.Groups[2].Value : name.ToUpperInvariant() + (off ? "_OFF" : "_ON");
                        if (!shader.keywordSpace.FindKeyword(key).isValid || m.IsKeywordEnabled(key) == (p.value[0] != 0 != off)) continue;
                        Note("「" + name + "」的數值是 " + p.value[0] + "，但 keyword " + key + (m.IsKeywordEnabled(key) ? " 開著" : " 關著") + "；依 keyword 匯出。");
                        p.value[0] = m.IsKeywordEnabled(key) != off ? 1 : 0;
                    }
                }
                list.Add(p);
            }
            o.properties = list.ToArray(); o.keywords = m.shaderKeywords.Where(k => Regex.IsMatch(k, @"^\w+$")).ToArray(); o.queueOffset = m.renderQueue - shader.renderQueue;
        }

        /// <summary>The text of a shader and of what it includes, other than from Unity's own packages.</summary>
        void Source(Shader shader)
        {
            if (shaders.ContainsKey(shader.name)) return;
            string path = AssetDatabase.GetAssetPath(shader);
            if (!path.EndsWith(".shader", StringComparison.OrdinalIgnoreCase) || !File.Exists(Path.GetFullPath(path)))
            {
                bool graph = path.EndsWith("graph", StringComparison.OrdinalIgnoreCase); string why = null;
                if (graph && GraphSource.Text(path, out why, out var pictures) is string made)
                {
                    var one = shaders[shader.name] = new ShaderFile { name = shader.name }; onNodes[shader.name] = pictures;
                    // Unity puts them into a menu of their own when it reads the graph.
                    one.source = Includes(new Regex(@"^(\s*Shader\s*)""[^""]*""").Replace(made, x => x.Groups[1].Value + "\"" + shader.name + "\"", 1), new[] { Folder(path) }, one);
                    return;
                }
                Note("shader「" + shader.name + "」" + (graph ? "是 Shader Graph，拿不到 Unity 為它產生的程式碼（" + why + "）" : "是 Unity 內建或已編譯的，沒有原始碼可以匯出") + "，網頁會以洋紅色顯示。");
                shaders[shader.name] = new ShaderFile { name = shader.name, source = "", kind = graph ? "graph" : "none", lost = new Lost[0] };
                return;
            }
            var text = File.ReadAllText(Path.GetFullPath(path));
            var file = shaders[shader.name] = new ShaderFile { name = shader.name };
            file.source = Includes(text, new[] { Folder(path) }, file);
        }
        internal static string Folder(string path) { return Path.GetDirectoryName(path).Replace('\\', '/'); }
        /// <summary>Where a path of the project is on the disk; null if there is no such file.</summary>
        internal static string Disk(string path) { try { var full = Path.GetFullPath(path); return File.Exists(full) ? full : null; } catch (Exception) { return null; } }
        static readonly Regex IncludeName = new Regex(@"\.(hlsl|cginc|glslinc|cg|hlslinc|inc)$", RegexOptions.IgnoreCase);
        /// <summary>
        /// Takes along what a file includes, and that in turn. Gives back the text of the file: the web version keeps all of them in one place, so files of the same name
        /// get names of their own there. `folders`: those of the files that led here, the innermost last. Measured: Unity looks into each of them, then from the top of the project.
        /// </summary>
        string Includes(string text, string[] folders, ShaderFile into)
        {
            var lost = new List<Lost>();
            var done = Regex.Replace(text, Importer.IncludePath, m =>
            {
                string to = m.Groups[2].Value.Trim().Replace('\\', '/'), last = to.Split('/').Last(), full = null, at = null;
                foreach (var p in folders.Reverse().Select(d => d + "/" + to).Append(to.TrimStart('/'))) if ((full = Disk(p)) != null) { at = p; break; }
                string Leave(string why) { lost.Add(new Lost { path = m.Groups[2].Value, why = why }); return m.Value; }
                if (full == null) return Leave(new[] { "/Resources/CGIncludes/", "/CGIncludes/" }.Any(d => File.Exists(EditorApplication.applicationContentsPath + d + to)) ? "unity" : "missing");
                full = full.Replace('\\', '/');
                // The web version knows the usual ones.
                if (full.Contains("/com.unity.")) return Leave("unity");
                if (!files.TryGetValue(full.ToLowerInvariant(), out var name))
                {
                    string source;
                    try { source = File.ReadAllText(full); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { return Leave("unreadable"); }
                    string ending = IncludeName.IsMatch(last) ? Path.GetExtension(last) : ".hlsl", stem = IncludeName.IsMatch(last) ? Path.GetFileNameWithoutExtension(last) : last;
                    name = stem + ending;
                    for (int i = 2; shaders.Keys.Contains(name, StringComparer.OrdinalIgnoreCase); i++) name = stem + "~" + i + ending;
                    files[full.ToLowerInvariant()] = name;
                    var file = shaders[name] = new ShaderFile { name = name };
                    file.source = Includes(source, folders.Append(Folder(at)).ToArray(), file);
                }
                return name == last && !m.Groups[2].Value.Contains('\\') ? m.Value : m.Groups[1].Value + "\"" + name + "\"";
            });
            into.lost = lost.ToArray();
            return done;
        }

        // ---- objects without a particle system

        Source Shown(Transform t)
        {
            var o = new Source { pivot = new Vector2(0.5f, 0.5f), states = new State[0], shapeWeights = new ShapeWeight[0], mesh = "builtin:Sphere" };
            if (t.GetComponent<SkinnedMeshRenderer>()) { o.kind = "SkinnedMeshRenderer"; o.visible = false; Note("角色模型不會匯出。請在網頁選這個物件，於 Model 欄位上傳 FBX 或 GLB。"); }
            else if (t.GetComponent<MeshRenderer>() is MeshRenderer r && r && t.GetComponent<MeshFilter>() is MeshFilter f && f && f.sharedMesh)
            {
                o.kind = "MeshRenderer"; o.visible = r.enabled; o.mesh = Model(f.sharedMesh);
                var m = r.sharedMaterial;
                if (m) { foreach (var n in new[] { "_BaseColor", "_Color" }) if (m.HasProperty(n)) { o.color = m.GetColor(n); break; } foreach (var n in new[] { "_BaseMap", "_MainTex" }) if (m.HasProperty(n)) { o.baseMap = Picture(m.GetTexture(n), ""); break; } }
                if (r.enabled && (!m || m.shader.name != "Universal Render Pipeline/Simple Lit")) Note("模型的材質在網頁只有顏色和貼圖，以 Simple Lit 顯示。");
            }
            else if (t.GetComponent<SpriteRenderer>() is SpriteRenderer p && p)
            {
                o.kind = "SpriteRenderer"; o.visible = p.enabled; o.color = p.color; o.flipX = p.flipX; o.flipY = p.flipY; o.sortingLayer = p.sortingLayerName; o.sortingOrder = p.sortingOrder; o.maskInteraction = p.maskInteraction.ToString();
                Take(o, p.sprite);
                if (p.drawMode != SpriteDrawMode.Simple) Note("Sprite 的 Draw Mode 網頁只有 Simple。");
            }
            else if (t.GetComponent<SpriteMask>() is SpriteMask k && k)
            {
                o.kind = "SpriteMask"; o.visible = k.enabled; o.alphaCutoff = k.alphaCutoff; o.customRange = k.isCustomRangeActive; o.frontLayer = SortingLayer.IDToName(k.frontSortingLayerID); o.backLayer = SortingLayer.IDToName(k.backSortingLayerID); o.frontOrder = k.frontSortingOrder; o.backOrder = k.backSortingOrder;
                Take(o, k.sprite);
            }
            return o;
        }
        void Take(Source o, Sprite s) { if (!s) return; o.sprite = Whole(s); o.pixelsPerUnit = s.pixelsPerUnit; o.pivot = Pivot(s); o.meshType = Outline(s); }

        // ---- sprites, textures and meshes

        static Vector2 Pivot(Sprite s) { return new Vector2(s.pivot.x / s.rect.width, s.pivot.y / s.rect.height); }
        /// <summary>A tight outline may have the corners of the picture as well, but in another order, by which particles are born.</summary>
        static string Outline(Sprite s)
        {
            if (s.vertices.Length != 4) return "Tight";
            var plain = Sprite.Create(Texture2D.whiteTexture, new Rect(0, 0, 1, 1), new Vector2(s.pivot.x / s.rect.width, s.pivot.y / s.rect.height), 1, 0, SpriteMeshType.FullRect);
            try
            {
                var size = s.rect.size / s.pixelsPerUnit; var at = s.vertices; var full = plain.vertices;
                return Enumerable.Range(0, 4).All(i => (Vector2.Scale(full[i], size) - at[i]).magnitude < 0.01f * size.magnitude) && s.triangles.SequenceEqual(plain.triangles) ? "FullRect" : "Tight";
            }
            finally { UnityEngine.Object.DestroyImmediate(plain); }
        }
        Rect Part(Sprite s)
        {
            if (!s.packed) return s.rect;
            if (s.packingMode == SpritePackingMode.Rectangle) return s.textureRect;
            Note("Sprite「" + s.name + "」在 Sprite Atlas 裡以 Tight 排列，旁邊的圖可能會一起出現。");
            return s.textureRect;
        }
        /// <summary>What particles show of a sprite. Measured: with a tight outline only the rectangle around it, as wide as the particle, and the pivot is the same share of that.</summary>
        Rect Drawn(Sprite s) { return s.packed ? Part(s) : s.textureRect; }
        /// <summary>The picture of one sprite, cut out if it shares its texture.</summary>
        string Whole(Sprite s)
        {
            var part = Part(s);
            return Picture(s.texture, "", part.width == s.texture.width && part.height == s.texture.height ? (RectInt?)null : new RectInt((int)part.x, (int)part.y, Mathf.CeilToInt(part.width), Mathf.CeilToInt(part.height)));
        }

        /// <summary>One of the sizes in which a texture is there, as shaders get it.</summary>
        static Texture2D Level(Texture t, string kind, int level, RectInt from)
        {
            // Drawn at the size of the level, it is that level that gets read.
            int w = Mathf.Max(1, t.width >> level), h = Mathf.Max(1, t.height >> level);
            var rt = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.ARGB32, kind == "" ? RenderTextureReadWrite.sRGB : RenderTextureReadWrite.Linear);
            var active = RenderTexture.active; bool write = GL.sRGBWrite;
            var filter = t.filterMode;
            var copy = new Texture2D(from.width, from.height, TextureFormat.RGBA32, false, kind != "");
            try
            {
                GL.sRGBWrite = kind == "" && QualitySettings.activeColorSpace == ColorSpace.Linear;
                if (level > 0) t.filterMode = FilterMode.Point;
                Graphics.Blit(t, rt);
                RenderTexture.active = rt;
                copy.ReadPixels(new Rect(from.x, from.y, from.width, from.height), 0, 0);
                if (kind == Builder.Normal)
                {
                    // Unity keeps x in red or in alpha, depending on the format, and leaves out z.
                    var all = copy.GetPixels32();
                    for (int i = 0; i < all.Length; i++)
                    {
                        byte r = (byte)Mathf.RoundToInt(all[i].r * all[i].a / 255f), g = all[i].g; float x = r / 127.5f - 1, y = g / 127.5f - 1;
                        all[i] = new Color32(r, g, (byte)Mathf.RoundToInt((Mathf.Sqrt(Mathf.Clamp01(1 - x * x - y * y)) + 1) * 127.5f), 255);
                    }
                    copy.SetPixels32(all);
                }
                return copy;
            }
            finally { if (level > 0) t.filterMode = filter; GL.sRGBWrite = write; RenderTexture.active = active; RenderTexture.ReleaseTemporary(rt); }
        }

        /// <summary>Whether the smaller sizes are not what comes of halving the largest: packing changes each of them by itself, an importer has other ways to make them, and a script may have painted them.</summary>
        static bool OwnMips(Texture2D t)
        {
            if (GraphicsFormatUtility.IsCompressedFormat(t.graphicsFormat)) return true;
            return !(AssetImporter.GetAtPath(AssetDatabase.GetAssetPath(t)) is TextureImporter how) || (how.mipmapFilter != TextureImporterMipFilter.BoxFilter || how.fadeout || how.mipMapsPreserveCoverage);
        }

        /// <summary>All smaller sizes side by side, along the upper edge.</summary>
        static Texture2D Smaller(Texture2D t, string kind)
        {
            int wide = 0; for (int k = 1; k < t.mipmapCount; k++) wide += Mathf.Max(1, t.width >> k);
            int high = Mathf.Max(1, t.height >> 1), x = 0;
            var all = new Texture2D(wide, high, TextureFormat.RGBA32, false, kind != "");
            all.SetPixels32(new Color32[wide * high]);
            for (int k = 1; k < t.mipmapCount; k++)
            {
                int w = Mathf.Max(1, t.width >> k), h = Mathf.Max(1, t.height >> k);
                var one = Level(t, kind, k, new RectInt(0, 0, w, h));
                all.SetPixels32(x, high - h, w, h, one.GetPixels32()); x += w;
                UnityEngine.Object.DestroyImmediate(one);
            }
            return all;
        }

        /// <summary>A PNG with another one in a chunk of its own behind the header, which programs that do not know it skip.</summary>
        static byte[] With(byte[] png, byte[] inside, string name = "miPs")
        {
            const int Header = 33;
            var chunk = new byte[inside.Length + 12];
            void Put(int at, uint v) { for (int i = 0; i < 4; i++) chunk[at + i] = (byte)(v >> (24 - 8 * i)); }
            Put(0, (uint)inside.Length);
            Encoding.ASCII.GetBytes(name).CopyTo(chunk, 4);
            inside.CopyTo(chunk, 8);
            uint crc = 0xffffffff;
            for (int i = 4; i < inside.Length + 8; i++) { crc ^= chunk[i]; for (int k = 0; k < 8; k++) crc = (crc & 1) != 0 ? crc >> 1 ^ 0xedb88320 : crc >> 1; }
            Put(inside.Length + 8, ~crc);
            return png.Take(Header).Concat(chunk).Concat(png.Skip(Header)).ToArray();
        }

        static readonly Dictionary<TextureFormat, byte> Packings = new Dictionary<TextureFormat, byte> { { TextureFormat.DXT1, 1 }, { TextureFormat.DXT1Crunched, 1 }, { TextureFormat.DXT5, 3 }, { TextureFormat.DXT5Crunched, 3 }, { TextureFormat.BC4, 4 }, { TextureFormat.BC5, 5 }, { TextureFormat.BC6H, 6 }, { TextureFormat.BC7, 7 } };
        const string Unpack = @"Shader ""Hidden/ParticleWeb/Blocks"" { SubShader { Pass { Cull Off ZWrite Off ZTest Always
HLSLPROGRAM
#pragma target 4.5
#pragma vertex vert
#pragma fragment frag
Texture2D<uint4> _Blocks; float _Words;
float4 vert(uint i : SV_VertexID) : SV_Position { return float4(i == 1 ? 3 : -1, i == 2 ? 3 : -1, 0.5, 1); }
float4 frag(float4 p : SV_Position) : SV_Target { uint n = (uint)_Words; uint2 q = (uint2)p.xy; uint v = _Blocks.Load(int3(q.x / n, q.y, 0))[q.x % n]; return float4(v & 255, v >> 8 & 255, v >> 16 & 255, v >> 24) / 255.0; }
ENDHLSL } } }";
        /// <summary>
        /// The blocks of a packed texture as they are, or null. What comes out of them depends on the graphics card: some keep more than 8 bits, and some blend levels in their own way.
        /// First the packing, the number of sides and that of levels, then side by side and level by level, deflated.
        /// </summary>
        byte[] Blocks(Texture t, TextureFormat format, string kind)
        {
            if (!Packings.TryGetValue(format, out byte packing) || (t.width | t.height) % 4 != 0 || SystemInfo.graphicsShaderLevel < 45 || (SystemInfo.copyTextureSupport & CopyTextureSupport.DifferentTypes) == 0) return null;
            if (packing != 6 && GraphicsFormatUtility.IsSRGBFormat(t.graphicsFormat) != (kind == "")) return null;
            int words = packing == 1 || packing == 4 ? 2 : 4, sides = t is Cubemap ? 6 : 1;
            var active = RenderTexture.active; var shader = ShaderUtil.CreateShaderAsset(Unpack, false); var mat = new Material(shader);
            try
            {
                using (var all = new MemoryStream())
                {
                    all.WriteByte(packing); all.WriteByte((byte)sides); all.WriteByte((byte)t.mipmapCount);
                    using (var small = new DeflateStream(all, global::System.IO.Compression.CompressionLevel.Optimal, true))
                        for (int side = 0; side < sides; side++) for (int k = 0; k < t.mipmapCount; k++)
                        {
                            int w = Mathf.Max(1, t.width >> k), h = Mathf.Max(1, t.height >> k), wide = (w + 3) / 4, high = (h + 3) / 4;
                            // A block is as large as one of these pixels.
                            var raw = new RenderTexture(wide, high, 0, words == 4 ? GraphicsFormat.R32G32B32A32_UInt : GraphicsFormat.R32G32_UInt);
                            var bytes = new RenderTexture(wide * words, high, 0, GraphicsFormat.R8G8B8A8_UNorm);
                            var copy = new Texture2D(wide * words, high, TextureFormat.RGBA32, false, true);
                            try
                            {
                                if (!raw.Create() || !bytes.Create()) return null;
                                Graphics.CopyTexture(t, side, k, 0, 0, w, h, raw, 0, 0, 0, 0);
                                mat.SetTexture("_Blocks", raw); mat.SetFloat("_Words", words);
                                RenderTexture.active = bytes;
                                if (!mat.SetPass(0)) return null;
                                Graphics.DrawProceduralNow(MeshTopology.Triangles, 3);
                                copy.ReadPixels(new Rect(0, 0, wide * words, high), 0, 0);
                                var row = copy.GetRawTextureData();
                                small.Write(row, 0, row.Length);
                            }
                            finally { RenderTexture.active = active; foreach (var o in new UnityEngine.Object[] { raw, bytes, copy }) UnityEngine.Object.DestroyImmediate(o); }
                        }
                    return all.ToArray();
                }
            }
            finally { RenderTexture.active = active; UnityEngine.Object.DestroyImmediate(mat); UnityEngine.Object.DestroyImmediate(shader); }
        }

        /// <summary>The Aniso Level that counts. The quality level of the project may switch it off, or force it: then every texture gets at least 9 (measured).</summary>
        static int Aniso(Texture t)
        {
            var how = QualitySettings.anisotropicFiltering;
            if (how == AnisotropicFiltering.Disable || t.filterMode == FilterMode.Point || t.anisoLevel < 1) return 1;
            return Mathf.Clamp(how == AnisotropicFiltering.ForceEnable ? Mathf.Max(9, t.anisoLevel) : t.anisoLevel, 1, 16);
        }
        /// <summary>
        /// What a shader gets to see of a texture, whatever its import settings make of the file. `kind`: Builder.Normal, Builder.Data, or "" for colours.
        /// </summary>
        string Picture(Texture t, string kind, RectInt? part = null)
        {
            if (!t) return "";
            if (t is Cubemap cube) return Sides(cube, kind);
            if (!(t is Texture2D flat)) { Note("貼圖「" + t.name + "」是 " + t.GetType().Name + "，網頁只支援 2D 貼圖與 Cubemap。"); return ""; }
            string key = t.GetInstanceID() + kind + part;
            if (pictures.TryGetValue(key, out var known)) return known;
            var blocks = part == null ? Blocks(flat, flat.format, kind) : null;
            if (blocks == null && GraphicsFormatUtility.IsHDRFormat(t.graphicsFormat)) Note("貼圖「" + t.name + "」是 HDR，超過 1 的亮度會被截掉。");
            var from = part ?? new RectInt(0, 0, t.width, t.height);
            var filter = t.filterMode;
            Texture2D copy = null, smaller = null;
            try
            {
                copy = Level(t, kind, 0, from);
                if (t.wrapModeU == TextureWrapMode.MirrorOnce || t.wrapModeV == TextureWrapMode.MirrorOnce) Note("貼圖「" + t.name + "」的 Wrap Mode 是 Mirror Once，網頁以 Clamp 顯示。");
                var look = new StringBuilder("data:image/png");
                if (t.wrapModeU != TextureWrapMode.Repeat) look.Append(";wrapu=" + t.wrapModeU.ToString().ToLowerInvariant());
                if (t.wrapModeV != TextureWrapMode.Repeat) look.Append(";wrapv=" + t.wrapModeV.ToString().ToLowerInvariant());
                if (filter != FilterMode.Bilinear) look.Append(";filter=" + filter.ToString().ToLowerInvariant());
                if (flat.mipmapCount <= 1) look.Append(";mips=0");
                // The web halves plain numbers as Unity does, but only where that goes without a rest.
                if (blocks == null && part == null && filter != FilterMode.Point && flat.mipmapCount > 1 && (OwnMips(flat) || kind != "" && !(Mathf.IsPowerOfTwo(t.width) && Mathf.IsPowerOfTwo(t.height)))) smaller = Smaller(flat, kind);
                if (Aniso(t) > 1) look.Append(";aniso=" + Aniso(t));
                return pictures[key] = look + ";base64," + Convert.ToBase64String(blocks != null ? With(copy.EncodeToPNG(), blocks, "bcTx") : smaller ? With(copy.EncodeToPNG(), smaller.EncodeToPNG()) : copy.EncodeToPNG());
            }
            finally { UnityEngine.Object.DestroyImmediate(copy); UnityEngine.Object.DestroyImmediate(smaller); }
        }

        /// <summary>The sides of a cube in a row, +X, -X, +Y, -Y, +Z, -Z, as the importer of textures takes them too.</summary>
        string Sides(Cubemap t, string kind)
        {
            string key = t.GetInstanceID() + kind;
            if (pictures.TryGetValue(key, out var known)) return known;
            var blocks = Blocks(t, t.format, kind);
            if (blocks == null && GraphicsFormatUtility.IsHDRFormat(t.graphicsFormat)) Note("Cubemap「" + t.name + "」是 HDR，超過 1 的亮度會被截掉。");
            int n = t.width; bool colours = kind == "";
            var side = new Texture2D(n, n, t.format, t.mipmapCount, !GraphicsFormatUtility.IsSRGBFormat(t.graphicsFormat));
            var row = new Texture2D(n * 6, n, TextureFormat.RGBA32, false, !colours);
            // The smaller levels always come along: whoever made the cube may have blurred them more with each level, which halving does not.
            int wide = 0; for (int k = 1; k < t.mipmapCount; k++) wide += Mathf.Max(1, n >> k) * 6;
            var smaller = wide > 0 && blocks == null ? new Texture2D(wide, Mathf.Max(1, n >> 1), TextureFormat.RGBA32, false, !colours) : null;
            if (smaller) smaller.SetPixels32(new Color32[smaller.width * smaller.height]);
            var active = RenderTexture.active; bool write = GL.sRGBWrite;
            try
            {
                GL.sRGBWrite = colours && QualitySettings.activeColorSpace == ColorSpace.Linear;
                side.filterMode = FilterMode.Point;
                for (int i = 0; i < 6; i++)
                {
                    for (int k = 0; k < t.mipmapCount; k++) Graphics.CopyTexture(t, i, k, side, 0, k);
                    for (int k = 0, x = 0; k < t.mipmapCount; k++)
                    {
                        int size = Mathf.Max(1, n >> k);
                        var rt = RenderTexture.GetTemporary(size, size, 0, RenderTextureFormat.ARGB32, colours ? RenderTextureReadWrite.sRGB : RenderTextureReadWrite.Linear);
                        // A side begins at its top, a flat texture at its bottom. Drawn at its own size, each level is the one that gets read.
                        Graphics.Blit(side, rt, new Vector2(1, -1), new Vector2(0, 1));
                        RenderTexture.active = rt;
                        if (k == 0) row.ReadPixels(new Rect(0, 0, n, n), n * i, 0);
                        else if (smaller) { smaller.ReadPixels(new Rect(0, 0, size, size), x + size * i, smaller.height - size); x += size * 6; }
                        RenderTexture.active = active; RenderTexture.ReleaseTemporary(rt);
                    }
                }
                var look = "data:image/png" + (t.filterMode == FilterMode.Bilinear ? "" : ";filter=" + t.filterMode.ToString().ToLowerInvariant()) + (t.mipmapCount <= 1 ? ";mips=0" : "") + (Aniso(t) > 1 ? ";aniso=" + Aniso(t) : "") + ";cube=1";
                return pictures[key] = look + ";base64," + Convert.ToBase64String(blocks != null ? With(row.EncodeToPNG(), blocks, "bcTx") : smaller ? With(row.EncodeToPNG(), smaller.EncodeToPNG()) : row.EncodeToPNG());
            }
            finally { GL.sRGBWrite = write; RenderTexture.active = active; UnityEngine.Object.DestroyImmediate(side); UnityEngine.Object.DestroyImmediate(row); UnityEngine.Object.DestroyImmediate(smaller); }
        }

        static readonly string[] Builtin = { "Cube", "Sphere", "Capsule", "Cylinder", "Quad", "Plane" };
        string Model(Mesh m)
        {
            if (meshes.TryGetValue(m, out var known)) return known;
            foreach (var name in Builtin) if (Builder.GetMesh("builtin:" + name, null) == m) return meshes[m] = "builtin:" + name;
            if (m.vertexCount > 65535) { Note("模型「" + m.name + "」有 " + m.vertexCount + " 個頂點，網頁最多 65535 個，改用 Cube。"); return meshes[m] = "builtin:Cube"; }
            // A copy can be read even if scripts may not read the original.
            var text = new StringBuilder("# UnityParticleWeb: one vertex per line\n"); var inv = CultureInfo.InvariantCulture;
            using (var all = MeshUtility.AcquireReadOnlyMeshData(m))
            {
                var d = all[0]; int n = d.vertexCount;
                using (var at = new Unity.Collections.NativeArray<Vector3>(n, Unity.Collections.Allocator.Temp))
                using (var normal = new Unity.Collections.NativeArray<Vector3>(n, Unity.Collections.Allocator.Temp))
                using (var uv = new Unity.Collections.NativeArray<Vector2>(n, Unity.Collections.Allocator.Temp))
                using (var color = new Unity.Collections.NativeArray<Color>(n, Unity.Collections.Allocator.Temp))
                {
                    d.GetVertices(at);
                    bool normals = d.HasVertexAttribute(VertexAttribute.Normal), uvs = d.HasVertexAttribute(VertexAttribute.TexCoord0), colors = d.HasVertexAttribute(VertexAttribute.Color);
                    if (normals) d.GetNormals(normal);
                    if (uvs) d.GetUVs(0, uv);
                    if (colors) d.GetColors(color);
                    string F(float v) { return v.ToString("R", inv); }
                    // The format is right-handed, so x changes its sign.
                    for (int i = 0; i < n; i++) text.Append("v " + F(-at[i].x) + " " + F(at[i].y) + " " + F(at[i].z) + (colors ? " " + F(color[i].r) + " " + F(color[i].g) + " " + F(color[i].b) + " " + F(color[i].a) : "") + "\n");
                    for (int i = 0; i < n; i++) text.Append("vt " + F(uv[i].x) + " " + F(uv[i].y) + "\n");
                    if (normals) for (int i = 0; i < n; i++) text.Append("vn " + F(-normal[i].x) + " " + F(normal[i].y) + " " + F(normal[i].z) + "\n");
                    // What the format has no place for stands in comments, in Unity's own axes.
                    if (d.HasVertexAttribute(VertexAttribute.Tangent))
                        using (var tangent = new Unity.Collections.NativeArray<Vector4>(n, Unity.Collections.Allocator.Temp))
                        {
                            d.GetTangents(tangent);
                            for (int i = 0; i < n; i++) text.Append("#t " + F(tangent[i].x) + " " + F(tangent[i].y) + " " + F(tangent[i].z) + " " + F(tangent[i].w) + "\n");
                        }
                    else text.Append("#no tangents\n");
                    for (int k = 1; k < 4; k++)
                        if (d.HasVertexAttribute(VertexAttribute.TexCoord0 + k))
                        {
                            d.GetUVs(k, uv);
                            for (int i = 0; i < n; i++) text.Append("#uv" + (k + 1) + " " + F(uv[i].x) + " " + F(uv[i].y) + "\n");
                        }
                    string C(int i) { string k = (i + 1).ToString(inv); return k + "/" + k + (normals ? "/" + k : ""); }
                    for (int k = 0; k < d.subMeshCount; k++)
                    {
                        var sub = d.GetSubMesh(k);
                        if (sub.topology != MeshTopology.Triangles) { Note("模型「" + m.name + "」有不是三角形的部分，沒有匯出。"); continue; }
                        text.Append("usemtl " + k + "\n");
                        using (var index = new Unity.Collections.NativeArray<int>(sub.indexCount, Unity.Collections.Allocator.Temp))
                        {
                            d.GetIndices(index, k);
                            for (int i = 0; i + 2 < index.Length; i += 3) text.Append("f " + C(index[i]) + " " + C(index[i + 2]) + " " + C(index[i + 1]) + "\n");
                        }
                    }
                }
            }
            return meshes[m] = "data:model/obj;name=" + Uri.EscapeDataString(m.name) + ";base64," + Convert.ToBase64String(Encoding.ASCII.GetBytes(text.ToString()));
        }
    }
}
