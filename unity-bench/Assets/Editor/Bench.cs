// Renders the cases exported by scripts/export-bench.mjs with the real ParticleSystem, for comparison with the web version.
//   Unity -batchmode -projectPath unity-bench -executeMethod Bench.Run
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using ParticleWeb;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public static class Bench
{
    // ---- cases
    [Serializable] class CaseFile { public ShaderFile[] shaders; public MeshData[] meshes; public ModelData[] models; public OutlineData[] outlines; public string[] sortingLayers; public int size; public float fov; public LightData light; public Case[] cases; }
    [Serializable] class Case { public string id; public Sys[] systems; public int[] steps; public Cam camera; public string background; public string prefab; public bool play; /* Depth Texture Mode After Transparents, and no Opaque Texture */ public bool late; /* What light comes from everywhere: '' for one colour */ public string around; public Move move; /* of the objects without a particle system, on top */ public Move sourceMove; }
    /// <summary>The whole effect goes this way: velocity * t + acceleration * t * t.</summary>
    [Serializable] class Move { public Vector3 velocity, acceleration; }
    [Serializable] class LightData { public Vector2 rotation; public string color, ambient; public float intensity; }
    [Serializable] class Cam { public Vector3 position, target; /* orthographic, unless 0 */ public float size; }
    // ---- results
    [Serializable] class Shot { public int step; public Parts[] systems; }
    /// <summary>12 numbers per particle, world space: position, velocity, size, rotation (degrees), colour.</summary>
    [Serializable] class Parts { public int count; public float[] data; public Vector3 center; /* 8 per vertex of the trails: position, u, colour */ public float[] trail; /* Seconds each particle has left. */ public float[] life; }
    [Serializable] class Result { public string id; public string error; public Shot[] shots; /* Of the materials of each system and of its trails, see TieOrder. */ public int[] ranks; /* What was there to read of the scene. */ public SceneMaps maps; public Surroundings around; public Global[] globals; }
    [Serializable] class Report { public string cpu = SystemInfo.processorType.Contains("AMD") ? "amd" : "intel"; public string unity, pipeline, colorSpace, graphics; public Result[] results; }

    static string root; static MeshData[] meshes; static ModelData[] models; static OutlineData[] outlines; static ShaderFile[] shaders;
    static readonly List<Action<float>> drive = new List<Action<float>>();

    /// <summary>First launch only: settings that need a domain reload to take hold.</summary>
    public static void Setup()
    {
        PlayerSettings.colorSpace = ColorSpace.Linear;
        const string dir = "Assets/Settings";
        if (!AssetDatabase.IsValidFolder(dir)) AssetDatabase.CreateFolder("Assets", "Settings");
        var data = ScriptableObject.CreateInstance<UniversalRendererData>();
        AssetDatabase.CreateAsset(data, dir + "/Renderer.asset");
        ResourceReloader.ReloadAllNullIn(data, UniversalRenderPipelineAsset.packagePath);
        var asset = UniversalRenderPipelineAsset.Create(data);
        asset.supportsHDR = true;
        asset.msaaSampleCount = 4;
        AssetDatabase.CreateAsset(asset, dir + "/URP.asset");
        GraphicsSettings.defaultRenderPipeline = asset;
        for (int i = 0; i < QualitySettings.names.Length; i++) { QualitySettings.SetQualityLevel(i, false); QualitySettings.renderPipeline = asset; }
        AssetDatabase.SaveAssets();
        Debug.Log("BENCH setup done " + Application.unityVersion);
    }

    static CaseFile Load(string name)
    {
        root = Path.GetFullPath(Path.Combine(Application.dataPath, "../Bench"));
        var file = JsonUtility.FromJson<CaseFile>(File.ReadAllText(Path.Combine(root, name)));
        SetSortingLayers(file.sortingLayers); meshes = file.meshes; models = file.models; outlines = file.outlines; shaders = file.shaders;
        return file;
    }

    /// <summary>One round of the experiment in docs/history/TUNE-SPEED.md, in an editor started for it.</summary>
    public static void TuneOnce() { Tune(Environment.GetEnvironmentVariable("TUNE_ID")); EditorApplication.Exit(0); }
    /// <summary>Keeps the editor open: draws the case that Bench/tune/request names, and answers with Bench/tune/done.</summary>
    public static void TuneWatch()
    {
        var dir = Path.GetFullPath(Path.Combine(Application.dataPath, "../Bench/tune"));
        File.WriteAllText(Path.Combine(dir, "ready"), "");
        SessionState.SetBool("tune", true);
        Listen();
    }
    /// <summary>Scripts that changed are compiled, and then everything here starts over.</summary>
    [InitializeOnLoadMethod] static void Resume() { if (SessionState.GetBool("tune", false)) Listen(); }
    static void Listen()
    {
        var dir = Path.GetFullPath(Path.Combine(Application.dataPath, "../Bench/tune"));
        EditorApplication.update += () =>
        {
            var next = SessionState.GetString("tune next", "");
            if (next != "" && !EditorApplication.isCompiling) { SessionState.EraseString("tune next"); File.WriteAllText(Path.Combine(dir, "request"), next); }
            var request = Path.Combine(dir, "request");
            if (!File.Exists(request)) return;
            var id = File.ReadAllText(request).Trim();
            File.Delete(request);
            if (id == "exit") { EditorApplication.Exit(0); return; }
            // "compile <id>": first takes in the script that was just written.
            if (id.StartsWith("compile ")) { SessionState.SetString("tune next", id.Substring(8)); AssetDatabase.Refresh(); return; }
            string said;
            try { said = Tune(id); } catch (Exception e) { said = "error " + e; }
            File.WriteAllText(Path.Combine(dir, "done.tmp"), said);
            File.Move(Path.Combine(dir, "done.tmp"), Path.Combine(dir, "done"));
        };
    }
    static string Tune(string id)
    {
        var watch = System.Diagnostics.Stopwatch.StartNew();
        var file = Load("tune/cases.json");
        ShaderUtil.allowAsyncCompilation = false;
        var shots = Capture(file.cases.First(c => c.id == id), file, Path.Combine(root, "tune"));
        var said = id + " " + watch.ElapsedMilliseconds + " ms, " + string.Join(" ", shots.Select(s => string.Join("+", s.systems.Select(p => p.count))));
        Debug.Log("BENCH tune " + said);
        return said;
    }

    public static void Run()
    {
        var file = Load("cases.json");
        var output = Path.Combine(root, "unity");
        // Otherwise a shader's first picture is a stand-in.
        ShaderUtil.allowAsyncCompilation = false;
        Directory.CreateDirectory(output);
        var only = Environment.GetEnvironmentVariable("BENCH_ONLY");
        // The Ultra level forces 16x on every texture; use what each texture asks for.
        QualitySettings.anisotropicFiltering = AnisotropicFiltering.Enable;
        var cases = file.cases.Where(c => string.IsNullOrEmpty(only) || System.Text.RegularExpressions.Regex.IsMatch(c.id, only)).ToArray();
        var results = new List<Result>();
        // Simulate() prewarms and speeds up differently from Play mode (docs/BENCH.md), so those cases run in Play mode.
        // It also steps a sub-emitter once more for every system and level it hangs under.
        var play = new Queue<Case>(cases.Where(c => c.play || Fed(c) && c.move.velocity == Vector3.zero || c.systems.Any(s => s.main.prewarm || s.main.simulationSpeed != 1)));
        foreach (var c in cases.Except(play))
        {
            var r = new Result { id = c.id, error = "" };
            try { seen = null; about = null; r.shots = Capture(c, file, output); r.maps = seen; r.around = about; r.globals = c.id.StartsWith("shader-globals") ? told : null; }
            catch (Exception e) { r.error = e.ToString(); Debug.LogError("BENCH " + c.id + ": " + e); }
            results.Add(r);
        }
        if (play.Count == 0) { Finish(results, output); return; }
        EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        new GameObject("Runner").AddComponent<BenchRunner>();
        EditorSettings.enterPlayModeOptionsEnabled = true;
        EditorSettings.enterPlayModeOptions = EnterPlayModeOptions.DisableDomainReload | EnterPlayModeOptions.DisableSceneReload;
        IEnumerator<bool> work = null;
        int warmup = 3;
        BenchRunner.Tick = () =>
        {
            Time.captureDeltaTime = 1f / 60;
            if (warmup-- > 0) return;
            work = work ?? Play(play, file, output, results).GetEnumerator();
            if (work.MoveNext()) return;
            BenchRunner.Tick = null;
            Finish(results, output);
        };
        EditorApplication.EnterPlaymode();
    }

    /// <summary>From the web to Unity and back with the exporter of unity-package: Bench/trip/<id>.json.</summary>
    public static void Trip()
    {
        var file = Load("cases.json");
        var folder = Path.Combine(root, "trip");
        Directory.CreateDirectory(folder);
        ShaderUtil.allowAsyncCompilation = false;
        var only = Environment.GetEnvironmentVariable("BENCH_ONLY");
        int done = 0;
        foreach (var c in file.cases.Where(c => string.IsNullOrEmpty(c.prefab) && System.Text.RegularExpressions.Regex.IsMatch(c.id, only)))
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            try { var top = Build(c)[0].transform.root.gameObject; Read(c, top); Exporter.Export(top, Path.Combine(folder, c.id + ".json")); done++; }
            catch (Exception e) { Debug.Log("BENCH error CS: " + c.id + ": " + e.ToString().Replace("\n", " | ")); }
        }
        Debug.Log("BENCH trip done: " + done);
        EditorApplication.Exit(0);
    }

    /// <summary>Tries the recorder of unity-package on some cases, outside and in Play mode: Bench/record/<id>-edit.bin and -play.bin.</summary>
    static string Streams(ParticleSystem p) { using (var o = new SerializedObject(p.GetComponent<ParticleSystemRenderer>())) return o.FindProperty("m_UseCustomVertexStreams").boolValue + "/" + o.FindProperty("m_UseCustomTrailVertexStreams")?.boolValue; }
    public static void Record()
    {
        var file = Load("cases.json");
        var folder = Path.Combine(root, "record");
        // The recorder says what the time was, so shaders go by the real one here.
        foreach (var s in shaders) s.source = System.Text.RegularExpressions.Regex.Replace(s.source, "\\n#ifndef BENCH_TIME\\n(.*\\n)*?#endif", "").Replace("_BenchTime", "_Time");
        var cases = file.cases.Where(c => System.Text.RegularExpressions.Regex.IsMatch(c.id, Environment.GetEnvironmentVariable("BENCH_ONLY"))).ToArray();
        ShaderUtil.allowAsyncCompilation = false;
        // For nothing but the particles: BENCH_TAPE holds the seconds.
        var tape = Environment.GetEnvironmentVariable("BENCH_TAPE");
        int size = string.IsNullOrEmpty(tape) ? 512 : 16; float seconds = string.IsNullOrEmpty(tape) ? 1 : float.Parse(tape);
        Recorder.Options For(Case c, string mode)
        {
            var cam = MakeCamera(c, file); cam.enabled = false;
            var top = Build(c)[0].transform.root.gameObject; Seal(c, top);
            return new Recorder.Options { effect = top, camera = cam, file = Path.Combine(folder, c.id + "-" + mode + ".bin"), width = size, height = size, seconds = seconds, seed = 5, lossless = mode == "play" };
        }
        if (Environment.GetEnvironmentVariable("BENCH_PLAY") != "1") foreach (var c in cases)
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var o = For(c, "edit");
            var before = o.effect.GetComponentsInChildren<ParticleSystem>(true).Select(p => p.randomSeed + "/" + p.useAutoRandomSeed + "/" + p.main.cullingMode + "/" + Streams(p)).ToArray();
            Debug.Log("BENCH recorded " + Recorder.Record(o));
            var after = o.effect.GetComponentsInChildren<ParticleSystem>(true).Select(p => p.randomSeed + "/" + p.useAutoRandomSeed + "/" + p.main.cullingMode + "/" + Streams(p)).ToArray();
            if (!o.effect.activeSelf || !before.SequenceEqual(after) || EditorSceneManager.GetActiveScene().rootCount != 3 || File.Exists(o.file + ".part")) Debug.Log("BENCH error CS: " + c.id + " left the scene changed, active " + o.effect.activeSelf + ", roots " + EditorSceneManager.GetActiveScene().rootCount);
        }
        EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        new GameObject("Runner").AddComponent<BenchRunner>();
        EditorSettings.enterPlayModeOptionsEnabled = true;
        EditorSettings.enterPlayModeOptions = EnterPlayModeOptions.DisableDomainReload | EnterPlayModeOptions.DisableSceneReload;
        int next = 0, warmup = 5;
        GameObject was = null, eye = null; string[] kept = null;
        string[] Kept(GameObject g) => g.GetComponentsInChildren<ParticleSystem>(true).Select(Streams).ToArray();
        Recorder.Options ready = null;
        BenchRunner.Tick = () =>
        {
            if (warmup-- > 0 || Recorder.Busy) return;
            if (ready != null) { var o = ready; ready = null; Recorder.RecordPlaying(o, (made, e) => Debug.Log("BENCH recorded " + (e == null ? made : "error CS: " + e))); return; }
            if (was && !kept.SequenceEqual(Kept(was))) Debug.Log("BENCH error CS: " + was.name + " left Custom Vertex Streams changed");
            if (was) UnityEngine.Object.DestroyImmediate(was);
            if (eye) UnityEngine.Object.DestroyImmediate(eye);
            foreach (var l in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsSortMode.None)) UnityEngine.Object.DestroyImmediate(l.gameObject);
            if (next == cases.Length) { BenchRunner.Tick = null; Debug.Log("BENCH done, step back to " + Time.captureDeltaTime); EditorApplication.Exit(0); return; }
            ready = For(cases[next++], "play");
            was = ready.effect; kept = Kept(was); eye = ready.camera.gameObject;
            // Unity takes in new surroundings a frame late.
            warmup = 3;
        };
        EditorApplication.EnterPlaymode();
    }

    /// <summary>One step per rendered frame.</summary>
    static IEnumerable<bool> Play(Queue<Case> cases, CaseFile file, string output, List<Result> results)
    {
        foreach (var c in cases)
        {
            var cam = MakeCamera(c, file);
            var systems = Build(c);
            foreach (var ps in systems) { var m = ps.main; m.cullingMode = ParticleSystemCullingMode.AlwaysSimulate; if (!c.play) ps.Play(false); }
            var shots = new List<Shot>();
            for (int step = 0; step <= c.steps.Last(); step++)
            {
                if (c.steps.Contains(step)) shots.Add(Shoot(c, file, output, cam, step, systems));
                foreach (var d in drive) d((step + 1) / 60f);
                yield return true;
            }
            results.Add(new Result { id = c.id, error = "", shots = shots.ToArray(), ranks = c.id.StartsWith("tie-") ? TieOrder.Of(systems) : null });
            var rt = cam.targetTexture;
            UnityEngine.Object.DestroyImmediate(cam.gameObject);
            rt.Release();
            UnityEngine.Object.DestroyImmediate(systems[0].transform.root.gameObject);
        }
    }

    static void Finish(List<Result> results, string output)
    {
        var report = new Report
        {
            unity = Application.unityVersion, pipeline = GraphicsSettings.currentRenderPipeline ? GraphicsSettings.currentRenderPipeline.GetType().Name : "Built-in",
            colorSpace = QualitySettings.activeColorSpace.ToString(), graphics = SystemInfo.graphicsDeviceName + " / " + SystemInfo.graphicsDeviceType, results = results.ToArray(),
        };
        File.WriteAllText(Path.Combine(output, "results.json"), JsonUtility.ToJson(report));
        Debug.Log("BENCH done: " + results.Count + " cases, " + results.Count(r => r.error != "") + " errors");
        EditorApplication.Exit(0);
    }

    static bool Reads(Mat m, string what) => shaders != null && System.Text.RegularExpressions.Regex.IsMatch(Importer.Whole(shaders, m.shader), what);

    static Camera MakeCamera(Case c, CaseFile file)
    {
        var cam = new GameObject("Camera").AddComponent<Camera>();
        cam.transform.position = c.camera.position;
        cam.transform.LookAt(c.camera.target);
        cam.fieldOfView = file.fov;
        cam.orthographic = c.camera.size > 0; if (cam.orthographic) cam.orthographicSize = c.camera.size;
        cam.nearClipPlane = 0.1f;
        cam.farClipPlane = 500;
        cam.clearFlags = CameraClearFlags.SolidColor;
        ColorUtility.TryParseHtmlString(c.background, out var bg);
        cam.backgroundColor = bg;
        cam.allowHDR = true;
        var extra = cam.GetUniversalAdditionalCameraData();
        extra.renderPostProcessing = false;
        extra.antialiasing = AntialiasingMode.None;
        // For soft particles and distortion.
        var materials = (c.systems ?? new Sys[0]).SelectMany(s => new[] { s.renderer.material, s.renderer.trailMaterial }).Where(m => m != null).ToArray();
        extra.requiresDepthTexture = materials.Any(m => m.softParticles || Reads(m, "_CameraDepthTexture|SCENE_DEPTH|SampleSceneDepth"));
        extra.requiresColorTexture = !c.late && materials.Any(m => m.distortion || Reads(m, "_CameraOpaqueTexture|SCENE_COLOR|SampleSceneColor"));
        Color Parsed(string html) { ColorUtility.TryParseHtmlString(html, out var v); return v; }
        if (extra.requiresDepthTexture)
        {
            var data = (UniversalRendererData)((UniversalRenderPipelineAsset)GraphicsSettings.currentRenderPipeline).rendererDataList[0];
            var when = c.late ? CopyDepthMode.AfterTransparents : CopyDepthMode.AfterOpaques;
            if (data.copyDepthMode != when) { data.copyDepthMode = when; data.SetDirty(); }
        }
        var light = new GameObject("Light").AddComponent<Light>();
        light.type = LightType.Directional; light.shadows = LightShadows.None; light.color = Parsed(file.light.color); light.intensity = file.light.intensity;
        light.transform.eulerAngles = file.light.rotation;
        // No reflections of the surroundings: the web version has none. The intensity stays, for URP makes _GlossyEnvironmentColor of it.
        RenderSettings.skybox = null; RenderSettings.ambientMode = AmbientMode.Flat; RenderSettings.ambientLight = Parsed(file.light.ambient);
        RenderSettings.defaultReflectionMode = DefaultReflectionMode.Custom; RenderSettings.customReflectionTexture = null; RenderSettings.reflectionIntensity = 1;
        Surround(c.around);
        // For shader-globals.
        Shader.SetGlobalColor("_BenchColor", new Color(0.8f, 0.5f, 0.3f)); Shader.SetGlobalVector("_BenchVector", new Vector4(0.2f, 0.7f, 0.4f, 1)); Shader.SetGlobalFloat("_BenchPower", 0.5f);
        Shader.SetGlobalMatrix("_BenchTurn", Matrix4x4.TRS(new Vector3(0.1f, 0.2f, 0), Quaternion.Euler(0, 0, 30), new Vector3(0.5f, 0.7f, 0.9f)));
        // Half float, as URP's own HDR colour buffer: an 8-bit target would clamp at 1 and average edges in sRGB.
        var rt = new RenderTexture(file.size, file.size, 24, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear) { antiAliasing = 4 };
        cam.targetTexture = rt;
        return cam;
    }

    static void Surround(string how)
    {
        if (how == "gradient") { RenderSettings.ambientMode = AmbientMode.Trilight; RenderSettings.ambientSkyColor = new Color(0.3f, 0.5f, 0.9f); RenderSettings.ambientEquatorColor = new Color(0.8f, 0.4f, 0.2f); RenderSettings.ambientGroundColor = new Color(0.1f, 0.5f, 0.1f); }
        if (how == "dark") foreach (var l in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsSortMode.None)) UnityEngine.Object.DestroyImmediate(l.gameObject);
        if (how == "warm") { var l = UnityEngine.Object.FindObjectsByType<Light>(FindObjectsSortMode.None)[0]; l.useColorTemperature = true; l.colorTemperature = 3500; l.intensity = 2; }
        if (how == "sky")
        {
            RenderSettings.skybox = new Material(Shader.Find("Skybox/Procedural")); RenderSettings.ambientMode = AmbientMode.Skybox; RenderSettings.ambientIntensity = 1; RenderSettings.ambientLight = new Color(0.212f, 0.227f, 0.259f);
            RenderSettings.defaultReflectionMode = DefaultReflectionMode.Skybox; RenderSettings.defaultReflectionResolution = 128; DynamicGI.UpdateEnvironment();
        }
        if (how == "custom")
        {
            var p = new SphericalHarmonicsL2();
            for (int c = 0; c < 3; c++) for (int k = 0; k < 9; k++) p[c, k] = (k == 0 ? 0.3f : 0.12f * Mathf.Sin(c * 5 + k * 2.3f)) * (1 + c * 0.2f);
            RenderSettings.ambientMode = AmbientMode.Custom; RenderSettings.ambientProbe = p;
            // Every side and every level has its own colour, some brighter than 1.
            var cube = new Cubemap(64, TextureFormat.RGBAHalf, true) { filterMode = FilterMode.Trilinear };
            for (int level = 0, n = 64; n >= 1; level++, n /= 2) for (int side = 0; side < 6; side++)
                cube.SetPixels(Enumerable.Range(0, n * n).Select(i => new Color(0.1f + side * 0.25f, (i % n + 0.5f) / n * 0.8f, (i / n + 0.5f) / n * (1 - level * 0.12f))).ToArray(), (CubemapFace)side, level);
            cube.Apply(false);
            RenderSettings.customReflectionTexture = cube; RenderSettings.reflectionIntensity = 0.7f;
        }
    }

    /// <summary>Meshes as an imported model without Read/Write has them.</summary>
    /// <summary>What lies in the project and not in the effect: how textures are packed, and what the quality level says about them.</summary>
    static void Read(Case c, GameObject top)
    {
        bool forced = c.id.Contains("-forced"), packed = c.id.EndsWith("-dxt"), packing = c.id.StartsWith("shader-packing-");
        QualitySettings.anisotropicFiltering = forced ? AnisotropicFiltering.ForceEnable : AnisotropicFiltering.Enable;
        if (c.id.StartsWith("shader-levels-")) foreach (var m in top.GetComponentsInChildren<ParticleSystemRenderer>(true).Select(r => r.sharedMaterial).Where(m => m)) foreach (var name in m.GetTexturePropertyNames()) if (m.GetTexture(name) is Texture t) m.SetTexture(name, Painted(t, c.id));
        if (!forced && !packing) return;
        foreach (var t in top.GetComponentsInChildren<ParticleSystemRenderer>(true).Where(r => r.sharedMaterial).SelectMany(r => r.sharedMaterial.GetTexturePropertyNames().Select(r.sharedMaterial.GetTexture)).Where(t => t).Distinct())
        {
            // The cases share the picture.
            if (packing && AssetImporter.GetAtPath(AssetDatabase.GetAssetPath(t)) is TextureImporter how) { how.textureCompression = packed ? TextureImporterCompression.Compressed : TextureImporterCompression.Uncompressed; how.anisoLevel = 1; how.SaveAndReimport(); }
            if (forced) t.anisoLevel = 1;
        }
    }
    /// <summary>A texture made by a script: every level has a colour of its own, and in a cube every side has too.</summary>
    static Texture Painted(Texture t, string id)
    {
        Color At(int side, int level, float u, float v) => new Color(0.15f + 0.13f * level, side / 5f * (0.4f + 0.6f * u), (level % 2 == 0 ? 0.8f : 0.3f) * (0.4f + 0.6f * v));
        Color[] Paint(int side, int level, int n) => Enumerable.Range(0, n * n).Select(i => At(side, level, (i % n + 0.5f) / n, (i / n + 0.5f) / n)).ToArray();
        var format = id.Contains("-packed") ? TextureFormat.DXT1 : id.Contains("-bright") ? TextureFormat.BC6H : TextureFormat.RGBA32; var filter = id.Contains("-point") ? FilterMode.Point : FilterMode.Bilinear;
        if (!(t is Cubemap)) { var flat = new Texture2D(64, 64, TextureFormat.RGBA32, true) { name = "Painted", filterMode = filter, anisoLevel = 1 }; for (int k = 0; k < 7; k++) flat.SetPixels(Paint(3, k, 64 >> k), k); flat.Apply(false); return flat; }
        var cube = new Cubemap(64, format, true) { name = "Painted", filterMode = filter, anisoLevel = 1 };
        for (int side = 0; side < 6; side++)
        {
            bool bright = format == TextureFormat.BC6H; var one = new Texture2D(64, 64, bright ? TextureFormat.RGBAHalf : TextureFormat.RGBA32, true);
            for (int k = 0; k < 7; k++) one.SetPixels(Paint(side, k, 64 >> k).Select(v => bright ? v * 1.6f : v).ToArray(), k);
            one.Apply(false);
            if (format != TextureFormat.RGBA32) EditorUtility.CompressTexture(one, format, TextureCompressionQuality.Normal);
            for (int k = 0; k < 7; k++) Graphics.CopyTexture(one, 0, k, cube, side, k);
        }
        return cube;
    }
    static void Seal(Case c, GameObject top)
    {
        Read(c, top);
        if (c.id.EndsWith("-ticked")) foreach (var r in top.GetComponentsInChildren<ParticleSystemRenderer>(true)) if (r.sharedMaterial) r.sharedMaterial.enableInstancing = true;
        if (c.id.EndsWith("-sealed")) foreach (var r in top.GetComponentsInChildren<ParticleSystemRenderer>(true)) if (r.mesh) { var m = UnityEngine.Object.Instantiate(r.mesh); m.UploadMeshData(true); r.mesh = m; }
    }

    static SceneMaps seen; static Surroundings about; static Global[] told;
    static Shot[] Capture(Case c, CaseFile file, string output)
    {
        EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        var cam = MakeCamera(c, file);
        var systems = new List<ParticleSystem>();
        PixelEffects.PixelFxPlayer player = null;
        if (!string.IsNullOrEmpty(c.prefab))
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>("Packages/com.baroncyrus.pixelfx/Effects/" + c.prefab + ".prefab");
            player = ((GameObject)PrefabUtility.InstantiatePrefab(prefab)).GetComponent<PixelEffects.PixelFxPlayer>();
            player.Play();
        }
        else { systems = Build(c); Seal(c, systems[0].transform.root.gameObject); }

        var shots = new List<Shot>();
        int step = 0;
        foreach (int target in c.steps)
        {
            for (; step < target; step++)
            {
                if (player) player.Tick(1f / 60);
                foreach (var d in drive) d((step + 1) / 60f);
                if (!player && c.move != null) { float time = (step + 1) / 60f; systems[0].transform.root.position = c.move.velocity * time + c.move.acceleration * time * time; }
                // Systems that feed each other have to start over together.
                if (!player && Fed(c)) systems[0].transform.root.GetComponent<ParticleSystem>().Simulate(1f / 60, true, step == 0, false);
                else foreach (var ps in systems) ps.Simulate(1f / 60, false, step == 0, false);
            }
            shots.Add(Shoot(c, file, output, cam, target, systems));
        }
        if (c.late) seen = SceneMaps.Of(cam);
        told = Global.Of(systems.SelectMany(p => p.GetComponent<ParticleSystemRenderer>().sharedMaterials));
        if (!string.IsNullOrEmpty(c.around)) about = Surroundings.Of(systems);
        var rt = cam.targetTexture;
        cam.targetTexture = null;
        rt.Release();
        return shots.ToArray();
    }

    static Shot Shoot(Case c, CaseFile file, string output, Camera cam, int step, List<ParticleSystem> systems)
    {
        // Shaders read this in place of _Time, which goes by the clock of the editor (scripts/export-bench.mjs).
        float time = step / 60f;
        Shader.SetGlobalVector("_BenchTime", new Vector4(time / 20, time, time * 2, time * 3)); Shader.SetGlobalVector("_BenchTimeParameters", new Vector4(time, Mathf.Sin(time), Mathf.Cos(time), 0));
        var rt = cam.targetTexture;
        cam.Render();
        var old = RenderTexture.active;
        RenderTexture.active = rt;
        var hdr = new Texture2D(file.size, file.size, TextureFormat.RGBAHalf, false, true);
        hdr.ReadPixels(new Rect(0, 0, file.size, file.size), 0, 0);
        var image = new Texture2D(file.size, file.size, TextureFormat.RGB24, false);
        image.SetPixels(hdr.GetPixels().Select(p => new Color(Srgb(p.r), Srgb(p.g), Srgb(p.b))).ToArray());
        UnityEngine.Object.DestroyImmediate(hdr);
        RenderTexture.active = old;
        File.WriteAllBytes(Path.Combine(output, c.id + "-" + step + ".png"), image.EncodeToPNG());
        UnityEngine.Object.DestroyImmediate(image);
        return new Shot { step = step, systems = systems.Select(s => Dump(s, cam)).ToArray() };
    }

    static void SetSortingLayers(string[] names)
    {
        if (SortingLayer.layers.Select(l => l.name).SequenceEqual(names)) return;
        var tags = new SerializedObject(AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/TagManager.asset")[0]);
        var list = tags.FindProperty("m_SortingLayers");
        list.arraySize = names.Length;
        for (int i = 0; i < names.Length; i++)
        {
            var item = list.GetArrayElementAtIndex(i);
            item.FindPropertyRelative("name").stringValue = names[i];
            item.FindPropertyRelative("uniqueID").intValue = names[i] == "Default" ? 0 : 1000 + i;
        }
        tags.ApplyModifiedPropertiesWithoutUndo();
        Debug.Log("BENCH sorting layers: " + string.Join(", ", SortingLayer.layers.Select(l => l.name)));
    }

    static bool Fed(Case c) => c.systems.Any(s => s.subEmitters != null && s.subEmitters.enabled);

    static float Srgb(float v) { return Mathf.LinearToGammaSpace(Mathf.Clamp01(v)); }

    static float[] Trail(ParticleSystem ps, Camera cam)
    {
        if (!ps.trails.enabled) return new float[0];
        var mesh = new Mesh();
        ps.GetComponent<ParticleSystemRenderer>().BakeTrailsMesh(mesh, cam, ParticleSystemBakeMeshOptions.BakePosition | ParticleSystemBakeMeshOptions.BakeRotationAndScale);
        var uv = mesh.uv; var colors = mesh.colors;
        var d = mesh.vertices.SelectMany((p, i) => { var c = i < colors.Length ? colors[i] : Color.white; return new[] { p.x, p.y, p.z, uv[i].x, c.r, c.g, c.b, c.a }; }).ToArray();
        UnityEngine.Object.DestroyImmediate(mesh);
        return d;
    }

    static Parts Dump(ParticleSystem ps, Camera cam)
    {
        var list = new ParticleSystem.Particle[ps.particleCount];
        int n = ps.GetParticles(list);
        bool local = ps.main.simulationSpace == ParticleSystemSimulationSpace.Local;
        var d = new List<float>(n * 12);
        var t = ps.transform; var sh = ps.shape; var home = t;
        if (sh.enabled && sh.shapeType == ParticleSystemShapeType.MeshRenderer && sh.meshRenderer) home = sh.meshRenderer.transform;
        if (sh.enabled && sh.shapeType == ParticleSystemShapeType.SpriteRenderer && sh.spriteRenderer) home = sh.spriteRenderer.transform;
        if (sh.enabled && sh.shapeType == ParticleSystemShapeType.SkinnedMeshRenderer && sh.skinnedMeshRenderer) home = sh.skinnedMeshRenderer.rootBone ? sh.skinnedMeshRenderer.rootBone : sh.skinnedMeshRenderer.transform;
        bool own = !(sh.enabled && sh.shapeType.ToString().EndsWith("Renderer")); t = home;
        var toWorld = ps.main.scalingMode == ParticleSystemScalingMode.Hierarchy ? t.localToWorldMatrix
            : Matrix4x4.TRS(t.position, t.rotation, ps.main.scalingMode == ParticleSystemScalingMode.Local && own ? t.localScale : Vector3.one);
        for (int i = 0; i < n; i++)
        {
            // Every module's share counts, as it does for stretched particles.
            Vector3 p = list[i].position, v = list[i].totalVelocity * (ps.velocityOverLifetime.enabled ? ps.velocityOverLifetime.speedModifier.constant : 1);
            if (local) { p = toWorld.MultiplyPoint3x4(p); v = toWorld.MultiplyVector(v); }
            Color col = list[i].GetCurrentColor(ps);
            d.AddRange(new[] { p.x, p.y, p.z, v.x, v.y, v.z, list[i].GetCurrentSize(ps), list[i].rotation, col.r, col.g, col.b, col.a });
        }
        return new Parts { count = n, data = d.ToArray(), center = ps.GetComponent<ParticleSystemRenderer>().bounds.center, trail = Trail(ps, cam), life = list.Take(n).Select(p => p.remainingLifetime).ToArray() };
    }

    /// <summary>By way of the prefab that unity-package makes, so that is what gets compared.</summary>
    static List<ParticleSystem> Build(Case c)
    {
        var systems = c.systems.Where(s => s.particles).ToArray();
        var sources = c.systems.Where(s => !s.particles && s.source.kind != "None").ToArray();
        var used = models.Where(m => sources.Any(s => s.source.kind == "SkinnedMeshRenderer" && s.source.model == m.@ref)).ToArray();
        var refs = systems.SelectMany(s => new[] { s.renderer.material, s.renderer.trailMaterial }).SelectMany(m => new[] { m.baseMap, m.emissionMap, m.normalMap, m.specularMap }.Concat((m.properties ?? new Prop[0]).Select(p => p.texture))).Concat(systems.SelectMany(s => new[] { s.shape.texture, s.shape.sprite, s.textureSheetAnimation.spriteSheet })).Concat(sources.SelectMany(s => new[] { s.source.baseMap, s.source.sprite })).Concat(used.SelectMany(m => m.meshes).SelectMany(p => p.looks).Select(l => l.map)).Where(n => !string.IsNullOrEmpty(n)).Distinct();
        var data = new EffectData
        {
            format = Importer.Format, version = 9, shaders = shaders, name = "Bench", systems = c.systems, meshes = meshes.Where(m => systems.Any(s => s.shape.mesh == m.@ref || s.renderer.mesh == m.@ref || s.renderer.moreMeshes != null && s.renderer.moreMeshes.Contains(m.@ref)) || sources.Any(s => s.source.mesh == m.@ref)).ToArray(), models = used, outlines = outlines,
            textures = refs.Select(n => new Tex { @ref = n, name = Path.GetFileNameWithoutExtension(n), point = n.Contains(".point."), png = Convert.ToBase64String(File.ReadAllBytes(Path.Combine(root, "textures", n))) }).ToArray(),
        };
        var warnings = new List<string>();
        var prefab = Importer.Import(data, "Assets/BenchImport", warnings);
        var go = c.play ? UnityEngine.Object.Instantiate(prefab) : (GameObject)PrefabUtility.InstantiatePrefab(prefab);
        foreach (var w in warnings) Debug.LogWarning("BENCH " + c.id + ": " + w);
        if (!c.play) go.GetComponent<ParticleSystem>().Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
        // Clips go by the same clock as Simulate().
        drive.Clear();
        foreach (var a in go.GetComponentsInChildren<Animation>(true)) { a.enabled = false; float l = a.clip.length; bool loop = a.clip.wrapMode == WrapMode.Loop; drive.Add(time => a.clip.SampleAnimation(a.gameObject, loop ? Mathf.Repeat(time, l) : Mathf.Min(time, l))); }
        foreach (var a in go.GetComponentsInChildren<Animator>(true)) { a.Update(0); drive.Add(_ => a.Update(1f / 60)); }
        if (c.sourceMove != null && c.sourceMove.velocity + c.sourceMove.acceleration != Vector3.zero)
            foreach (var s in sources) { var t = go.GetComponentsInChildren<Transform>(true).First(x => x.name == s.name && x.parent == go.transform); var at = t.localPosition; drive.Add(time => t.localPosition = at + c.sourceMove.velocity * time + c.sourceMove.acceleration * time * time); }
        // In the order of the list, after the silent one at the top.
        var made = go.GetComponentsInChildren<ParticleSystem>(true);
        return systems.Select((s, i) =>
        {
            var ps = made[i + 1];
            if (c.play) return ps;
            ps.useAutoRandomSeed = false;
            ps.randomSeed = s.main.randomSeed;
            return ps;
        }).ToList();
    }
}
