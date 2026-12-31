// Data model. Module and field names follow Unity's C# ParticleSystem API so a
// Unity-side exporter can map onto them directly. Angles are stored in degrees
// (what the Inspector shows); colours are sRGB-encoded 0..1.

export const CURVE_MODES = ['Constant', 'Curve', 'TwoConstants', 'TwoCurves'] as const;
export const GRADIENT_MODES = ['Color', 'Gradient', 'TwoColors', 'TwoGradients', 'RandomColor'] as const;
export const SHAPE_TYPES = ['Sphere', 'Hemisphere', 'Cone', 'Box', 'Circle', 'Donut', 'SingleSidedEdge', 'Rectangle', 'Mesh', 'MeshRenderer', 'SkinnedMeshRenderer', 'Sprite', 'SpriteRenderer'] as const;
/** What a node without a particle system can show, for others to emit from. */
export const SPRITE_MESH_TYPES = ['FullRect', 'Tight'] as const;
export const PLAYBACKS = ['Clip', 'Animator'] as const;
export const MOTIONS = ['Clip', 'BlendTree'] as const;
export const SOURCE_KINDS = ['None', 'MeshRenderer', 'SkinnedMeshRenderer', 'SpriteRenderer', 'SpriteMask'] as const;
export const MASK_INTERACTIONS = ['None', 'VisibleInsideMask', 'VisibleOutsideMask'] as const;
export const MESH_SHAPE_TYPES = ['Vertex', 'Edge', 'Triangle'] as const;
export const CLIP_CHANNELS = ['Red', 'Green', 'Blue', 'Alpha'] as const;
export const TRIGGER_SHAPES = ['Sphere', 'Box', 'Capsule'] as const;
export const FIELD_SHAPES = ['Sphere', 'Hemisphere', 'Cylinder', 'Box'] as const;
/** How places along an arc or an edge follow each other. */
export const SPREAD_MODES = ['Random', 'Loop', 'PingPong', 'BurstSpread'] as const;
export const ALIGNMENTS = ['View', 'World', 'Local', 'Facing', 'Velocity'] as const;
export const MESH_DISTRIBUTIONS = ['UniformRandom', 'NonUniformRandom'] as const;
export const RENDER_MODES = ['Billboard', 'Stretch', 'HorizontalBillboard', 'VerticalBillboard', 'Mesh', 'None'] as const;
export const SORT_MODES = ['None', 'Distance', 'OldestInFront', 'YoungestInFront', 'Depth'] as const;
export const BLEND_MODES = ['Alpha', 'Premultiply', 'Additive', 'Multiply'] as const;
export const COLOR_MODES = ['Multiply', 'Additive', 'Subtractive', 'Overlay', 'Color', 'Difference'] as const;

export const SHADERS = ['Universal Render Pipeline/Particles/Unlit', 'Universal Render Pipeline/Particles/Simple Lit', 'Universal Render Pipeline/Particles/Lit', 'PixelFX/Sprite'] as const;

/** What a vertex can carry, by the names of ParticleSystemVertexStream, and how many numbers each takes. */
export const VERTEX_STREAMS = {
  Position: 0, Normal: 0, Tangent: 0, Color: 0, UV: 2, UV2: 2, UV3: 2, UV4: 2, AnimBlend: 1, AnimFrame: 1, Center: 3, VertexID: 1, SizeX: 1, SizeXY: 2, SizeXYZ: 3, Rotation: 1, Rotation3D: 3, Velocity: 3, Speed: 1,
  AgePercent: 1, InvStartLifetime: 1, StableRandomX: 1, StableRandomXY: 2, StableRandomXYZ: 3, StableRandomXYZW: 4, Custom1X: 1, Custom1XY: 2, Custom1XYZ: 3, Custom1XYZW: 4, Custom2X: 1, Custom2XY: 2, Custom2XYZ: 3, Custom2XYZW: 4,
  RotationSpeed: 1, RotationSpeed3D: 3, VaryingRandomX: 1, VaryingRandomXY: 2, VaryingRandomXYZ: 3, VaryingRandomXYZW: 4, NoiseSumX: 1, NoiseSumXY: 2, NoiseSumXYZ: 3, NoiseImpulseX: 1, NoiseImpulseXY: 2, NoiseImpulseXYZ: 3,
  MeshIndex: 1, ParticleIndex: 1, ColorPackedAsTwoFloats: 2, MeshAxisOfRotation: 3, NextTrailCenter: 3, PreviousTrailCenter: 3, PercentageAlongTrail: 1, TrailWidth: 1,
} as const;
export type VertexStream = keyof typeof VERTEX_STREAMS;
/** These say nothing about a particle. */
export const TRAIL_STREAMS: readonly VertexStream[] = ['NextTrailCenter', 'PreviousTrailCenter', 'PercentageAlongTrail', 'TrailWidth'];
export const DEFAULT_STREAMS: VertexStream[] = ['Position', 'Normal', 'Color', 'UV'];
export const CUSTOM_MODES = ['Disabled', 'Vector', 'Color'] as const;

