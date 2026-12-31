using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace ParticleWeb
{
    /// <summary>Settings to components, one to one.</summary>
    static class Builder
    {
        static T Parse<T>(string s) where T : struct { return (T)Enum.Parse(typeof(T), s); }
        static AnimationCurve Anim(Key[] keys)
        {
            return new AnimationCurve(keys.Select(k => new Keyframe(k.time, k.value, Tan(k.inTangent), Tan(k.outTangent), k.inWeight, k.outWeight) { weightedMode = (WeightedMode)k.weightedMode }).ToArray());
        }
        static float Tan(float v) { return v > 1e29f ? float.PositiveInfinity : v; }
        static ParticleSystem.MinMaxCurve Conv(Curve c, float scale = 1)
        {
            switch (c.mode)
            {
                case "Constant": return new ParticleSystem.MinMaxCurve(c.constantMax * scale);
                case "TwoConstants": return new ParticleSystem.MinMaxCurve(c.constantMin * scale, c.constantMax * scale);
                case "Curve": return new ParticleSystem.MinMaxCurve(c.curveMultiplier * scale, Anim(c.curveMax));
                default: return new ParticleSystem.MinMaxCurve(c.curveMultiplier * scale, Anim(c.curveMin), Anim(c.curveMax));
            }
        }
        /// <summary>Curves of one group have to be in the same mode: with mixed ones Unity ignores the module, or crashes.</summary>
        static ParticleSystem.MinMaxCurve[] Same(float scale, params Curve[] curves)
        {
            bool curved = curves.Any(c => c.mode == "Curve" || c.mode == "TwoCurves"), two = curves.Any(c => c.mode == "TwoConstants" || c.mode == "TwoCurves");
            return curves.Select(c =>
            {
                var r = Conv(c, scale);
                bool isTwo = c.mode == "TwoConstants" || c.mode == "TwoCurves";
                float lo = isTwo ? r.constantMin : r.constantMax, hi = r.constantMax;
                if (!curved) return two ? new ParticleSystem.MinMaxCurve(lo, hi) : r;
                if (c.mode == "Constant" || c.mode == "TwoConstants")
                    return two ? new ParticleSystem.MinMaxCurve(1, AnimationCurve.Constant(0, 1, lo), AnimationCurve.Constant(0, 1, hi)) : new ParticleSystem.MinMaxCurve(1, AnimationCurve.Constant(0, 1, hi));
                return two && !isTwo ? new ParticleSystem.MinMaxCurve(r.curveMultiplier, r.curveMax, r.curveMax) : r;
            }).ToArray();
        }
        static Vector2 Conv(Range r) { return new Vector2(r.min, r.max); }

        /// <summary>What came with version 4 of the file format.</summary>
        static void Motion(ParticleSystem ps, Sys s)
        {
            var m = ps.main;
            m.ringBufferMode = Parse<ParticleSystemRingBufferMode>(s.main.ringBufferMode); m.ringBufferLoopRange = Conv(s.main.ringBufferLoop);
            m.stopAction = Parse<ParticleSystemStopAction>(s.main.stopAction); m.useUnscaledTime = s.main.useUnscaledTime;
            var e = ps.emission; e.rateOverDistance = Conv(s.emission.rateOverDistance);

            // Curves go in before a module is switched on, for the same reason.
            var v = ps.velocityOverLifetime; var a = s.velocityOverLifetime;
            var c = Same(1, a.x, a.y, a.z); v.x = c[0]; v.y = c[1]; v.z = c[2];
            c = Same(1, a.orbitalX, a.orbitalY, a.orbitalZ); v.orbitalX = c[0]; v.orbitalY = c[1]; v.orbitalZ = c[2];
            c = Same(1, a.orbitalOffsetX, a.orbitalOffsetY, a.orbitalOffsetZ); v.orbitalOffsetX = c[0]; v.orbitalOffsetY = c[1]; v.orbitalOffsetZ = c[2];
            v.radial = Conv(a.radial); v.speedModifier = Conv(a.speedModifier); v.space = Parse<ParticleSystemSimulationSpace>(a.space); v.enabled = a.enabled;

            var l = ps.limitVelocityOverLifetime; var b = s.limitVelocityOverLifetime;
            l.separateAxes = b.separateAxes;
            if (b.separateAxes) { c = Same(1, b.limit, b.limitY, b.limitZ); l.limitX = c[0]; l.limitY = c[1]; l.limitZ = c[2]; } else l.limit = Conv(b.limit);
            l.space = Parse<ParticleSystemSimulationSpace>(b.space); l.dampen = b.dampen; l.drag = Conv(b.drag);
            l.multiplyDragByParticleSize = b.multiplyDragByParticleSize; l.multiplyDragByParticleVelocity = b.multiplyDragByParticleVelocity; l.enabled = b.enabled;

            var h = ps.inheritVelocity; h.mode = Parse<ParticleSystemInheritVelocityMode>(s.inheritVelocity.mode); h.curve = Conv(s.inheritVelocity.curve); h.enabled = s.inheritVelocity.enabled;
            var t = ps.lifetimeByEmitterSpeed; t.curve = Conv(s.lifetimeByEmitterSpeed.curve); t.range = Conv(s.lifetimeByEmitterSpeed.range); t.enabled = s.lifetimeByEmitterSpeed.enabled;

            var f = ps.forceOverLifetime; c = Same(1, s.forceOverLifetime.x, s.forceOverLifetime.y, s.forceOverLifetime.z);
            f.x = c[0]; f.y = c[1]; f.z = c[2]; f.space = Parse<ParticleSystemSimulationSpace>(s.forceOverLifetime.space); f.randomized = s.forceOverLifetime.randomized; f.enabled = s.forceOverLifetime.enabled;

            var col = ps.colorBySpeed; col.color = Conv(s.colorBySpeed.color); col.range = Conv(s.colorBySpeed.range); col.enabled = s.colorBySpeed.enabled;
            var z = ps.sizeBySpeed; z.separateAxes = s.sizeBySpeed.separateAxes; z.range = Conv(s.sizeBySpeed.range);
            if (z.separateAxes) { c = Same(1, s.sizeBySpeed.size, s.sizeBySpeed.y, s.sizeBySpeed.z); z.x = c[0]; z.y = c[1]; z.z = c[2]; } else z.size = Conv(s.sizeBySpeed.size);
            z.enabled = s.sizeBySpeed.enabled;
            var r = ps.rotationBySpeed; r.separateAxes = s.rotationBySpeed.separateAxes; r.range = Conv(s.rotationBySpeed.range);
            if (r.separateAxes) { c = Same(Mathf.Deg2Rad, s.rotationBySpeed.x, s.rotationBySpeed.y, s.rotationBySpeed.z); r.x = c[0]; r.y = c[1]; r.z = c[2]; } else r.z = Conv(s.rotationBySpeed.z, Mathf.Deg2Rad);
            r.enabled = s.rotationBySpeed.enabled;

            var n = ps.noise; var q = s.noise;
            n.separateAxes = q.separateAxes;
            if (q.separateAxes) { c = Same(1, q.strength, q.strengthY, q.strengthZ); n.strengthX = c[0]; n.strengthY = c[1]; n.strengthZ = c[2]; } else n.strength = Conv(q.strength);
            n.frequency = q.frequency; n.scrollSpeed = Conv(q.scrollSpeed); n.damping = q.damping; n.octaveCount = q.octaveCount; n.octaveMultiplier = q.octaveMultiplier; n.octaveScale = q.octaveScale;
            n.quality = Parse<ParticleSystemNoiseQuality>(q.quality); n.remapEnabled = q.remapEnabled;
            if (q.separateAxes) { c = Same(1, q.remap, q.remapY, q.remapZ); n.remapX = c[0]; n.remapY = c[1]; n.remapZ = c[2]; } else n.remap = Conv(q.remap);
            n.positionAmount = Conv(q.positionAmount); n.rotationAmount = Conv(q.rotationAmount); n.sizeAmount = Conv(q.sizeAmount); n.enabled = q.enabled;

            // Its fields are put into the scene by the importer.
            var ex = ps.externalForces; ex.multiplier = s.externalForces.multiplier; ex.influenceFilter = ParticleSystemGameObjectFilter.List; ex.enabled = s.externalForces.enabled;

            // The planes are put into the scene by the importer.
            var hit = ps.collision; var g = s.collision;
            hit.type = ParticleSystemCollisionType.Planes; hit.dampen = Conv(g.dampen); hit.bounce = Conv(g.bounce); hit.lifetimeLoss = Conv(g.lifetimeLoss);
            hit.minKillSpeed = g.minKillSpeed; hit.maxKillSpeed = g.maxKillSpeed; hit.radiusScale = g.radiusScale; hit.enabled = g.enabled;

            var over = ps.trigger; var o = s.trigger;
            over.inside = Parse<ParticleSystemOverlapAction>(o.inside); over.outside = Parse<ParticleSystemOverlapAction>(o.outside); over.enter = Parse<ParticleSystemOverlapAction>(o.enter); over.exit = Parse<ParticleSystemOverlapAction>(o.exit);
            over.radiusScale = o.radiusScale; over.enabled = o.enabled;

            var tr = ps.trails; var w = s.trails;
            tr.mode = Parse<ParticleSystemTrailMode>(w.mode == "Particles" ? "PerParticle" : w.mode); tr.ratio = w.ratio; tr.lifetime = Conv(w.lifetime); tr.minVertexDistance = w.minVertexDistance; tr.worldSpace = w.worldSpace; tr.dieWithParticles = w.dieWithParticles;
            tr.ribbonCount = w.ribbonCount; tr.attachRibbonsToTransform = w.attachRibbonsToTransform; tr.textureMode = Parse<ParticleSystemTrailTextureMode>(w.textureMode); tr.textureScale = w.textureScale;
            tr.sizeAffectsWidth = w.sizeAffectsWidth; tr.sizeAffectsLifetime = w.sizeAffectsLifetime; tr.inheritParticleColor = w.inheritParticleColor;
            tr.colorOverLifetime = Conv(w.colorOverLifetime); tr.widthOverTrail = Conv(w.widthOverTrail); tr.colorOverTrail = Conv(w.colorOverTrail); tr.enabled = w.enabled;

            var sheet = ps.textureSheetAnimation; sheet.speedRange = Conv(s.textureSheetAnimation.speedRange);
        }

        static Gradient Conv(Grad g)
        {
            var r = new Gradient { mode = Parse<GradientMode>(g.mode) };
            r.SetKeys(g.colorKeys.Select(k => new GradientColorKey(new Color(k.r, k.g, k.b), k.time)).ToArray(), g.alphaKeys.Select(k => new GradientAlphaKey(k.alpha, k.time)).ToArray());
            return r;
        }
        static ParticleSystem.MinMaxGradient Conv(MGrad g)
        {
            switch (g.mode)
            {
                case "Color": return new ParticleSystem.MinMaxGradient(g.colorMax);
                case "TwoColors": return new ParticleSystem.MinMaxGradient(g.colorMin, g.colorMax);
                case "TwoGradients": return new ParticleSystem.MinMaxGradient(Conv(g.gradientMin), Conv(g.gradientMax));
                default: return new ParticleSystem.MinMaxGradient(Conv(g.gradientMax)) { mode = Parse<ParticleSystemGradientMode>(g.mode) };
            }
        }

        /// <summary>A GameObject without a particle system.</summary>
        public static GameObject Empty(Sys s)
        {
            var go = new GameObject(s.name);
            Place(go, s);
            go.SetActive(s.active);
            return go;
        }

        static void Place(GameObject go, Sys s)
        {
            go.transform.localPosition = s.transform.position;
            var exact = s.transform.exact;
            if (exact != null && exact.of == s.transform.rotation && Quaternion.Dot(exact.turn, exact.turn) > 0.25f) go.transform.localRotation = exact.turn.normalized;
            else go.transform.localEulerAngles = s.transform.rotation;
            go.transform.localScale = s.transform.scale;
        }

        public static ParticleSystem System(Sys s, Material material, Material trailMaterial, List<string> warnings, Func<string, Texture2D> tex, Func<string, Mesh> meshes, Func<Sprite, Sprite> sprites, OutlineData[] outlines = null)
        {
            var go = new GameObject(s.name);
            Place(go, s);
            var ps = go.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);

            var m = ps.main;
            m.duration = s.main.duration; m.loop = s.main.loop; m.prewarm = s.main.prewarm; m.playOnAwake = true;
            // The Inspector turns Start Delay off with Prewarm; left on, Unity 6 emits nothing at all.
            m.startDelay = s.main.prewarm && s.main.loop ? new ParticleSystem.MinMaxCurve(0) : Conv(s.main.startDelay); m.startLifetime = Conv(s.main.startLifetime); m.startSpeed = Conv(s.main.startSpeed);
            m.startSize = Conv(s.main.startSize); m.startRotation = Conv(s.main.startRotation, Mathf.Deg2Rad); m.flipRotation = s.main.flipRotation;
            if (s.main.startSize3D) { m.startSize3D = true; var c = Same(1, s.main.startSize, s.main.startSizeY, s.main.startSizeZ); m.startSizeX = c[0]; m.startSizeY = c[1]; m.startSizeZ = c[2]; }
            if (s.main.startRotation3D) { m.startRotation3D = true; var c = Same(Mathf.Deg2Rad, s.main.startRotationX, s.main.startRotationY, s.main.startRotation); m.startRotationX = c[0]; m.startRotationY = c[1]; m.startRotationZ = c[2]; }
            m.startColor = Conv(s.main.startColor); m.gravityModifier = Conv(s.main.gravityModifier);
            m.simulationSpace = Parse<ParticleSystemSimulationSpace>(s.main.simulationSpace); m.simulationSpeed = s.main.simulationSpeed; m.scalingMode = Parse<ParticleSystemScalingMode>(s.main.scalingMode); m.maxParticles = s.main.maxParticles;
            ps.useAutoRandomSeed = s.main.useAutoRandomSeed;
            if (!s.main.useAutoRandomSeed) ps.randomSeed = s.main.randomSeed;

            var e = ps.emission;
            e.enabled = s.emission.enabled; e.rateOverTime = Conv(s.emission.rateOverTime);
            e.SetBursts(s.emission.bursts.Select(b => new ParticleSystem.Burst(b.time, Conv(b.count), b.cycleCount, b.repeatInterval) { probability = b.probability }).ToArray());

            var h = ps.shape; var sh = s.shape;
            h.enabled = sh.enabled;
            h.shapeType = sh.shapeType == "Cone" && sh.coneEmitFrom == "Volume" ? ParticleSystemShapeType.ConeVolume
                : sh.shapeType == "Box" && sh.boxEmitFrom != "Volume" ? Parse<ParticleSystemShapeType>("Box" + sh.boxEmitFrom) : Parse<ParticleSystemShapeType>(sh.shapeType);
            h.angle = sh.angle; h.radius = sh.radius; h.radiusThickness = sh.radiusThickness; h.arc = sh.arc; h.length = sh.length;
            h.donutRadius = sh.donutRadius; h.alignToDirection = sh.alignToDirection;
            h.arcMode = Parse<ParticleSystemShapeMultiModeValue>(sh.arcMode); h.arcSpread = sh.arcSpread; h.radiusMode = Parse<ParticleSystemShapeMultiModeValue>(sh.radiusMode); h.radiusSpread = sh.radiusSpread;
            // Files from before version 3 do not have these.
            if (!string.IsNullOrEmpty(sh.arcSpeed.mode)) { h.arcSpeed = Conv(sh.arcSpeed); h.radiusSpeed = Conv(sh.radiusSpeed); }
            h.position = sh.position; h.rotation = sh.rotation; h.scale = sh.scale;
            h.randomDirectionAmount = sh.randomDirectionAmount; h.sphericalDirectionAmount = sh.sphericalDirectionAmount; h.randomPositionAmount = sh.randomPositionAmount;

            if (sh.shapeType == "Mesh") h.mesh = GetMesh(sh.mesh, meshes);
            if (sh.shapeType == "Sprite" && !string.IsNullOrEmpty(sh.sprite)) h.sprite = sprites(Sources.NewSprite(tex(sh.sprite), sh.spritePixelsPerUnit, sh.spritePivot, sh.spriteMeshType == "Tight" ? outlines?.FirstOrDefault(o => o.@ref == sh.sprite) : null));
            // The renderers are connected by the importer.
            if (sh.shapeType == "Mesh" || sh.shapeType == "MeshRenderer" || sh.shapeType == "SkinnedMeshRenderer" || sh.shapeType.StartsWith("Sprite"))
            {
                h.meshShapeType = Parse<ParticleSystemMeshShapeType>(sh.meshShapeType); h.normalOffset = sh.normalOffset; h.useMeshColors = sh.useMeshColors; h.useMeshMaterialIndex = sh.useMeshMaterialIndex; h.meshMaterialIndex = sh.meshMaterialIndex;
                if (sh.meshShapeType == "Vertex") h.meshSpawnMode = Parse<ParticleSystemShapeMultiModeValue>(sh.meshSpawnMode);
            }
            if (sh.enabled && !string.IsNullOrEmpty(sh.texture))
            {
                h.texture = tex(sh.texture); h.textureClipChannel = Parse<ParticleSystemShapeTextureChannel>(sh.textureClipChannel); h.textureClipThreshold = sh.textureClipThreshold;
                h.textureColorAffectsParticles = sh.textureColorAffectsParticles; h.textureAlphaAffectsParticles = sh.textureAlphaAffectsParticles; h.textureBilinearFiltering = sh.textureBilinearFiltering;
            }

            var col = ps.colorOverLifetime; col.enabled = s.colorOverLifetime.enabled; col.color = Conv(s.colorOverLifetime.color);
            var size = ps.sizeOverLifetime; size.enabled = s.sizeOverLifetime.enabled; size.size = Conv(s.sizeOverLifetime.size);
            if (s.sizeOverLifetime.separateAxes) { size.separateAxes = true; var c = Same(1, s.sizeOverLifetime.size, s.sizeOverLifetime.y, s.sizeOverLifetime.z); size.x = c[0]; size.y = c[1]; size.z = c[2]; }
            var rot = ps.rotationOverLifetime; rot.enabled = s.rotationOverLifetime.enabled; rot.z = Conv(s.rotationOverLifetime.z, Mathf.Deg2Rad);
            if (s.rotationOverLifetime.separateAxes) { rot.separateAxes = true; var c = Same(Mathf.Deg2Rad, s.rotationOverLifetime.x, s.rotationOverLifetime.y, s.rotationOverLifetime.z); rot.x = c[0]; rot.y = c[1]; rot.z = c[2]; }

            var t = ps.textureSheetAnimation; var sheet = s.textureSheetAnimation;
            t.enabled = sheet.enabled; t.numTilesX = sheet.numTilesX; t.numTilesY = sheet.numTilesY;
            t.animation = Parse<ParticleSystemAnimationType>(sheet.animation); t.rowMode = Parse<ParticleSystemAnimationRowMode>(sheet.rowMode); t.rowIndex = sheet.rowIndex;
            t.timeMode = Parse<ParticleSystemAnimationTimeMode>(sheet.timeMode); t.fps = sheet.fps; t.frameOverTime = Conv(sheet.frameOverTime); t.startFrame = Conv(sheet.startFrame); t.cycleCount = sheet.cycleCount;
            if (sheet.sheetMode == "Sprites") t.mode = ParticleSystemAnimationMode.Sprites;
            if (SpritesOf(s))
            {
                var sheetTexture = tex(sheet.spriteSheet);
                foreach (var p in sheet.sprites)
                {
                    // Unity refuses what is not on the picture.
                    float width = Mathf.Min(p.width, sheetTexture.width - p.x), height = Mathf.Min(p.height, sheetTexture.height - p.y);
                    if (width < p.width || height < p.height) warnings.Add(s.name + "：Sprite「" + p.name + "」超出圖片範圍，" + (width < 1 || height < 1 ? "已略過。" : "已裁掉超出的部分。"));
                    if (width >= 1 && height >= 1) t.AddSprite(sprites(Sources.NewSprite(sheetTexture, sheet.pixelsPerUnit, p.pivot, null, new Rect(p.x, p.y, width, height))));
                }
            }

            // Files from before version 4 have none of it.
            if (!string.IsNullOrEmpty(s.emission.rateOverDistance?.mode)) Motion(ps, s);

            var r = go.GetComponent<ParticleSystemRenderer>();
            r.enabled = s.renderer.enabled;
            r.renderMode = Parse<ParticleSystemRenderMode>(s.renderer.renderMode);
            if (s.renderer.renderMode == "Mesh")
            {
                var more = s.renderer.moreMeshes ?? new string[0]; int n = more.Length + 1;
                if (n == 1) r.mesh = GetMesh(s.renderer.mesh, meshes);
                else
                {
                    r.SetMeshes(new[] { s.renderer.mesh }.Concat(more).Select(m => GetMesh(m, meshes)).ToArray(), n);
                    r.meshDistribution = Parse<ParticleSystemMeshDistribution>(s.renderer.meshDistribution);
                    if (s.renderer.meshWeightings != null && s.renderer.meshWeightings.Length >= n) r.SetMeshWeightings(s.renderer.meshWeightings, n);
                }
            }
            r.cameraVelocityScale = s.renderer.cameraVelocityScale;
            if (Enum.TryParse(s.renderer.sortMode, out ParticleSystemSortMode sort)) r.sortMode = sort;
            else { r.sortMode = ParticleSystemSortMode.Distance; warnings.Add(s.name + "：這個 Unity 版本沒有 Sort Mode「" + s.renderer.sortMode + "」，改用 By Distance。"); }
            r.velocityScale = s.renderer.velocityScale; r.lengthScale = s.renderer.lengthScale; r.minParticleSize = s.renderer.minParticleSize; r.maxParticleSize = s.renderer.maxParticleSize;
            r.alignment = Parse<ParticleSystemRenderSpace>(s.renderer.alignment); r.allowRoll = s.renderer.allowRoll; r.pivot = s.renderer.pivot; r.normalDirection = s.renderer.normalDirection; r.enableGPUInstancing = s.renderer.enableGPUInstancing; r.flip = s.renderer.flip;
            ColorSpaceOf(r, s.renderer.applyActiveColorSpace);
            r.sortingOrder = s.renderer.sortingOrder; r.sortingFudge = s.renderer.sortingFudge; r.maskInteraction = Parse<SpriteMaskInteraction>(s.renderer.maskInteraction);
            if (SortingLayer.layers.Any(l => l.name == s.renderer.sortingLayer)) r.sortingLayerName = s.renderer.sortingLayer;
            else warnings.Add(s.name + "：專案沒有 Sorting Layer「" + s.renderer.sortingLayer + "」，改用 Default。請在 Project Settings > Tags and Layers 建立後重新匯入。");
            r.sharedMaterial = material;
            if (trailMaterial)
            {
                r.trailMaterial = trailMaterial;
                var trails = ps.trails;
                trails.generateLightingData = Lit(s.renderer.trailMaterial) || !string.IsNullOrEmpty(s.renderer.trailMaterial.normalMap);
            }
            // Files from before version 7 have none.
            if (!string.IsNullOrEmpty(s.customData?.custom1?.customMode)) Custom(ps, s.customData);
            var streams = Own(s.renderer.material) ? s.renderer.vertexStreams != null ? s.renderer.vertexStreams.Select(Parse<ParticleSystemVertexStream>).ToList() : null : Streams(s.renderer.material);
            if (streams != null) r.SetActiveVertexStreams(streams);
            // The list stays when it is switched off, and so do scripts and exports see it.
            if (Own(s.renderer.material) && !s.renderer.customStreams) NameStreams(r, false);
#if UNITY_6000_0_OR_NEWER
            if (Own(s.renderer.trailMaterial) && s.renderer.trailVertexStreams != null)
            {
                r.SetActiveTrailVertexStreams(s.renderer.trailVertexStreams.Select(Parse<ParticleSystemVertexStream>).ToList());
                if (!s.renderer.customTrailStreams) NameStreams(r, false, true);
            }
#else
            if (s.renderer.customTrailStreams) Debug.LogWarning(s.name + ": Custom Trail Vertex Streams are only imported in Unity 6.");
#endif
            go.SetActive(s.active);
            return ps;
        }

        /// <summary>Whether Texture Sheet Animation goes through sprites instead of tiles.</summary>
        public static bool SpritesOf(Sys s) { var t = s.textureSheetAnimation; return t != null && t.enabled && t.sheetMode == "Sprites" && !string.IsNullOrEmpty(t.spriteSheet) && t.sprites != null && t.sprites.Length > 0; }
        /// <summary>Marks a reference to a texture that is imported as a normal map, or without sRGB.</summary>
        public const string Normal = "normal|", Data = "data|";

        /// <summary>What the material needs beyond the renderer's defaults, in the order in which URP's shaders read them.</summary>
        static List<ParticleSystemVertexStream> Streams(Mat m)
        {
            bool lit = Lit(m), bumped = (lit || m.distortion) && !string.IsNullOrEmpty(m.normalMap);
            if (!m.flipbookBlending && !lit && !bumped) return null;
            var all = new List<ParticleSystemVertexStream> { ParticleSystemVertexStream.Position };
            if (lit || bumped) all.Add(ParticleSystemVertexStream.Normal);
            all.Add(ParticleSystemVertexStream.Color); all.Add(ParticleSystemVertexStream.UV);
            if (m.flipbookBlending) { all.Add(ParticleSystemVertexStream.UV2); all.Add(ParticleSystemVertexStream.AnimBlend); }
            if (bumped) all.Add(ParticleSystemVertexStream.Tangent);
            return all;
        }

        public static Collider Collider(ColliderData d, string name)
        {
            var go = new GameObject(name);
            go.transform.localPosition = d.position; go.transform.localEulerAngles = d.rotation; go.transform.localScale = d.scale;
            Collider c;
            if (d.shape == "Box") c = go.AddComponent<BoxCollider>();
            else if (d.shape == "Capsule") { var k = go.AddComponent<CapsuleCollider>(); k.radius = 0.5f; k.height = 2; c = k; }
            else c = go.AddComponent<SphereCollider>();
            // Only the particles are to notice it.
            c.isTrigger = true;
            return c;
        }

        public static ParticleSystemForceField Field(FieldData d, string name)
        {
            var f = new GameObject(name).AddComponent<ParticleSystemForceField>();
            f.transform.localPosition = d.position; f.transform.localEulerAngles = d.rotation;
            f.shape = Parse<ParticleSystemForceFieldShape>(d.shape); f.startRange = d.startRange; f.endRange = d.endRange; f.length = d.length; f.gravityFocus = d.gravityFocus;
            f.directionX = Conv(d.directionX); f.directionY = Conv(d.directionY); f.directionZ = Conv(d.directionZ); f.gravity = Conv(d.gravity); f.rotationSpeed = Conv(d.rotationSpeed); f.rotationAttraction = Conv(d.rotationAttraction);
            f.drag = Conv(d.drag); f.multiplyDragByParticleSize = d.multiplyDragByParticleSize; f.multiplyDragByParticleVelocity = d.multiplyDragByParticleVelocity;
            return f;
        }

        public static Mesh NewMesh(MeshData d)
        {
            var m = new Mesh { name = d.name, vertices = Vectors(d.positions), normals = Vectors(d.normals), uv = Enumerable.Range(0, d.uvs.Length / 2).Select(i => new Vector2(d.uvs[i * 2], d.uvs[i * 2 + 1])).ToArray() };
            if (d.positions.Length / 3 > 65535) m.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            if (d.groups != null && d.groups.Length > 1)
            {
                m.subMeshCount = d.groups.Length;
                for (int i = 0; i < d.groups.Length; i++) { int from = d.groups[i] * 3, to = i + 1 < d.groups.Length ? d.groups[i + 1] * 3 : d.triangles.Length; m.SetTriangles(d.triangles.Skip(from).Take(to - from).ToArray(), i); }
            }
            else m.triangles = d.triangles;
            // Bytes, as imported models have them: of colours in floats particles read the first bytes as if they were these.
            if (d.colors != null && d.colors.Length == d.positions.Length / 3 * 4) m.colors32 = Enumerable.Range(0, d.colors.Length / 4).Select(i => (Color32)new Color(d.colors[i * 4], d.colors[i * 4 + 1], d.colors[i * 4 + 2], d.colors[i * 4 + 3])).ToArray();
            m.RecalculateBounds();
            var more = new[] { d.uvs2, d.uvs3, d.uvs4 };
            for (int k = 0; k < 3; k++) if (more[k]?.Length == d.positions.Length / 3 * 2) { var from = more[k]; m.SetUVs(k + 1, Enumerable.Range(0, from.Length / 2).Select(i => new Vector2(from[i * 2], from[i * 2 + 1])).ToArray()); }
            if (d.tangents?.Length == d.positions.Length / 3 * 4) m.tangents = Enumerable.Range(0, d.tangents.Length / 4).Select(i => new Vector4(d.tangents[i * 4], d.tangents[i * 4 + 1], d.tangents[i * 4 + 2], d.tangents[i * 4 + 3])).ToArray();
            return m;
        }
        internal static Vector3[] Vectors(float[] v) { return Enumerable.Range(0, v.Length / 3).Select(i => new Vector3(v[i * 3], v[i * 3 + 1], v[i * 3 + 2])).ToArray(); }

        internal static Mesh GetMesh(string reference, Func<string, Mesh> meshes)
        {
            if (reference != null && !reference.StartsWith("builtin:")) return meshes(reference);
            string name = (reference ?? "").Replace("builtin:", "");
            return Resources.GetBuiltinResource<Mesh>((name == "Cube" || name == "Quad" ? name : "New-" + name) + ".fbx");
        }

        /// <summary>Neither URP's particle shaders nor PixelFX: the shader comes with the effect.</summary>
        public static bool Own(Mat m) { return !m.shader.StartsWith("Universal Render Pipeline/Particles/") && m.shader != "PixelFX/Sprite"; }
        public static bool Lit(Mat m) { return !Own(m) && m.shader.EndsWith("Lit"); }
        /// <summary>How the texture of a property is to be read: as a normal map, as numbers or as colours.</summary>
        public static string Kind(Prop p, Shader shader)
        {
            int i = shader ? shader.FindPropertyIndex(p.name) : -1;
            if (i >= 0 && shader.GetPropertyType(i) == ShaderPropertyType.Texture && (shader.GetPropertyTextureDefaultName(i) == "bump" || (shader.GetPropertyFlags(i) & ShaderPropertyFlags.Normal) != 0)) return Normal;
            return p.linear ? Data : "";
        }
        static Material OwnMaterial(Mat m, Shader shader, Func<string, Texture> tex)
        {
            var mat = new Material(shader);
            foreach (var p in m.properties ?? new Prop[0])
            {
                int i = shader.FindPropertyIndex(p.name);
                if (i < 0 || p.value == null || p.value.Length == 0) continue;
                float At(int k) { return k < p.value.Length ? p.value[k] : k == 3 ? 1 : 0; }
                switch (shader.GetPropertyType(i))
                {
                    case ShaderPropertyType.Color: mat.SetColor(p.name, new Color(At(0), At(1), At(2), At(3))); break;
                    case ShaderPropertyType.Vector: mat.SetVector(p.name, new Vector4(At(0), At(1), At(2), At(3))); break;
                    case ShaderPropertyType.Texture:
                        if (!string.IsNullOrEmpty(p.texture)) mat.SetTexture(p.name, tex(Kind(p, shader) + p.texture));
                        if (p.value.Length == 4) { mat.SetTextureScale(p.name, new Vector2(p.value[0], p.value[1])); mat.SetTextureOffset(p.name, new Vector2(p.value[2], p.value[3])); }
                        break;
                    case ShaderPropertyType.Int: mat.SetInteger(p.name, Mathf.RoundToInt(p.value[0])); break;
                    default: mat.SetFloat(p.name, p.value[0]); break;
                }
            }
            // Switches the keywords of [Toggle] and [KeywordEnum], as clicking them in the Inspector would.
            MaterialEditor.ApplyMaterialPropertyDrawers(mat);
            // Those that no property switches.
            foreach (var k in m.keywords ?? new string[0]) mat.EnableKeyword(k);
            if (m.queueOffset != 0) mat.renderQueue = Mathf.Clamp(shader.renderQueue + m.queueOffset, 0, 5000);
            return mat;
        }
        static void Custom(ParticleSystem ps, CustomMod c)
        {
            var d = ps.customData;
            foreach (var (which, s) in new[] { (ParticleSystemCustomData.Custom1, c.custom1), (ParticleSystemCustomData.Custom2, c.custom2) })
            {
                var mode = Parse<ParticleSystemCustomDataMode>(s.customMode);
                d.SetMode(which, mode);
                if (mode == ParticleSystemCustomDataMode.Color) d.SetColor(which, Conv(s.color));
                if (mode != ParticleSystemCustomDataMode.Vector) continue;
                d.SetVectorComponentCount(which, s.components);
                var all = new[] { s.x, s.y, s.z, s.w };
                for (int i = 0; i < s.components; i++) d.SetVector(which, i, Conv(all[i]));
            }
            d.enabled = c.enabled;
        }

        public static Material Material(Mat m, Func<string, Texture> tex, Func<string, Shader> shaders = null)
        {
            if (Own(m)) return OwnMaterial(m, shaders(m.shader), tex);
            var mat = new Material(Shader.Find(m.shader));
            if (m.shader == "PixelFX/Sprite")
            {
                mat.mainTexture = tex(m.baseMap);
                mat.SetColor("_Color", m.baseColor);
                mat.SetFloat("_Intensity", m.intensity);
                mat.SetFloat("_HueShift", m.hueShift);
                return mat;
            }
            mat.SetFloat("_Surface", m.surfaceType == "Transparent" ? 1 : 0);
            mat.SetFloat("_Blend", Array.IndexOf(new[] { "Alpha", "Premultiply", "Additive", "Multiply" }, m.blendingMode));
            bool lit = Lit(m), simple = m.shader.EndsWith("Simple Lit");
            mat.SetFloat("_BlendModePreserveSpecular", lit && !simple && m.preserveSpecular ? 1 : 0);
            mat.SetFloat("_Cull", m.renderFace == "Front" ? 2 : m.renderFace == "Back" ? 1 : 0);
            mat.SetFloat("_AlphaClip", m.alphaClipping ? 1 : 0);
            mat.SetFloat("_Cutoff", m.threshold);
            mat.SetFloat("_QueueOffset", Mathf.Clamp(m.queueOffset, -50, 50));
            mat.SetFloat("_ColorMode", Array.IndexOf(new[] { "Multiply", "Additive", "Subtractive", "Overlay", "Color", "Difference" }, m.colorMode));
            mat.SetFloat("_FlipbookBlending", m.flipbookBlending ? 1 : 0);
            mat.SetTexture("_BaseMap", tex(m.baseMap));
            mat.SetColor("_BaseColor", m.baseColor);
            // An HDR colour property is stored linear-scaled: the sRGB colour times 2^intensity in linear space
            var e = m.emissionColor.linear * Mathf.Pow(2, m.emissionIntensity);
            mat.SetColor("_EmissionColor", m.emission ? e : Color.black);
            mat.SetTexture("_EmissionMap", tex(m.emissionMap));
            mat.globalIlluminationFlags = m.emission ? MaterialGlobalIlluminationFlags.BakedEmissive : MaterialGlobalIlluminationFlags.EmissiveIsBlack;
            if ((lit || m.distortion) && !string.IsNullOrEmpty(m.normalMap)) mat.SetTexture("_BumpMap", tex(Normal + m.normalMap));
            if (lit)
            {
                mat.SetFloat("_BumpScale", m.normalScale); mat.SetFloat("_Smoothness", m.smoothness);
                if (!string.IsNullOrEmpty(m.specularMap)) mat.SetTexture(simple ? "_SpecGlossMap" : "_MetallicGlossMap", tex(Data + m.specularMap));
                if (simple) { mat.SetColor("_SpecColor", m.specularColor); mat.SetFloat("_SpecularHighlights", m.specularHighlights ? 0 : 1); /* URP's choices are "Specular", then "None" */ }
                else mat.SetFloat("_Metallic", m.metallic);
            }
            // Only for transparent surfaces, as in URP's Inspector.
            bool clear = m.surfaceType == "Transparent";
            mat.SetFloat("_SoftParticlesEnabled", clear && m.softParticles ? 1 : 0); mat.SetFloat("_SoftParticlesNearFadeDistance", m.softNear); mat.SetFloat("_SoftParticlesFarFadeDistance", m.softFar);
            mat.SetFloat("_CameraFadingEnabled", clear && m.cameraFading ? 1 : 0); mat.SetFloat("_CameraNearFadeDistance", m.cameraNear); mat.SetFloat("_CameraFarFadeDistance", m.cameraFar);
            mat.SetFloat("_DistortionEnabled", clear && m.distortion ? 1 : 0); mat.SetFloat("_DistortionStrength", m.distortionStrength); mat.SetFloat("_DistortionBlend", m.distortionBlend);
            Validate(mat, simple, lit);
            return mat;
        }
        /// <summary>Whether Custom Vertex Streams is on. Scripts only get to know the list, which may be the usual one all the same.</summary>
        internal static bool NamesStreams(ParticleSystemRenderer r, bool trail = false)
        {
            using (var o = new SerializedObject(r)) { var p = o.FindProperty(trail ? "m_UseCustomTrailVertexStreams" : "m_UseCustomVertexStreams"); return p != null && p.boolValue; }
        }
        internal static void NameStreams(ParticleSystemRenderer r, bool on, bool trail = false)
        {
            using (var o = new SerializedObject(r)) { var p = o.FindProperty(trail ? "m_UseCustomTrailVertexStreams" : "m_UseCustomVertexStreams"); if (p == null || p.boolValue == on) return; p.boolValue = on; o.ApplyModifiedPropertiesWithoutUndo(); }
        }
        // Not every version of Unity lets scripts ask for it.
        const string Converts = "m_ApplyActiveColorSpace";
        /// <summary>Whether a renderer turns the colours of its particles into linear ones (Apply Active Color Space).</summary>
        internal static bool ColorSpaceOf(ParticleSystemRenderer r)
        {
            using (var o = new SerializedObject(r)) { var p = o.FindProperty(Converts); return p == null || p.boolValue; }
        }
        internal static void ColorSpaceOf(ParticleSystemRenderer r, bool on)
        {
            using (var o = new SerializedObject(r)) { var p = o.FindProperty(Converts); if (p == null || p.boolValue == on) return; p.boolValue = on; o.ApplyModifiedPropertiesWithoutUndo(); }
        }
        internal static void Validate(Material mat, bool simple, bool lit)
        {
            // URP's own inspector code derives the blend state and keywords, as picking the options by hand would
            var gui = AppDomain.CurrentDomain.GetAssemblies().Select(a => a.GetType("UnityEditor.Rendering.Universal.ShaderGUI." + (simple ? "ParticlesSimpleLitShader" : lit ? "ParticlesLitShader" : "ParticlesUnlitShader"))).First(t => t != null);
            gui.GetMethod("ValidateMaterial").Invoke(Activator.CreateInstance(gui, true), new object[] { mat });
        }
    }
}
