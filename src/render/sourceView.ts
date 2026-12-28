import * as THREE from 'three';
import { invert, type Mat3 } from '../core/math';
import { getMesh, type MeshData } from '../core/meshes';
import { getModel, type Look } from '../core/model';
import type { ParticleSim } from '../core/simulation';
import { modelPose, posed, spriteMesh } from '../core/surface';
import type { ParticleSystemConfig, Vec3 } from '../core/types';
import { sceneUniforms } from './scenePass';
import { syncStencil } from './spriteMasks';
import { getTexture } from './textures';

// In Unity's axes up to the last moment, like the particles.
const vertexShader = /* glsl */ `
uniform mat3 uMatrix, uNormalMatrix; uniform vec3 uAt; out vec2 vUv; out vec3 vNormal;
void main() {
  vUv = uv; vNormal = uNormalMatrix * normal; vec3 p = uMatrix * position + uAt;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.xy, -p.z, 1.0);
}`;
/** URP's Simple Lit without highlights, or a sprite. */
const fragmentShader = /* glsl */ `
uniform sampler2D uMap; uniform vec4 uColor; uniform bool uSprite; uniform vec3 uLightDir, uLightColor, uAmbient; in vec2 vUv; in vec3 vNormal; out vec4 fragColor;
void main() {
  vec4 c = texture(uMap, vUv) * uColor;
  fragColor = uSprite ? c : vec4(c.rgb * (uAmbient + uLightColor * clamp(dot(normalize(vNormal), uLightDir), 0.0, 1.0)), 1.0);
}`;
type Part = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial[]>;
const NONE: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1], ZERO = { x: 0, y: 0, z: 0 };

/** Draws what a node without a particle system shows: a mesh, a sprite or a model in its pose. */
export class SourceView {
  readonly object = new THREE.Group();
  private parts: Part[] = [];
  private shown: MeshData[] = [];

  constructor(private cfg: ParticleSystemConfig, private sim: ParticleSim) {}

  private show(list: { mesh: MeshData; looks: Look[] }[], sprite: boolean) {
    if (list.length !== this.shown.length || list.some((p, i) => p.mesh !== this.shown[i])) {
      this.dispose();
      this.shown = list.map(p => p.mesh);
      this.parts = this.shown.map((m, k) => {
        const g = new THREE.BufferGeometry(), index: number[] = [];
        for (const [name, size, values] of [['position', 3, m.positions], ['normal', 3, m.normals], ['uv', 2, m.uvs]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(values), size));
        // Unity's front faces are clockwise.
        for (let i = 0; i < m.triangles.length; i += 3) index.push(m.triangles[i], m.triangles[i + 2], m.triangles[i + 1]);
        g.setIndex(index);
        const starts = m.groups ?? [0];
        starts.forEach((s, i) => g.addGroup(s * 3, (starts[i + 1] ?? index.length / 3) * 3 - s * 3, Math.min(i, list[k].looks.length - 1)));
        const place = { uMatrix: { value: new THREE.Matrix3() }, uNormalMatrix: { value: new THREE.Matrix3() }, uAt: { value: new THREE.Vector3() } };
        const part: Part = new THREE.Mesh(g, list[k].looks.map(() => new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3, vertexShader, fragmentShader, toneMapped: false, transparent: sprite, depthWrite: !sprite, blending: sprite ? THREE.NormalBlending : THREE.NoBlending, side: sprite ? THREE.DoubleSide : THREE.FrontSide,
          uniforms: { ...place, uMap: { value: null }, uColor: { value: new THREE.Vector4() }, uSprite: { value: sprite }, ...sceneUniforms },
        })));
        part.frustumCulled = false;
        this.object.add(part);
        return part;
      });
    }
    list.forEach(({ looks }, i) => looks.forEach(({ color: c, map }, k) => {
      const u = this.parts[i].material[k].uniforms, linear = new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace);
      u.uMap.value = getTexture(map); u.uColor.value.set(linear.r, linear.g, linear.b, c.a);
    }));
  }
  private put(i: number, m: Mat3, at: Vec3, turned = invert(m)) {
    const { material } = this.parts[i], u = material[0].uniforms, [a, b, c, d, e, f, g, h, k] = m;
    u.uMatrix.value.set(...m); u.uAt.value.set(at.x, at.y, at.z);
    u.uNormalMatrix.value.set(turned[0], turned[3], turned[6], turned[1], turned[4], turned[7], turned[2], turned[5], turned[8]);
    // A mirrored object still shows its outside.
    for (const x of material) if (!x.transparent) x.side = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g) < 0 ? THREE.BackSide : THREE.FrontSide;
  }

  /** `inside` of masks, outside, or null for no matter. */
  update(order: number, inside: boolean | null = null) {
    const s = this.cfg.source, place = this.sim.place;
    this.object.visible = !this.cfg.particles && s.kind !== 'None' && s.kind !== 'SpriteMask' && s.visible && place.active;
    if (!this.object.visible) return;
    if (s.kind === 'SkinnedMeshRenderer') {
      const model = getModel(s.model);
      this.show((model?.meshes ?? []).map(m => (s.baseMap ? { mesh: m.mesh, looks: m.looks.map(l => ({ ...l, map: s.baseMap })) } : m)), false);
      if (!model) return;
      const { nodes, weights } = modelPose(s, model, place, this.sim.time);
      model.meshes.forEach((part, i) => {
        if (!part.skin) return this.put(i, nodes[part.node].matrix, nodes[part.node].position);
        const { position, normal } = this.parts[i].geometry.attributes as Record<string, THREE.BufferAttribute>, at = posed(part, nodes, { position: ZERO }, NONE, weights[i]);
        for (let v = 0; v < position.count; v++) { const p = at(v); position.setXYZ(v, p[0], p[1], p[2]); normal.setXYZ(v, p[3], p[4], p[5]); }
        position.needsUpdate = normal.needsUpdate = true;
        if (!part.skin.bones.length) return this.put(i, nodes[part.node].matrix, nodes[part.node].position);
        // Measured: an uneven scale leaves these normals askew, unlike those of other objects.
        this.put(i, NONE, ZERO);
      });
      return;
    }
    const sprite = s.kind === 'SpriteRenderer';
    this.show([{ mesh: sprite ? spriteMesh(s.sprite, s.pixelsPerUnit, s.pivot, s.meshType) : getMesh(s.mesh), looks: [{ color: s.color, map: sprite ? s.sprite : s.baseMap }] }], sprite);
    const m = place.matrix, x = sprite && s.flipX ? -1 : 1, y = sprite && s.flipY ? -1 : 1;
    this.put(0, [m[0] * x, m[1] * y, m[2], m[3] * x, m[4] * y, m[5], m[6] * x, m[7] * y, m[8]], place.position);
    this.parts[0].renderOrder = order;
    for (const x of this.parts[0].material) syncStencil(x, sprite ? inside : null);
  }

  dispose() {
    for (const p of this.parts) { p.removeFromParent(); p.geometry.dispose(); for (const m of p.material) m.dispose(); }
    this.parts = []; this.shown = [];
  }
}
