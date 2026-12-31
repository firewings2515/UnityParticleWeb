using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEngine;
using UnityEngine.LowLevel;
using UnityEngine.PlayerLoop;

namespace ParticleWeb
{
    /// <summary>
    /// Records an effect frame by frame for the comparison page of UnityParticleWeb: pictures, the camera, how many particles each layer has.
    /// In Play mode it goes along with the game; otherwise it steps the effect itself. From a script:
    /// <c>ParticleWeb.Recorder.Record(new ParticleWeb.Recorder.Options { effect = go, camera = cam, file = "C:/fire.bin" })</c>.
    /// </summary>
    public class Recorder : IDisposable
    {
        [Serializable] public class Options
        {
            public GameObject effect; public Camera camera; public string file;
            public int width = 960, height = 540, fps = 60, quality = 95;
            public float seconds = 5;
            /// <summary>PNG instead of JPEG: larger, but the difference map then shows nothing that comes from compression.</summary>
            public bool lossless;
            /// <summary>Also what every particle is like after every sixtieth of a second, so that the web version can draw Unity's own particles.</summary>
            public bool particles = true;
            public bool fixSeed = true; public int seed = 1;
            /// <summary>Layers that are simulated and counted, but not drawn.</summary>
            public List<string> exclude = new List<string>();
        }
        [Serializable] class Layer { public string name, path; public uint seed; public bool shown; public string mesh; public Vector3 meshCenter, meshSize; /** See TieOrder. */ public int tie, trailTie; }
        [Serializable] class View { public Vector3 position, rotation; public float size, fov; }
        /// <summary>What Lit materials of the web version know of: one directional light. The light from everywhere is told by Surroundings.</summary>
        [Serializable] class Sun { public Vector3 rotation; public string color, ambient; public float intensity; public bool simple, shadows; }
        static string Make(string processor) => processor.Contains("AMD") ? "amd" : processor.Contains("Intel") ? "intel" : "";
        [Serializable] class Notes
        {
            /** Make of the processor, which decides the last bit of a lifetime. */ public string cpu;
            public int particles; public string unity, mode; /** Of the first frame, as shaders see it; -1 if they went by another clock. */ public float time;
            public bool orthographic; public float near, far; public string background; public Sun light;
            public SceneMaps maps; public Surroundings around; public Global[] globals; public Layer[] layers; public View[] cameras; /** Frame by frame, one for every layer. */ public int[] counts;
        }

        const int Step = 60;
        readonly Options o; readonly Transform top; readonly ParticleSystem[] systems; readonly Camera cam; readonly int frames;
        readonly List<Action> undo = new List<Action>();
        readonly List<View> cameras = new List<View>(); readonly List<int> counts = new List<int>();
        readonly RenderTexture target, shown; readonly Texture2D image; readonly FileStream stream; readonly string part; readonly ParticleTape tape;
        readonly float start; readonly bool playing;
        int step; bool done;

        /// <summary>What a recording cannot get right the way it is about to be made.</summary>
        public static List<string> Warnings(Options o)
        {
            var said = new List<string>();
            if (!o.effect || Application.isPlaying) return said;
            var all = o.effect.GetComponentsInChildren<ParticleSystem>(true);
            if (all.Any(p => p.main.prewarm || p.main.simulationSpeed != 1)) said.Add("Prewarm 或 Simulation Speed 不是 1");
            if (all.Any(p => p.subEmitters.enabled)) said.Add("Sub Emitters");
            if (all.Select(p => p.GetComponent<ParticleSystemRenderer>()).SelectMany(r => r.sharedMaterials).Any(m => m && !m.shader.name.StartsWith("Universal Render Pipeline/"))) said.Add("自訂 shader 的時間（貼圖捲動等）");
            return said;
        }

