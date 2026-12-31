using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

namespace ParticleWeb
{
    /// <summary>
    /// What all particles of some systems are like, step after step. Little endian, 4 bytes for each number. For every step and system:
    /// where the space of its particles is (position 3, rotation 4, lossy scale 3, matrix 9 by rows), middle of its bounds 3, active, number of particles, of extras, of trail points, of trails;
    /// 20 for each particle, see Add, the last of them which mesh it is + 1, or 0 if there is only one; 31 of extras for each, see Extras; where each trail ends; 9 for each point of the trails.
    /// </summary>
    class ParticleTape : IDisposable
    {
        public const int Version = 1;
        public readonly MemoryStream Data = new MemoryStream();
        readonly ParticleSystem[] systems; readonly Camera cam; readonly BinaryWriter to; readonly Mesh mesh = new Mesh { hideFlags = HideFlags.HideAndDontSave, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
        ParticleSystem.Particle[] list = new ParticleSystem.Particle[64];

        public ParticleTape(ParticleSystem[] systems, Camera cam) { this.systems = systems; this.cam = cam; to = new BinaryWriter(Data); }
        public void Dispose() { if (mesh) UnityEngine.Object.DestroyImmediate(mesh); }

        void Put(Vector3 v) { to.Write(v.x); to.Write(v.y); to.Write(v.z); }

        public void Add()
        {
            if (Data.Length > 1 << 30) throw new Exception("粒子資料太大，請縮短秒數，或取消「粒子資料」。");
            foreach (var p in systems) if (p) Add(p); else for (int i = 0; i < 27; i++) to.Write(0);
        }

        /// <summary>The node that the particles belong to: as in Unity, the renderer they are emitted from takes the place of the system.</summary>
        static Transform Home(ParticleSystem p)
        {
            var s = p.shape;
            if (!s.enabled) return p.transform;
            if (s.shapeType == ParticleSystemShapeType.MeshRenderer && s.meshRenderer) return s.meshRenderer.transform;
            if (s.shapeType == ParticleSystemShapeType.SpriteRenderer && s.spriteRenderer) return s.spriteRenderer.transform;
            if (s.shapeType == ParticleSystemShapeType.SkinnedMeshRenderer && s.skinnedMeshRenderer) return s.skinnedMeshRenderer.rootBone ? s.skinnedMeshRenderer.rootBone : s.skinnedMeshRenderer.transform;
            return p.transform;
        }

        void Add(ParticleSystem p)
        {
            var r = p.GetComponent<ParticleSystemRenderer>(); var t = Home(p); var m = t.localToWorldMatrix; var q = t.rotation; bool on = p.gameObject.activeInHierarchy;
            int n = on ? p.particleCount : 0;
            if (list.Length < n) list = new ParticleSystem.Particle[Mathf.NextPowerOfTwo(n)];
            if (n > 0) n = p.GetParticles(list);
            var extras = n > 0 ? Extras(p, r, n) : null;
            var ends = new List<int>(); var points = n > 0 && p.trails.enabled ? Trails(r, ends) : new List<float>();
            Put(t.position); to.Write(q.x); to.Write(q.y); to.Write(q.z); to.Write(q.w); Put(t.lossyScale);
            for (int i = 0; i < 3; i++) for (int k = 0; k < 3; k++) to.Write(m[i, k]);
            Put(r.bounds.center); to.Write(on ? 1 : 0); to.Write(n); to.Write(extras == null ? 0 : n); to.Write(points.Count / 9); to.Write(ends.Count);
            var over = p.velocityOverLifetime; bool changes = over.enabled, several = r.renderMode == ParticleSystemRenderMode.Mesh && r.meshCount > 1;
            for (int i = 0; i < n; i++)
            {
                var a = list[i]; Color32 c = a.GetCurrentColor(p);
                Put(a.position); Put(a.totalVelocity * (changes ? over.speedModifier.Evaluate(1 - a.remainingLifetime / a.startLifetime, 0.5f) : 1));
                Put(a.rotation3D); Put(a.axisOfRotation); Put(a.GetCurrentSize3D(p));
                to.Write(c.r | (uint)c.g << 8 | (uint)c.b << 16 | (uint)c.a << 24); to.Write(a.remainingLifetime); to.Write(a.startLifetime); to.Write(a.randomSeed); to.Write(several ? a.GetMeshIndex(p) + 1 : 0);
            }
            if (extras != null) foreach (var v in extras) to.Write(v);
            foreach (var e in ends) to.Write(e);
            foreach (var v in points) to.Write(v);
        }

        static readonly List<ParticleSystemVertexStream> Asked = new List<ParticleSystemVertexStream>
        {
            ParticleSystemVertexStream.Position, ParticleSystemVertexStream.StableRandomXYZW, ParticleSystemVertexStream.Custom1XYZW, ParticleSystemVertexStream.Custom2XYZW, ParticleSystemVertexStream.VaryingRandomXYZW,
            ParticleSystemVertexStream.NoiseSumXYZ, ParticleSystemVertexStream.AnimFrame, ParticleSystemVertexStream.NoiseImpulseXYZ, ParticleSystemVertexStream.AnimBlend, ParticleSystemVertexStream.RotationSpeed3D, ParticleSystemVertexStream.UV,
            ParticleSystemVertexStream.MeshAxisOfRotation,
        };

        /// <summary>
        /// What scripts cannot ask a particle for, out of the mesh that Unity draws: StableRandom 4, Custom1 4, Custom2 4, VaryingRandom 4, NoiseSum 3, AnimFrame, NoiseImpulse 3, AnimBlend, RotationSpeed 3, and
        /// one number that holds row of the sheet + 1024 * (mirrored along x + 2 along y), and the axis 3, which scripts get wrong unless it is a mesh.
        /// </summary>
        float[] Extras(ParticleSystem p, ParticleSystemRenderer r, int n)
        {
            var had = new List<ParticleSystemVertexStream>(); r.GetActiveVertexStreams(had);
            var trail = new List<ParticleSystemVertexStream>(); if (p.trails.enabled) r.GetActiveTrailVertexStreams(trail);
            bool cares = p.textureSheetAnimation.enabled || p.customData.enabled || r.flip != Vector3.zero || had.Concat(trail).Any(s => s >= ParticleSystemVertexStream.StableRandomX || s == ParticleSystemVertexStream.RotationSpeed || s == ParticleSystemVertexStream.RotationSpeed3D);
            if (!cares) return null;
            // With nothing to draw there would be no mesh to read from, and with several there is no telling which vertices belong to which particle.
            // The numbers do not depend on what is drawn, so if the particle's own mesh does not come out as expected, a square does as well.
            bool meshes = r.renderMode == ParticleSystemRenderMode.Mesh && r.mesh && r.meshCount == 1;
            return Extras(p, r, n, had, meshes) ?? (meshes ? Extras(p, r, n, had, false) : null);
        }

        float[] Extras(ParticleSystem p, ParticleSystemRenderer r, int n, List<ParticleSystemVertexStream> had, bool meshes)
        {
            var sort = r.sortMode; var mode = r.renderMode; bool named = Builder.NamesStreams(r);
            try
            {
                r.sortMode = ParticleSystemSortMode.None; if (!meshes && (mode == ParticleSystemRenderMode.None || mode == ParticleSystemRenderMode.Mesh)) r.renderMode = ParticleSystemRenderMode.Billboard; r.SetActiveVertexStreams(Asked);
                r.BakeMesh(mesh, cam, ParticleSystemBakeMeshOptions.BakePosition | ParticleSystemBakeMeshOptions.BakeRotationAndScale);
            }
            // Setting a list switches Custom Vertex Streams on, and then a mesh no longer brings its own tangents.
            finally { r.SetActiveVertexStreams(had); if (!named) Builder.NameStreams(r, false); r.sortMode = sort; r.renderMode = mode; }
            int each = meshes ? r.mesh.vertexCount : 4, drawn = Enumerable.Range(0, n).Count(i => list[i].remainingLifetime > 0);
            // One in its very last moment may still be drawn.
            bool whole = mesh.vertexCount == n * each;
            if (each == 0 || !whole && mesh.vertexCount != drawn * each) return null;
            var maps = new List<Vector4>[8];
            for (int k = 0; k < 8; k++) { maps[k] = new List<Vector4>(); mesh.GetUVs(k, maps[k]); if (maps[k].Count == 0 && k < 7) return null; }
            var sheet = p.textureSheetAnimation; int rows = sheet.enabled && sheet.mode == ParticleSystemAnimationMode.Grid ? sheet.numTilesY : 1;
            var all = new float[n * 31];
            for (int i = 0, at = 0; i < n; i++)
            {
                if (!whole && list[i].remainingLifetime <= 0) continue;
                int v = at++ * each;
                for (int k = 0; k < 27; k++) all[i * 31 + k] = maps[k >> 2][v][k & 3];
                float U(int j) => maps[6][v + j].w;
                float V(int j) => maps[7].Count > 0 ? maps[7][v + j].x : 0;
                float high = 0; for (int j = 0; j < each; j++) high += V(j) / each;
                int turned = each != 4 ? 0 : (U(2) < U(0) ? 1 : 0) + (V(2) > V(0) ? 2 : 0);
                all[i * 31 + 27] = Mathf.Clamp(Mathf.FloorToInt((1 - high) * rows), 0, rows - 1) + 1024 * turned;
                for (int k = 0; k < 3; k++) all[i * 31 + 28 + k] = mode == ParticleSystemRenderMode.Mesh && !meshes ? list[i].axisOfRotation[k] : maps[7].Count > 0 ? maps[7][v][k + 1] : 0;
            }
            return all;
        }

        /// <summary>The middle line of every trail: place 3, width, colour 4, u.</summary>
        List<float> Trails(ParticleSystemRenderer r, List<int> ends)
        {
            var points = new List<float>();
            r.BakeTrailsMesh(mesh, cam, ParticleSystemBakeMeshOptions.BakePosition | ParticleSystemBakeMeshOptions.BakeRotationAndScale);
            bool linear = QualitySettings.activeColorSpace == ColorSpace.Linear && Builder.ColorSpaceOf(r);
            var at = mesh.vertices; var uv = mesh.uv; var colors = mesh.colors; var tied = new bool[at.Length / 2 + 1];
            foreach (var tri in mesh.triangles.Select((v, i) => (v, i)).GroupBy(x => x.i / 3, x => x.v / 2)) tied[tri.Max()] = true;
            for (int i = 0; i + 1 < at.Length; i += 2)
            {
                // Without a triangle back to the point before, a new trail begins.
                if (i > 0 && !tied[i / 2]) ends.Add(i / 2);
                var c = i < colors.Length ? colors[i] : Color.white; if (linear) c = c.gamma; var p = (at[i] + at[i + 1]) / 2;
                points.AddRange(new[] { p.x, p.y, p.z, Vector3.Distance(at[i], at[i + 1]), c.r, c.g, c.b, c.a, uv[i].x });
            }
            if (points.Count > 0) ends.Add(points.Count / 9);
            return points;
        }
    }
}