export const NOISE_QUALITIES = ['Low', 'Medium', 'High'] as const;
export const TRAIL_TEXTURE_MODES = ['Stretch', 'Tile', 'DistributePerSegment', 'RepeatPerSegment', 'Static'] as const;
export const RING_BUFFER_MODES = ['Disabled', 'PauseUntilReplaced', 'LoopUntilReplaced'] as const;
export const STOP_ACTIONS = ['None', 'Disable', 'Destroy', 'Callback'] as const;
export const SUB_EMITTER_TYPES = ['Birth', 'Collision', 'Death'] as const;
export const SCALING_MODES = ['Hierarchy', 'Local', 'Shape'] as const;

export type CurveMode = (typeof CURVE_MODES)[number];
export type GradientMode = (typeof GRADIENT_MODES)[number];
export type ShapeType = (typeof SHAPE_TYPES)[number];

export type NoiseQuality = (typeof NOISE_QUALITIES)[number];
export type SimSpace = 'Local' | 'World';

/** Speeds that a curve or gradient is spread over. */
export interface Range { min: number; max: number }
export interface Vec3 { x: number; y: number; z: number }
export interface Color { r: number; g: number; b: number; a: number }

export interface Keyframe {
  time: number;
  value: number;
  /** null means a stepped (infinite) tangent. */
  inTangent: number | null;
  outTangent: number | null;
  /** 0 none, 1 in, 2 out, 3 both (UnityEngine.WeightedMode). */
  weightedMode: number;
  inWeight: number;
  outWeight: number;
}

/** Single-value modes read the "Max" member, as Unity does. */
export interface MinMaxCurve {
  mode: CurveMode;
  constantMin: number;
  constantMax: number;
  curveMultiplier: number;
  curveMin: Keyframe[];
  curveMax: Keyframe[];
}

export interface Gradient {
  mode: 'Blend' | 'Fixed';
  colorKeys: { r: number; g: number; b: number; time: number }[];
  alphaKeys: { alpha: number; time: number }[];
}

export interface MinMaxGradient {
  mode: GradientMode;
  colorMin: Color;
  colorMax: Color;
  gradientMin: Gradient;
  gradientMax: Gradient;
}

export interface Burst {
  time: number;
  count: MinMaxCurve;
  /** 0 = infinite, as in Unity. */
  cycleCount: number;
  repeatInterval: number;
  probability: number;
}

/** One value of a material with a shader of the effect's own. */
export interface MaterialProperty {
  name: string;
  /** One number, or four for a colour or vector, as Unity keeps them; tiling and offset for a texture. */
  value: number[];
  texture: string;
  /** The texture holds numbers: "sRGB (Color Texture)" is off. */
  linear: boolean;
}