        Recorder(Options options)
        {
            o = options; playing = Application.isPlaying;
            if (!o.effect) throw new Exception("請指定特效。");
            if (string.IsNullOrEmpty(o.file)) throw new Exception("請指定存檔位置。");
            if (o.fps != 60 && o.fps != 30 && o.fps != 20) throw new Exception("每秒幀數只能是 60、30 或 20。");
            if (o.width < 16 || o.height < 16 || o.width > 8192 || o.height > 8192 || (long)o.width * o.height > 16777216) throw new Exception("畫面大小超出範圍。");
            frames = Mathf.RoundToInt(o.seconds * o.fps) + 1;
            if (frames < 2 || o.seconds > 600) throw new Exception("錄製長度要在 600 秒以內，而且至少兩格。");
            try
            {
                var go = o.effect;
                bool asset = EditorUtility.IsPersistent(go);
                // Outside Play mode a copy is recorded, so that nothing in the scene changes.
                if (asset || !playing)
                {
                    var made = asset ? UnityEngine.Object.Instantiate(go) : UnityEngine.Object.Instantiate(go, go.transform.parent);
                    undo.Add(() => { if (made) Kill(made); });
                    made.name = go.name;
                    if (!asset && go.activeSelf) { var original = go; go.SetActive(false); undo.Add(() => { if (original) original.SetActive(true); }); }
                    made.SetActive(true);
                    if (!playing) foreach (var t in made.GetComponentsInChildren<Transform>(true)) t.gameObject.hideFlags = HideFlags.DontSave;
                    go = made;
                }
                top = go.transform;
                systems = go.GetComponentsInChildren<ParticleSystem>(true);
                if (systems.Length == 0) throw new Exception("「" + go.name + "」裡沒有粒子系統。");

                cam = o.camera;
                if (!cam)
                {
                    // Where the web editor looks from.
                    var made = new GameObject("Particle Web Camera") { hideFlags = HideFlags.DontSave }; undo.Add(() => { if (made) Kill(made); });
                    cam = made.AddComponent<Camera>(); cam.transform.position = new Vector3(0, 2.4f, -6.2f); cam.transform.eulerAngles = new Vector3(9.1623f, 0, 0);
                    cam.fieldOfView = 60; cam.nearClipPlane = 0.1f; cam.farClipPlane = 500; cam.clearFlags = CameraClearFlags.SolidColor; cam.backgroundColor = new Color32(9, 14, 22, 255); cam.enabled = false;
                }
                // URP draws straight into the target: with 8 bits, colours above 1 would be cut off before they are blended, which does not happen on screen.
                target = new RenderTexture(o.width, o.height, 24, cam.allowHDR ? RenderTextureFormat.ARGBHalf : RenderTextureFormat.ARGB32, cam.allowHDR ? RenderTextureReadWrite.Linear : RenderTextureReadWrite.sRGB) { antiAliasing = cam.allowMSAA ? 4 : 1 };
                shown = new RenderTexture(o.width, o.height, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
                image = new Texture2D(o.width, o.height, TextureFormat.RGB24, false);

                for (int i = 0; i < systems.Length; i++)
                {
                    var p = systems[i]; var r = p.GetComponent<ParticleSystemRenderer>(); var m = p.main;
                    p.Stop(false, ParticleSystemStopBehavior.StopEmittingAndClear);
                    var (auto, seed, culling, shown) = (p.useAutoRandomSeed, p.randomSeed, m.cullingMode, r.enabled);
                    undo.Add(() => { if (!p) return; p.Stop(false, ParticleSystemStopBehavior.StopEmittingAndClear); p.randomSeed = seed; p.useAutoRandomSeed = auto; var back = p.main; back.cullingMode = culling; r.enabled = shown; });
                    if (o.fixSeed) { p.useAutoRandomSeed = false; p.randomSeed = (uint)(o.seed + i); }
                    m.cullingMode = ParticleSystemCullingMode.AlwaysSimulate;
                    if (o.exclude.Contains(p.name)) r.enabled = false;
                }
                if (playing) { float was = Time.captureDeltaTime; Time.captureDeltaTime = 1f / Step; undo.Add(() => Time.captureDeltaTime = was); undo.Add(() => { foreach (var p in Tops()) p.Play(true); }); }
                bool waits = ShaderUtil.allowAsyncCompilation; ShaderUtil.allowAsyncCompilation = false; undo.Add(() => ShaderUtil.allowAsyncCompilation = waits);
                start = playing ? Time.time : -1;
                if (o.particles) tape = new ParticleTape(systems, cam);

                part = o.file + ".part";
                Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(o.file)));
                stream = File.Create(part);
                stream.Write(Encoding.ASCII.GetBytes("UFR2"), 0, 4);
                foreach (var n in new[] { o.fps, frames, o.width, o.height }) Number(n);
                // Prewarming happens with this call. Outside Play mode it comes out up to 0.02 s apart; Play() there and Simulate() after it are further off.
                if (playing) foreach (var p in Tops()) p.Play(true); else Simulate(0, true);
                // The very first picture may come out before everything that the shaders need is there; no time passes with it.
                Warm();
                Shoot(); tape?.Add();
            }
            catch { Dispose(); throw; }
        }

