using System;
using UnityEngine;

namespace ParticleWeb
{
    // The file format: the field names of src/core/types.ts.
    [Serializable] public class EffectData { public string format; public int version; public string name; public string[] sortingLayers; public Sys[] systems; public Tex[] textures; public MeshData[] meshes; public ModelData[] models; public OutlineData[] outlines; public ShaderFile[] shaders; /* what is not the same on the web */ public string[] notes; }
    /// <summary>A .shader file by the name it gives itself, or a file it includes.</summary>
    /// <summary>`kind`: why there is no source, "graph" or "none". `lost`: files that it includes and that do not come along.</summary>
    [Serializable] public class ShaderFile { public string name, source, kind; public Lost[] lost; }
    /// <summary>`why`: "missing" in the project, "unity" for one of its own, or "unreadable".</summary>
    [Serializable] public class Lost { public string path, why; }
    /// <summary>One value of a material whose shader comes with the effect: one number, four, or tiling and offset of a texture.</summary>
    [Serializable] public class Prop { public string name, texture; public float[] value; public bool linear; }
    [Serializable] public class CustomStream { public string customMode = "Disabled"; public int components = 4; public Curve x, y, z, w; public MGrad color; }
    [Serializable] public class CustomMod { public bool enabled; public CustomStream custom1, custom2; }
    /// <summary>The geometry of a Tight sprite: two numbers for every point, in pixels from the bottom left.</summary>
    [Serializable] public class OutlineData { public string @ref; public float[] points; public int[] triangles; }
    /// <summary>Three numbers per vertex, two for uvs.</summary>
    [Serializable] public class MeshData { public string @ref, name; public float[] positions, normals, uvs, uvs2, uvs3, uvs4, tangents, colors; public int[] triangles; /* first triangle of each submesh */ public int[] groups; }
    /// <summary>A character. Without `whole` there is no more than its name.</summary>
    [Serializable] public class ModelData { public string @ref, name; public bool whole; public ModelNode[] nodes; public ModelPart[] meshes; public ClipData[] clips; }
    [Serializable] public class ModelNode { public string name; public int parent; public Vector3 t, s; public float[] r; }
    [Serializable] public class ModelPart { public string name; public int node; public MeshData mesh; public SkinData skin; public Box box; public Look[] looks; public ShapeData[] shapes; }
    /// <summary>A blend shape: how far it takes some of the vertices and their normals.</summary>
    [Serializable] public class ShapeData { public string name; public float weight; public int[] vertices; public float[] positions, normals; }
    [Serializable] public class ShapeWeight { public string name; public float weight; }
    [Serializable] public class Look { public Color color; public string map; }
    [Serializable] public class SkinData { public int[] bones, indices; public float[] bind, weights; public int root; }
    [Serializable] public class Box { public Vector3 center, half; }
    [Serializable] public class ClipData { public string name; public float length; public TrackData[] tracks; }
    [Serializable] public class TrackData { public int node, shape; public string path; public float[] times, values; }
    /// <summary>What a node without a particle system shows.</summary>
    [Serializable] public class Source
    {
        public string kind = "None", mesh, baseMap, sprite, sortingLayer = "Default", model, clip, meshType = "FullRect", playback = "Clip"; public State[] states; public ShapeWeight[] shapeWeights; public bool visible = true, flipX, flipY, clipLoop = true, customRange; public string maskInteraction = "None", frontLayer = "Default", backLayer = "Default"; public float alphaCutoff = 0.2f; public int frontOrder, backOrder; public Color color = Color.white;
        public float pixelsPerUnit = 100, clipSpeed = 1, clipOffset; public Vector2 pivot; public int sortingOrder;
    }
    [Serializable] public class MotionData { public string clip; public float threshold; }
    /// <summary>A state of the Animator Controller and the transition out of it.</summary>
    [Serializable] public class State { public string name, motion = "Clip", clip, next; public bool loop = true, fixedDuration = true; public float speed = 1, blend, exitTime = 0.75f, duration = 0.25f, offset; public MotionData[] motions; }
    /// <summary>ref is what the material's baseMap or emissionMap says; png is base64.</summary>
    [Serializable] public class Tex { public string @ref, name, png; public bool point; }
    [Serializable] public class Key { public float time, value, inTangent, outTangent, inWeight, outWeight; public int weightedMode; }
    [Serializable] public class Curve { public string mode; public float constantMin, constantMax, curveMultiplier; public Key[] curveMin, curveMax; }
    [Serializable] public class CKey { public float r, g, b, time; }
    [Serializable] public class AKey { public float alpha, time; }
    [Serializable] public class Grad { public string mode; public CKey[] colorKeys; public AKey[] alphaKeys; }
    [Serializable] public class MGrad { public string mode; public Color colorMin, colorMax; public Grad gradientMin, gradientMax; }
    [Serializable] public class Burst { public float time, repeatInterval, probability; public Curve count; public int cycleCount; }
    [Serializable] public class Tr { public Vector3 position, rotation, scale = Vector3.one; public Exact exact; }
    /// <summary>The rotation itself, which angles only come close to. It holds as long as the angles are still those that came with it.</summary>
    [Serializable] public class Exact { public Vector3 of; public Quaternion turn; }
    [Serializable] public class Main
    {
        public float duration, flipRotation, simulationSpeed; public bool loop, prewarm; public int maxParticles; public uint randomSeed; public bool useAutoRandomSeed; public string simulationSpace, scalingMode = "Local", ringBufferMode = "Disabled", stopAction = "None"; public Range ringBufferLoop; public bool useUnscaledTime;
        public Curve startDelay, startLifetime, startSpeed, startSize, startRotation, gravityModifier, startSizeY, startSizeZ, startRotationX, startRotationY; public bool startSize3D, startRotation3D; public MGrad startColor;
    }
    [Serializable] public class Emission { public bool enabled; public Curve rateOverTime, rateOverDistance; public Burst[] bursts; }
    [Serializable] public class Shape
    {
        public bool enabled; public string shapeType, coneEmitFrom, boxEmitFrom; public Vector3 position, rotation, scale;
        public string arcMode = "Random", radiusMode = "Random"; public float arcSpread, radiusSpread, donutRadius = 0.2f; public Curve arcSpeed, radiusSpeed; public bool alignToDirection;
        public float angle, radius, radiusThickness, arc, length, randomDirectionAmount, sphericalDirectionAmount, randomPositionAmount, normalOffset, textureClipThreshold;
        public string mesh, meshShapeType = "Vertex", meshSpawnMode = "Random", texture, textureClipChannel = "Alpha"; public bool textureColorAffectsParticles = true, textureAlphaAffectsParticles = true, textureBilinearFiltering;
        public string source, sourceMesh, sprite, spriteMeshType = "FullRect"; public float spritePixelsPerUnit = 100; public Vector2 spritePivot; public bool useMeshMaterialIndex, useMeshColors; public int meshMaterialIndex;
    }
    [Serializable] public class Range { public float min, max = 1; }
    [Serializable] public class VelocityMod { public bool enabled; public Curve x, y, z, orbitalX, orbitalY, orbitalZ, orbitalOffsetX, orbitalOffsetY, orbitalOffsetZ, radial, speedModifier; public string space = "Local"; }
    [Serializable] public class LimitMod { public bool enabled, separateAxes, multiplyDragByParticleSize = true, multiplyDragByParticleVelocity = true; public Curve limit, limitY, limitZ, drag; public string space = "Local"; public float dampen; }
    [Serializable] public class InheritMod { public bool enabled; public string mode = "Initial"; public Curve curve; }
    [Serializable] public class EmitterSpeedMod { public bool enabled; public Curve curve; public Range range; }
    [Serializable] public class ForceMod { public bool enabled, randomized; public Curve x, y, z; public string space = "Local"; }
    [Serializable] public class ColorSpeedMod { public bool enabled; public MGrad color; public Range range; }
    [Serializable] public class SizeSpeedMod { public bool enabled, separateAxes; public Curve size, y, z; public Range range; }
    [Serializable] public class RotSpeedMod { public bool enabled, separateAxes; public Curve z, x, y; public Range range; }
    [Serializable] public class NoiseMod
    {
        public bool enabled, separateAxes, damping = true, remapEnabled; public Curve strength, strengthY, strengthZ, scrollSpeed, remap, remapY, remapZ, positionAmount, rotationAmount, sizeAmount;
        public float frequency = 0.5f, octaveMultiplier = 0.5f, octaveScale = 2; public int octaveCount = 1; public string quality = "Medium";
    }
    [Serializable] public class FieldData
    {
        public Vector3 position, rotation; public string shape = "Sphere"; public float startRange, endRange = 1, length = 1, gravityFocus; public Curve directionX, directionY, directionZ, gravity, rotationSpeed, rotationAttraction, drag;
        public bool multiplyDragByParticleSize = true, multiplyDragByParticleVelocity = true;
    }
    [Serializable] public class ForcesMod { public bool enabled; public float multiplier = 1; public FieldData[] fields; }
    [Serializable] public class ColliderData { public string shape = "Sphere"; public Vector3 position, rotation, scale = Vector3.one; }
    [Serializable] public class TriggerMod { public bool enabled; public ColliderData[] colliders; public string inside = "Kill", outside = "Ignore", enter = "Ignore", exit = "Ignore"; public float radiusScale = 1; }
    [Serializable] public class PlaneData { public Vector3 position, rotation; }
    [Serializable] public class CollisionMod { public bool enabled; public PlaneData[] planes; public Curve dampen, bounce, lifetimeLoss; public float minKillSpeed, maxKillSpeed = 10000, radiusScale = 1; }
    [Serializable] public class TrailMod
    {
        public bool enabled, worldSpace, attachRibbonsToTransform, sizeAffectsLifetime, dieWithParticles = true, sizeAffectsWidth = true, inheritParticleColor = true; public string mode = "Particles", textureMode = "Stretch";
        public float ratio = 1, minVertexDistance = 0.2f; public int ribbonCount = 1; public Vector2 textureScale = Vector2.one; public Curve lifetime, widthOverTrail; public MGrad colorOverLifetime, colorOverTrail;
    }
    /// <summary>target names a system below this one.</summary>
    [Serializable] public class SubItem { public string target, type = "Birth"; public float probability = 1; public bool inheritColor, inheritSize, inheritRotation, inheritLifetime, inheritDuration; }
    [Serializable] public class SubMod { public bool enabled; public SubItem[] items; }
    [Serializable] public class ColorMod { public bool enabled; public MGrad color; }
    [Serializable] public class SizeMod { public bool enabled, separateAxes; public Curve size, y, z; }
    [Serializable] public class RotMod { public bool enabled, separateAxes; public Curve z, x, y; }
    /// <summary>A part of the sheet, in pixels from its bottom left.</summary>
    [Serializable] public class SheetSprite { public string name; public float x, y, width, height; public Vector2 pivot; }
    [Serializable] public class Sheet
    {
        public string sheetMode = "Grid", spriteSheet; public float pixelsPerUnit = 100; public SheetSprite[] sprites;
        public bool enabled; public int numTilesX, numTilesY, rowIndex, cycleCount; public string animation, rowMode, timeMode; public float fps; public Range speedRange; public Curve frameOverTime, startFrame;
    }
    [Serializable] public class Mat
    {
        public string shader, surfaceType, blendingMode, renderFace, colorMode, baseMap, emissionMap; public bool alphaClipping, emission, flipbookBlending, specularHighlights, preserveSpecular = true, softParticles, cameraFading, distortion;
        public string normalMap, specularMap; public float normalScale = 1, metallic, smoothness = 0.5f, softNear, softFar = 1, cameraNear = 1, cameraFar = 2, distortionStrength = 1, distortionBlend = 0.5f; public Color specularColor = Color.white;
        public float threshold, emissionIntensity, hueShift, intensity; public int queueOffset; public Color baseColor, emissionColor; public Prop[] properties; public string[] keywords;
    }
    [Serializable] public class Rend { public bool enabled, enableGPUInstancing = true, applyActiveColorSpace = true; public string renderMode, sortMode, mesh = "builtin:Cube", meshDistribution = "UniformRandom"; public string[] moreMeshes; public float[] meshWeightings; public float normalDirection = 1, cameraVelocityScale, velocityScale, lengthScale, minParticleSize, maxParticleSize; public int sortingOrder; public string sortingLayer = "Default"; public float sortingFudge; public string maskInteraction = "None"; public string alignment = "View"; public bool allowRoll = true; public Vector3 pivot, flip; public Mat material, trailMaterial; public bool customStreams, customTrailStreams; public string[] vertexStreams, trailVertexStreams; }
    [Serializable] public class Sys
    {
        public string name, path = ""; public int depth; public bool particles = true; public bool active; public Tr transform; public Source source; public Main main; public Emission emission; public Shape shape; public ColorMod colorOverLifetime;
        public VelocityMod velocityOverLifetime; public LimitMod limitVelocityOverLifetime; public InheritMod inheritVelocity; public EmitterSpeedMod lifetimeByEmitterSpeed; public ForceMod forceOverLifetime;
        public ColorSpeedMod colorBySpeed; public SizeSpeedMod sizeBySpeed; public RotSpeedMod rotationBySpeed; public NoiseMod noise; public ForcesMod externalForces; public CollisionMod collision; public TriggerMod trigger; public TrailMod trails; public SubMod subEmitters; public CustomMod customData;
        public SizeMod sizeOverLifetime; public RotMod rotationOverLifetime; public Sheet textureSheetAnimation; public Rend renderer;
    }
}