export interface MaterialConfig {
  /** One of SHADERS or the name of a shader in the effect. */
  shader: string;
  /** Of a shader from the effect, where they differ from what the shader starts with. */
  properties: MaterialProperty[];
  /** Shader keywords that are on besides those that the properties switch. */
  keywords: string[];
  surfaceType: 'Opaque' | 'Transparent';
  blendingMode: (typeof BLEND_MODES)[number];
  renderFace: 'Front' | 'Back' | 'Both';
  alphaClipping: boolean;
  threshold: number;
  colorMode: (typeof COLOR_MODES)[number];
  /** "builtin:<name>", "pixelfx:<category>/<name>" or a data: URL. Empty = white. */
  baseMap: string;
  baseColor: Color;
  emission: boolean;
  emissionMap: string;
  emissionColor: Color;
  emissionIntensity: number;
  flipbookBlending: boolean;
  /** Lit and Simple Lit; Distortion needs one as well. */
  normalMap: string;
  normalScale: number;
  /** Lit: metallic in red and smoothness in alpha, instead of `metallic`. Simple Lit: colour of the highlight and smoothness. */
  specularMap: string;
  metallic: number;
  smoothness: number;
  /** Simple Lit only. */
  specularColor: Color;
  specularHighlights: boolean;
  /** Lit only: highlights stay as bright where the surface is see-through. */
  preserveSpecular: boolean;
  /** Fades out near opaque things: from invisible at `near` in front of them to whole at `far`. */
  softParticles: boolean;
  softNear: number;
  softFar: number;
  cameraFading: boolean;
  cameraNear: number;
  cameraFar: number;
  distortion: boolean;
  distortionStrength: number;
  distortionBlend: number;
  /** PixelFX/Sprite only: degrees, and brightness (0..8). That shader ignores everything but these, baseMap and baseColor. */
  hueShift: number;
  intensity: number;
  /** Sorting Priority in the material Inspector, -50..50: added to the render queue. */
  queueOffset: number;
}

/** A node of the effect: a GameObject, with a particle system on it unless `particles` is false. */
/** Four numbers per particle for shaders. */
export interface CustomDataStream { customMode: (typeof CUSTOM_MODES)[number]; /** How many of the curves count. */ components: number; x: MinMaxCurve; y: MinMaxCurve; z: MinMaxCurve; w: MinMaxCurve; color: MinMaxGradient }