        static void Kill(GameObject go) { if (Application.isPlaying) UnityEngine.Object.Destroy(go); else UnityEngine.Object.DestroyImmediate(go); }
        /// <summary>Those that no other one plays along with.</summary>
        IEnumerable<ParticleSystem> Tops() { return systems.Where(p => p && !(p.transform.parent && p.transform.parent.GetComponentInParent<ParticleSystem>(true))); }
        void Number(int n) { stream.Write(new[] { (byte)n, (byte)(n >> 8), (byte)(n >> 16), (byte)(n >> 24) }, 0, 4); }

        /// <summary>After a sixtieth of a second has gone by. False once everything is recorded.</summary>
        bool Next()
        {
            step++;
            tape?.Add();
            if (step % (Step / o.fps) == 0) Shoot();
            if (cameras.Count < frames) return true;
            Finish();
            return false;
        }

        void Simulate(float time = 1f / Step, bool restart = false)
        {
            // Systems that feed each other have to go together.
            if (systems.Any(p => p.subEmitters.enabled)) foreach (var p in Tops()) p.Simulate(time, true, restart, false);
            else foreach (var p in systems) if (p.gameObject.activeInHierarchy) p.Simulate(time, false, restart, false);
        }

        void Warm() { var was = cam.targetTexture; cam.targetTexture = target; try { cam.Render(); } finally { cam.targetTexture = was; } }

        void Shoot()
        {
            var was = cam.targetTexture; var active = RenderTexture.active;
            cam.targetTexture = target;
            try
            {
                cam.Render();
                Graphics.Blit(target, shown);
                RenderTexture.active = shown;
                image.ReadPixels(new Rect(0, 0, o.width, o.height), 0, 0);
                cameras.Add(new View { position = cam.transform.position, rotation = cam.transform.eulerAngles, size = cam.orthographicSize, fov = cam.fieldOfView });
            }
            finally { RenderTexture.active = active; cam.targetTexture = was; }
            var bytes = o.lossless ? image.EncodeToPNG() : image.EncodeToJPG(o.quality);
            Number(bytes.Length);
            stream.Write(bytes, 0, bytes.Length);
            counts.AddRange(systems.Select(p => p ? p.particleCount : 0));
        }

        void Finish()
        {
            var maps = SceneMaps.Of(cam, systems.Select(p => p.GetComponent<ParticleSystemRenderer>()));
            var ties = TieOrder.Of(systems);
            var layers = systems.Select((p, i) =>
            {
                var r = p.GetComponent<ParticleSystemRenderer>(); var mesh = r.renderMode == ParticleSystemRenderMode.Mesh ? r.mesh : null;
                return new Layer { name = p.name, path = Exporter.Where(top, p.transform), seed = p.randomSeed, shown = r.enabled && p.gameObject.activeInHierarchy, mesh = mesh ? mesh.name : "", meshCenter = mesh ? mesh.bounds.center : Vector3.zero, meshSize = mesh ? mesh.bounds.size : Vector3.zero, tie = ties[i * 2], trailTie = ties[i * 2 + 1] };
            }).ToArray();
            var json = Encoding.UTF8.GetBytes(JsonUtility.ToJson(new Notes
            {
                particles = tape != null ? ParticleTape.Version : 0, cpu = Make(SystemInfo.processorType), unity = Application.unityVersion, mode = playing ? "play" : "edit", time = start, orthographic = cam.orthographic, near = cam.nearClipPlane, far = cam.farClipPlane,
                background = cam.clearFlags == CameraClearFlags.SolidColor ? "#" + ColorUtility.ToHtmlStringRGB(cam.backgroundColor) : "", light = Lighting(), maps = maps, around = Surroundings.Of(systems), globals = Global.Of(systems.SelectMany(p => p.GetComponent<ParticleSystemRenderer>().sharedMaterials)), layers = layers, cameras = cameras.ToArray(), counts = counts.ToArray(),
            }));
            Number(json.Length);
            stream.Write(json, 0, json.Length);
            if (tape != null) { Number((int)tape.Data.Length); tape.Data.WriteTo(stream); }
            stream.Dispose();
            if (File.Exists(o.file)) File.Delete(o.file);
            File.Move(part, o.file);
            done = true;
        }