export interface ParticleSystemConfig {
  name: string;
  /** Where it was in Unity, by which recordings find it: every name from the top down and which it is of the siblings of that name. '' if it did not come from there. */
  path: string;
  /** Levels below the top; see hierarchy.ts. */
  depth: number;
  particles: boolean;
  active: boolean;
  /** Relative to the parent. */
  transform: { position: Vec3; rotation: Vec3; scale: Vec3; /** The rotation as Unity keeps it, which angles only come close to (0.02° next to 90°). It holds as long as `rotation` is still `of`. */ exact?: { of: Vec3; turn: { x: number; y: number; z: number; w: number } } };
  /** What a node without a particle system shows. */
  source: SourceConfig;
  main: {
    duration: number;
    loop: boolean;
    prewarm: boolean;
    startDelay: MinMaxCurve;
    startLifetime: MinMaxCurve;
    startSpeed: MinMaxCurve;
    /** With startSize3D this is x. */
    startSize: MinMaxCurve;
    startSize3D: boolean;
    startSizeY: MinMaxCurve;
    startSizeZ: MinMaxCurve;
    /** With startRotation3D this is z. */
    startRotation: MinMaxCurve;
    startRotation3D: boolean;
    startRotationX: MinMaxCurve;
    startRotationY: MinMaxCurve;
    flipRotation: number;
    startColor: MinMaxGradient;
    gravityModifier: MinMaxCurve;
    simulationSpace: 'Local' | 'World';
    simulationSpeed: number;
    scalingMode: (typeof SCALING_MODES)[number];
    maxParticles: number;
    ringBufferMode: (typeof RING_BUFFER_MODES)[number];
    /** Share of the lifetime that LoopUntilReplaced repeats. */
    ringBufferLoop: Range;
    /** Only matter to a running game, so they are only exported. */
    stopAction: (typeof STOP_ACTIONS)[number];
    useUnscaledTime: boolean;
    useAutoRandomSeed: boolean;
    randomSeed: number;
  };
  emission: { enabled: boolean; rateOverTime: MinMaxCurve; rateOverDistance: MinMaxCurve; bursts: Burst[] };
  shape: {
    enabled: boolean;
    shapeType: ShapeType;
    angle: number;
    radius: number;
    radiusThickness: number;
    arc: number;
    arcMode: (typeof SPREAD_MODES)[number];
    arcSpread: number;
    arcSpeed: MinMaxCurve;
    donutRadius: number;
    /** Of a SingleSidedEdge. */
    radiusMode: (typeof SPREAD_MODES)[number];
    radiusSpread: number;
    radiusSpeed: MinMaxCurve;
    alignToDirection: boolean;
    length: number;
    coneEmitFrom: 'Base' | 'Volume';
    boxEmitFrom: 'Volume' | 'Shell' | 'Edge';
    mesh: string;
    /** Name of the node whose renderer it emits from: the first one that has the right kind. */
    source: string;
    /** Which skinned mesh of the model; any other name stands for the first. */
    sourceMesh: string;
    sprite: string;
    spritePixelsPerUnit: number;
    /** Share of the picture's width and height, from the bottom left. */
    spritePivot: { x: number; y: number };
    spriteMeshType: (typeof SPRITE_MESH_TYPES)[number];
    /** Only from one submesh. */
    useMeshMaterialIndex: boolean;
    meshMaterialIndex: number;
    /** Colours of the vertices, or else of the renderer's material. */
    useMeshColors: boolean;
    meshShapeType: (typeof MESH_SHAPE_TYPES)[number];
    /** Vertices at random or one after the other. */
    meshSpawnMode: 'Random' | 'Loop' | 'PingPong';
    normalOffset: number;
    /** Colours the particles by where they are born; as baseMap, empty for none. */
    texture: string;
    textureClipChannel: (typeof CLIP_CHANNELS)[number];
    textureClipThreshold: number;
    textureColorAffectsParticles: boolean;
    textureAlphaAffectsParticles: boolean;
    textureBilinearFiltering: boolean;
    position: Vec3;
    rotation: Vec3;
    scale: Vec3;
    randomDirectionAmount: number;
    sphericalDirectionAmount: number;
    randomPositionAmount: number;
  };
  velocityOverLifetime: {
    enabled: boolean; x: MinMaxCurve; y: MinMaxCurve; z: MinMaxCurve; space: SimSpace;
    orbitalX: MinMaxCurve; orbitalY: MinMaxCurve; orbitalZ: MinMaxCurve; orbitalOffsetX: MinMaxCurve; orbitalOffsetY: MinMaxCurve; orbitalOffsetZ: MinMaxCurve;
    radial: MinMaxCurve; speedModifier: MinMaxCurve;
  };
  /** With separateAxes, `limit` is x. */
  limitVelocityOverLifetime: {
    enabled: boolean; separateAxes: boolean; limit: MinMaxCurve; limitY: MinMaxCurve; limitZ: MinMaxCurve; space: SimSpace; dampen: number;
    drag: MinMaxCurve; multiplyDragByParticleSize: boolean; multiplyDragByParticleVelocity: boolean;
  };
  inheritVelocity: { enabled: boolean; mode: 'Initial' | 'Current'; curve: MinMaxCurve };
  lifetimeByEmitterSpeed: { enabled: boolean; curve: MinMaxCurve; range: Range };
  forceOverLifetime: { enabled: boolean; x: MinMaxCurve; y: MinMaxCurve; z: MinMaxCurve; space: SimSpace; randomized: boolean };
  colorOverLifetime: { enabled: boolean; color: MinMaxGradient };
  colorBySpeed: { enabled: boolean; color: MinMaxGradient; range: Range };
  /** With separateAxes, `size` is x. */
  sizeOverLifetime: { enabled: boolean; size: MinMaxCurve; separateAxes: boolean; y: MinMaxCurve; z: MinMaxCurve };
  sizeBySpeed: { enabled: boolean; size: MinMaxCurve; separateAxes: boolean; y: MinMaxCurve; z: MinMaxCurve; range: Range };
  rotationOverLifetime: { enabled: boolean; z: MinMaxCurve; separateAxes: boolean; x: MinMaxCurve; y: MinMaxCurve };
  rotationBySpeed: { enabled: boolean; z: MinMaxCurve; separateAxes: boolean; x: MinMaxCurve; y: MinMaxCurve; range: Range };
  /** With separateAxes, `strength` and `remap` are x. */
  noise: {
    enabled: boolean; separateAxes: boolean; strength: MinMaxCurve; strengthY: MinMaxCurve; strengthZ: MinMaxCurve;
    frequency: number; scrollSpeed: MinMaxCurve; damping: boolean; octaveCount: number; octaveMultiplier: number; octaveScale: number; quality: NoiseQuality;
    remapEnabled: boolean; remap: MinMaxCurve; remapY: MinMaxCurve; remapZ: MinMaxCurve;
    positionAmount: MinMaxCurve; rotationAmount: MinMaxCurve; sizeAmount: MinMaxCurve;
  };
  /** The fields are in the space of the whole effect, and only act on this system. */
  externalForces: { enabled: boolean; multiplier: number; fields: ForceField[] };
  /** The planes are in the space of the whole effect; a particle bounces off the side that y points to. */
  collision: {
    enabled: boolean; planes: Plane[]; dampen: MinMaxCurve; bounce: MinMaxCurve; lifetimeLoss: MinMaxCurve; minKillSpeed: number; maxKillSpeed: number; radiusScale: number;
  };
  /** The colliders are in the space of the whole effect. */
  trigger: { enabled: boolean; colliders: TriggerCollider[]; inside: 'Ignore' | 'Kill'; outside: 'Ignore' | 'Kill'; enter: 'Ignore' | 'Kill'; exit: 'Ignore' | 'Kill'; radiusScale: number };
  trails: {
    enabled: boolean; mode: 'Particles' | 'Ribbon'; ratio: number; lifetime: MinMaxCurve; minVertexDistance: number; worldSpace: boolean; dieWithParticles: boolean;
    ribbonCount: number; attachRibbonsToTransform: boolean; textureMode: (typeof TRAIL_TEXTURE_MODES)[number]; textureScale: { x: number; y: number };
    sizeAffectsWidth: boolean; sizeAffectsLifetime: boolean; inheritParticleColor: boolean; colorOverLifetime: MinMaxGradient; widthOverTrail: MinMaxCurve; colorOverTrail: MinMaxGradient;
  };
  subEmitters: { enabled: boolean; items: SubEmitter[] };
  customData: { enabled: boolean; custom1: CustomDataStream; custom2: CustomDataStream };
  textureSheetAnimation: {
    enabled: boolean;
    /** Unity's Mode: a picture cut into even tiles, or sprites of any size. All of these have to be on one picture, as in Unity. */
    sheetMode: 'Grid' | 'Sprites'; spriteSheet: string; pixelsPerUnit: number; sprites: SheetSprite[];
    numTilesX: number;
    numTilesY: number;
    animation: 'WholeSheet' | 'SingleRow';
    rowMode: 'Custom' | 'Random';
    rowIndex: number;
    timeMode: 'Lifetime' | 'Speed' | 'FPS';
    fps: number;
    speedRange: Range;
    /** Normalised 0..1 across the sheet (or the row). */
    frameOverTime: MinMaxCurve;
    startFrame: MinMaxCurve;
    cycleCount: number;
  };
  renderer: {
    enabled: boolean;
    renderMode: (typeof RENDER_MODES)[number];
    /** "builtin:<name>", see meshes.ts. */
    mesh: string;
    /** Up to three more, of which every particle gets one. */
    moreMeshes: string[];
    meshDistribution: (typeof MESH_DISTRIBUTIONS)[number];
    /** How likely each of the meshes is with NonUniformRandom. */
    meshWeightings: number[];
    /** Of the camera, for stretched billboards. Only Unity moves its camera while an effect plays. */
    cameraVelocityScale: number;
    velocityScale: number;
    lengthScale: number;
    sortMode: (typeof SORT_MODES)[number];
    sortingLayer: string;
    sortingOrder: number;
    sortingFudge: number;
    maskInteraction: (typeof MASK_INTERACTIONS)[number];
    alignment: (typeof ALIGNMENTS)[number];
    allowRoll: boolean;
    /** In sizes of the particle. */
    /** 1: billboards are lit as if flat, 0: as if round. */
    normalDirection: number;
    pivot: Vec3;
    /** Share of the particles with a mirrored texture, along x and y; z only matters to meshes. */
    flip: Vec3;
    minParticleSize: number;
    maxParticleSize: number;
    material: MaterialConfig;
    /** Custom Vertex Streams: which ones, in this order. */
    /** "Enable Mesh GPU Instancing". Only shaders made for it notice. */
    enableGPUInstancing: boolean;
    /** Turns the colours of the particles from sRGB to linear numbers before a shader gets them. */
    applyActiveColorSpace: boolean;
    customStreams: boolean;
    vertexStreams: VertexStream[];
    /** The same for the trails. */
    customTrailStreams: boolean;
    trailVertexStreams: VertexStream[];
    trailMaterial: MaterialConfig;
  };
}

export interface SourceConfig {
  kind: (typeof SOURCE_KINDS)[number];
  /** Particles are born on it even if it cannot be seen. */
  visible: boolean;
  /** Of a MeshRenderer. */
  mesh: string; color: Color; baseMap: string;
  /** Of a SpriteRenderer. */
  sprite: string; meshType: (typeof SPRITE_MESH_TYPES)[number]; pixelsPerUnit: number; pivot: { x: number; y: number }; flipX: boolean; flipY: boolean; sortingLayer: string; sortingOrder: number;
  maskInteraction: (typeof MASK_INTERACTIONS)[number];
  /** Of a SpriteMask, along with sprite, meshType, pixelsPerUnit and pivot: it only counts for what is sorted after the back and up to the front. */
  alphaCutoff: number; customRange: boolean; frontLayer: string; frontOrder: number; backLayer: string; backOrder: number;
  /** Of a SkinnedMeshRenderer: a reference to a whole model, with the clip that plays; '' for the first. */
  model: string; clip: string; clipSpeed: number; clipOffset: number; clipLoop: boolean;
  /** One clip, or states that lead from one to the next. The first one starts. */
  playback: (typeof PLAYBACKS)[number]; states: AnimatorState[];
  /** 0..100 by the name of the blend shape, for those that no clip moves. */
  shapeWeights: { name: string; weight: number }[];
}
/** One state of an Animator Controller, with its way out. `next` is the name of another state, '' to stay. Times to leave and to enter are in rounds of the clip. */
export interface AnimatorState {
  name: string; motion: (typeof MOTIONS)[number]; clip: string; loop: boolean; speed: number;
  /** Of a 1D blend tree: the value of its parameter, and what plays where. */
  blend: number; motions: { clip: string; threshold: number }[];
  next: string; exitTime: number; duration: number; fixedDuration: boolean; offset: number;
}
/** `target` is the name of a system below this one: the first with that name. It only emits what particles of this one make it emit. */
export interface SubEmitter {
  target: string; type: (typeof SUB_EMITTER_TYPES)[number]; probability: number;
  inheritColor: boolean; inheritSize: boolean; inheritRotation: boolean; inheritLifetime: boolean; inheritDuration: boolean;
}
/** Unity's primitives: a unit sphere or box, or a capsule 2 high and 1 wide, times the scale. */
export interface TriggerCollider { shape: (typeof TRIGGER_SHAPES)[number]; position: Vec3; rotation: Vec3; scale: Vec3 }
/** A ParticleSystemForceField, without a vector field. */
export interface ForceField {
  position: Vec3; rotation: Vec3; shape: (typeof FIELD_SHAPES)[number]; startRange: number; endRange: number; length: number;
  directionX: MinMaxCurve; directionY: MinMaxCurve; directionZ: MinMaxCurve; gravity: MinMaxCurve; gravityFocus: number; rotationSpeed: MinMaxCurve; rotationAttraction: MinMaxCurve;
  drag: MinMaxCurve; multiplyDragByParticleSize: boolean; multiplyDragByParticleVelocity: boolean;
}
export interface Plane { position: Vec3; rotation: Vec3 }

/** A part of a picture, in pixels from its bottom left, as Unity's Sprite Editor has it. The pivot is a share of the part. */
export interface SheetSprite { name: string; x: number; y: number; width: number; height: number; pivot: { x: number; y: number } }

export const FILE_VERSION = 10;
export interface EffectFile {
  format: 'unity-particle-web';
  version: number;
  name: string;
  /** From back to front, as in the project's Tags and Layers. */
  sortingLayers: string[];
  systems: ParticleSystemConfig[];
  /** Unity .shader files that the materials use, and the files that those include. */
  shaders: ShaderFile[];
}
export interface ShaderFile {
  /** What the file calls the shader; for an included file, its own name. */ name: string; source: string;
  /** Why there is no source: made in Shader Graph, or Unity has none to give. */ kind?: 'graph' | 'none';
  /** Files that this one includes and that did not come along, as the exporter for Unity saw it: not in the project, one of Unity's own, or not to be read. */ lost?: { path: string; why: 'missing' | 'unity' | 'unreadable' }[];
}