        Sun Lighting()
        {
#if UNITY_6000_0_OR_NEWER
            var all = UnityEngine.Object.FindObjectsByType<Light>(FindObjectsSortMode.None);
#else
            var all = UnityEngine.Object.FindObjectsOfType<Light>();
#endif
            var lights = all.Where(l => l.isActiveAndEnabled && l.intensity > 0).ToArray();
            var sun = RenderSettings.sun && lights.Contains(RenderSettings.sun) ? RenderSettings.sun : lights.Where(l => l.type == LightType.Directional).OrderByDescending(l => l.intensity).FirstOrDefault();
            return new Sun
            {
                rotation = sun ? sun.transform.eulerAngles : Vector3.zero, color = "#" + ColorUtility.ToHtmlStringRGB(sun ? sun.color : Color.black), intensity = sun ? sun.intensity : 0,
                ambient = "#" + ColorUtility.ToHtmlStringRGB(RenderSettings.ambientLight), simple = lights.All(l => l == sun),
                shadows = sun && sun.shadows != LightShadows.None && systems.Any(p => p.GetComponent<ParticleSystemRenderer>() is ParticleSystemRenderer r && (r.receiveShadows || r.shadowCastingMode != UnityEngine.Rendering.ShadowCastingMode.Off)),
            };
        }

        public void Dispose()
        {
            stream?.Dispose(); tape?.Dispose();
            if (!done && part != null && File.Exists(part)) File.Delete(part);
            for (int i = undo.Count - 1; i >= 0; i--) try { undo[i](); } catch (Exception e) { Debug.LogException(e); }
            undo.Clear();
            foreach (var rt in new[] { target, shown }) if (rt) { rt.Release(); UnityEngine.Object.DestroyImmediate(rt); }
            if (image) UnityEngine.Object.DestroyImmediate(image);
        }

        // ---- Outside Play mode: all at once.
        /// <summary>Records at once and returns the file. Use <see cref="RecordPlaying"/> in Play mode.</summary>
        public static string Record(Options o)
        {
            if (Application.isPlaying) throw new Exception("Play 模式請改用 RecordPlaying。");
            using (var r = new Recorder(o))
                try
                {
                    do
                    {
                        if (!Application.isBatchMode && r.step % 10 == 0 && EditorUtility.DisplayCancelableProgressBar("Particle Web", "錄製中 " + r.cameras.Count + " / " + r.frames, (float)r.cameras.Count / r.frames)) return null;
                        r.Simulate();
                    } while (r.Next());
                }
                finally { if (!Application.isBatchMode) EditorUtility.ClearProgressBar(); }
            return o.file;
        }

        // ---- In Play mode: one step per frame of the game, after everything in it has moved.
        static Recorder current; static Options waiting; static Action<string, Exception> told;
        struct AfterFrame { }
        public static bool Busy { get { return current != null || waiting != null; } }
        public static float Progress { get { return current == null ? 0 : (float)current.cameras.Count / current.frames; } }

        /// <summary>Starts with the end of this frame. <paramref name="then"/> gets the file, or what went wrong, or neither if cancelled.</summary>
        public static void RecordPlaying(Options o, Action<string, Exception> then = null)
        {
            if (!Application.isPlaying) throw new Exception("要先進入 Play 模式。");
            if (Busy) throw new Exception("已經在錄製。");
            waiting = o; told = then;
            var loop = PlayerLoop.GetCurrentPlayerLoop();
            int at = Array.FindIndex(loop.subSystemList, s => s.type == typeof(PostLateUpdate));
            loop.subSystemList[at].subSystemList = loop.subSystemList[at].subSystemList.Append(new PlayerLoopSystem { type = typeof(AfterFrame), updateDelegate = Tick }).ToArray();
            PlayerLoop.SetPlayerLoop(loop);
            EditorApplication.playModeStateChanged += Left;
        }
        public static void Cancel() { if (Busy) Stop(null, null); }
        static void Left(PlayModeStateChange s) { if (s == PlayModeStateChange.ExitingPlayMode) Cancel(); }

        static void Tick()
        {
            if (!Busy) return;
            try
            {
                if (current == null) { current = new Recorder(waiting); return; }
                if (!current.Next()) Stop(current.o.file, null);
            }
            catch (Exception e) { Stop(null, e); }
        }
        static void Stop(string file, Exception e)
        {
            EditorApplication.playModeStateChanged -= Left;
            var loop = PlayerLoop.GetCurrentPlayerLoop();
            for (int i = 0; i < loop.subSystemList.Length; i++) if (loop.subSystemList[i].subSystemList != null) loop.subSystemList[i].subSystemList = loop.subSystemList[i].subSystemList.Where(s => s.type != typeof(AfterFrame)).ToArray();
            PlayerLoop.SetPlayerLoop(loop);
            var was = current; var then = told;
            current = null; waiting = null; told = null;
            was?.Dispose();
            then?.Invoke(file, e);
        }
    }

    class RecorderWindow : EditorWindow
    {
        [SerializeField] Recorder.Options o = new Recorder.Options();
        [SerializeField] Vector2 scroll; [SerializeField] string said = "";

        [MenuItem("Tools/Particle Web/錄製比對影格…")] static void Open() { GetWindow<RecorderWindow>("錄製比對影格"); }
        void OnEnable() { if (!o.effect) o.effect = Selection.activeGameObject; if (!o.camera) o.camera = Camera.main; }
        void OnInspectorUpdate() { if (Recorder.Busy) Repaint(); }

        void OnGUI()
        {
            scroll = EditorGUILayout.BeginScrollView(scroll);
            using (new EditorGUI.DisabledScope(Recorder.Busy))
            {
                o.effect = (GameObject)EditorGUILayout.ObjectField(new GUIContent("特效", "場景裡的物件或 prefab"), o.effect, typeof(GameObject), true);
                o.camera = (Camera)EditorGUILayout.ObjectField(new GUIContent("相機", "留空時使用網頁編輯器的預設視角"), o.camera, typeof(Camera), true);
                var size = EditorGUILayout.Vector2IntField("畫面大小", new Vector2Int(o.width, o.height)); o.width = size.x; o.height = size.y;
                o.seconds = EditorGUILayout.FloatField("秒數", o.seconds);
                o.fps = EditorGUILayout.IntPopup("每秒幀數", o.fps, new[] { "60", "30", "20" }, new[] { 60, 30, 20 });
                o.lossless = EditorGUILayout.Toggle(new GUIContent("無失真", "存成 PNG，檔案較大。要看差異熱圖時建議開啟，否則 JPEG 壓縮本身就會在顏色邊緣造成差異。網頁最多讀 512 MB"), o.lossless);
                if (!o.lossless) o.quality = EditorGUILayout.IntSlider("JPEG 品質", o.quality, 50, 100);
                o.particles = EditorGUILayout.Toggle(new GUIContent("粒子資料", "記錄每顆粒子的位置、旋轉、大小、顏色等。網頁的「Unity 粒子回放」用它來畫，不受亂數影響，只比材質與渲染"), o.particles);
                o.fixSeed = EditorGUILayout.Toggle(new GUIContent("固定 Seed", "每次錄製的結果相同。Unity 和網頁的亂數算法不同，同一個 Seed 的粒子位置仍然不會一樣"), o.fixSeed);
                if (o.fixSeed) o.seed = EditorGUILayout.IntField("Seed", o.seed);
                if (o.effect)
                {
                    EditorGUILayout.LabelField("圖層", "不勾選就不畫，但照樣模擬與計數");
                    using (new EditorGUI.IndentLevelScope())
                        foreach (var name in o.effect.GetComponentsInChildren<ParticleSystem>(true).Select(p => p.name).Distinct())
                        {
                            bool on = EditorGUILayout.ToggleLeft(name, !o.exclude.Contains(name));
                            if (on) o.exclude.Remove(name); else if (!o.exclude.Contains(name)) o.exclude.Add(name);
                        }
                }
            }
            var off = Recorder.Warnings(o);
            if (off.Count > 0) EditorGUILayout.HelpBox("這個特效用到：" + string.Join("、", off) + "。不在 Play 模式時，這些的結果和遊戲裡不同，請先進入 Play 模式再錄。", MessageType.Warning);
            if (Recorder.Busy)
            {
                EditorGUI.ProgressBar(EditorGUILayout.GetControlRect(), Recorder.Progress, "錄製中");
                if (GUILayout.Button("取消")) Recorder.Cancel();
            }
            else using (new EditorGUI.DisabledScope(!o.effect)) if (GUILayout.Button(Application.isPlaying ? "從頭播放並錄製…" : "錄製…")) EditorApplication.delayCall += Go;
            if (said != "") EditorGUILayout.HelpBox(said, MessageType.None);
            EditorGUILayout.EndScrollView();
        }

        void Go()
        {
            var file = EditorUtility.SaveFilePanel("儲存影格", EditorPrefs.GetString("ParticleWeb.Record"), o.effect.name, "bin");
            if (string.IsNullOrEmpty(file)) return;
            EditorPrefs.SetString("ParticleWeb.Record", Path.GetDirectoryName(file));
            o.file = file; said = "";
            try { if (Application.isPlaying) Recorder.RecordPlaying(o, Told); else Told(Recorder.Record(o), null); }
            catch (Exception e) { Told(null, e); }
        }
        void Told(string file, Exception e)
        {
            if (e != null) Debug.LogException(e);
            said = e != null ? "無法錄製：" + e.Message : file != null ? "已儲存 " + file : "已取消";
            Repaint();
        }
    }
}
