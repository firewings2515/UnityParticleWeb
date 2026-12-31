import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ParticleSystemConfig, Vec3 } from '../core/types';
import type { ParticleSim } from '../core/simulation';
import { turnOf } from '../core/hierarchy';
import { onSurface } from '../core/surface';
import { quatEuler, rotate, toEuler } from '../core/math';
import { ScenePass, sceneUniforms, type AnyCamera } from './scenePass';

export type ToneMap = 'None' | 'ACES';

/** Final pass: optional tone mapping, then sRGB. */
export const outputMaterial = (scene: THREE.Texture) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false,
  uniforms: { tScene: { value: scene }, uAces: { value: false } },
  vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tScene; uniform bool uAces; in vec2 vUv; out vec4 fragColor;
    void main() {
      vec3 c = max(texture(tScene, vUv).rgb, 0.0);
      if (uAces) c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
      c = clamp(c, 0.0, 1.0);
      fragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
    }`,
});

/** Linear half-float scene buffer + final tone map / sRGB pass, like a Linear + HDR URP project. */
export class Viewport {
  readonly scene = new THREE.Scene();
  private perspective = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  private parallel = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  /** Half the height of the view, as in Unity. 0: not chosen yet. */
  private halfHeight = 0;
  private aspect = 1;
  private turn: THREE.Quaternion | null = null;
  private fixed: { width: number; height: number } | null = null;
  camera: AnyCamera = this.perspective;
  readonly renderer: THREE.WebGLRenderer;
  readonly grid = new THREE.GridHelper(20, 20, 0x777777, 0x555555);
  private controls: OrbitControls;
  private target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true });
  /** Collision planes, force fields and trigger colliders of the selected system. */
  private helpers = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthTest: false }));
  private gizmo = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x7fd6fd, transparent: true, opacity: 0.8, depthTest: false }));
  private pass = new ScenePass();
  /** Something to stand on, for what depends on the scene: soft particles, distortion. */
  readonly ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: sceneUniforms, vertexShader: 'out vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uLightDir, uLightColor, uAmbient; in vec2 at; out vec4 fragColor; void main() { vec2 k = floor(at); fragColor = vec4(mix(0.1, 0.2, mod(k.x + k.y, 2.0)) * (uAmbient + uLightColor * max(0.0, uLightDir.y)), 1.0); }',
  }));
  private screen = new THREE.Scene();
  private screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private output: THREE.ShaderMaterial;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    // The output shader encodes sRGB itself.
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    host.append(this.renderer.domElement);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).depthWrite = false;
    for (const g of [this.gizmo, this.helpers]) { g.renderOrder = 1e6; g.frustumCulled = false; }
    this.ground.visible = false;
    this.ground.position.y = -0.002;
    this.scene.add(this.grid, this.ground, this.gizmo, this.helpers);
    this.setBackground('#26282b');
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => {
      // Moving and zooming must not turn the camera, which they would when it looks straight down or is tilted.
      if ([0, 3, 6].includes((this.controls as unknown as { state: number }).state) || !this.turn) this.turn = this.camera.quaternion.clone();
      else this.camera.quaternion.copy(this.turn);
      // The wheel zooms an orthographic camera; here that is its Size.
      const z = this.parallel.zoom; if (z !== 1) { this.parallel.zoom = 1; this.size = this.halfHeight / z; }
    });
    this.resetCamera();

    this.output = outputMaterial(this.target.texture);
    this.screen.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.output));
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  resetCamera() {
    this.turn = null;
    this.camera.position.set(0, 2.4, 6.2);
    this.controls.target.set(0, 1.4, 0);
    this.controls.update();
    if (this.orthographic) this.size = this.framed();
  }

  /** The Size that shows as much as the perspective camera does at the point it turns around. */
  private framed() { return Math.tan(this.fov * Math.PI / 360) * this.camera.position.distanceTo(this.controls.target); }
  private project() {
    const p = this.perspective, o = this.parallel, h = this.halfHeight || 1;
    p.aspect = this.aspect;
    o.top = h; o.bottom = -h; o.right = h * this.aspect; o.left = -o.right;
    p.updateProjectionMatrix(); o.updateProjectionMatrix();
  }

  /** Draws this many pixels, whatever room there is on the page. Null: as many as fit. */
  set resolution(r: { width: number; height: number } | null) { this.fixed = r; this.resize(); }
  setClip(near: number, far: number) { for (const c of [this.perspective, this.parallel]) { c.near = near; c.far = far; } this.project(); }

  get orthographic() { return this.camera === this.parallel; }
  set orthographic(on: boolean) {
    if (on === this.orthographic) return;
    if (on) this.halfHeight ||= this.framed();
    const next = on ? this.parallel : this.perspective;
    next.position.copy(this.camera.position); next.quaternion.copy(this.camera.quaternion);
    this.camera = this.controls.object = next;
    this.project();
  }
  /** Unity's Orthographic Size. */
  get size() { return this.halfHeight || this.framed(); }
  set size(v: number) { this.halfHeight = Math.max(0.001, v); this.project(); }
  get fov() { return this.perspective.fov; }
  set fov(v: number) { this.perspective.fov = v; this.project(); }

  /** Position and Rotation as in Unity's Inspector. */
  get cameraPose() {
    const q = this.camera.quaternion, tidy = (v: number) => +v.toFixed(4) + 0, e = toEuler([-q.x, -q.y, q.z, q.w]);
    return { position: this.cameraPosition, rotation: { x: tidy(e.x), y: tidy(e.y), z: tidy(e.z) } };
  }
  set cameraPose({ position: p, rotation }: { position: Vec3; rotation: Vec3 }) {
    const q = quatEuler(rotation), far = this.camera.position.distanceTo(this.controls.target), f = rotate(q, { x: 0, y: 0, z: 1 });
    this.camera.position.set(p.x, p.y, -p.z);
    this.camera.quaternion.set(-q[0], -q[1], q[2], q[3]);
    this.camera.updateMatrixWorld();
    this.turn = this.camera.quaternion.clone();
    // Dragging goes on from here, around what is in front.
    this.controls.target.set(p.x + f.x * far, p.y + f.y * far, -p.z - f.z * far);
  }

  setBackground(hex: string) { this.scene.background = new THREE.Color(hex); }
  setToneMap(t: ToneMap) { this.output.uniforms.uAces.value = t === 'ACES'; }

  /** Camera position in Unity coordinates. */
  get cameraPosition(): Vec3 {
    const p = this.camera.position;
    return { x: p.x, y: p.y, z: -p.z };
  }

  /** Viewing direction in Unity coordinates. */
  get cameraForward(): Vec3 {
    const d = this.camera.getWorldDirection(new THREE.Vector3());
    return { x: d.x, y: d.y, z: -d.z };
  }

  get cameraUp(): Vec3 {
    const d = new THREE.Vector3(0, 1, 0).transformDirection(this.camera.matrixWorld);
    return { x: d.x, y: d.y, z: -d.z };
  }

  private resize() {
    const w = this.fixed?.width ?? Math.max(1, this.host.clientWidth), h = this.fixed?.height ?? Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(this.fixed ? 1 : Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, !this.fixed);
    if (this.fixed) this.renderer.domElement.style.width = this.renderer.domElement.style.height = '100%';
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(s.x, s.y);
    this.aspect = w / h;
    this.project();
  }

  /** `ghosts`: see ScenePass. */
  render(ghosts: readonly THREE.Object3D[] = []) {
    this.pass.render(this.renderer, this.scene, this.camera, this.target, ghosts);
    this.renderer.render(this.screen, this.screenCamera);
  }

  private showHelpers(cfg: ParticleSystemConfig | null) {
    this.helpers.visible = !!cfg?.particles && (cfg.collision.enabled || cfg.externalForces.enabled || cfg.trigger.enabled);
    if (!cfg || !this.helpers.visible) return;
    const pts: number[] = [], colors: number[] = [], P = Math.PI, C = Math.cos, S = Math.sin;
    const add = (at: { position: Vec3; rotation: Vec3 }, tint: number[], draw: (line: (a: number[], b: number[]) => void) => void) => {
      const q = quatEuler(at.rotation), put = ([x, y, z]: number[]) => { const p = rotate(q, { x, y, z }); pts.push(p.x + at.position.x, p.y + at.position.y, -p.z - at.position.z); colors.push(...tint); };
      draw((a, b) => { put(a); put(b); });
    };
    type Line = (a: number[], b: number[]) => void;
    const ring = (line: Line, f: (a: number) => number[], to = 2 * P) => { for (let i = 0; i < 40; i++) line(f(to * i / 40), f(to * (i + 1) / 40)); };
    const box = (line: Line, x: number, y: number, z: number) => { for (const a of [-1, 1]) for (const b of [-1, 1]) { line([-x, a * y, b * z], [x, a * y, b * z]); line([a * x, -y, b * z], [a * x, y, b * z]); line([a * x, b * y, -z], [a * x, b * y, z]); } };
    const ball = (line: Line, r: number, to = 2 * P) => { ring(line, a => [r * C(a), 0, r * S(a)]); ring(line, a => [r * C(a), r * S(a), 0], to); ring(line, a => [0, r * S(a), r * C(a)], to); };
    if (cfg.collision.enabled) for (const p of cfg.collision.planes) add(p, [0.6, 1, 0.5], line => {
      for (let i = -2; i <= 2; i++) { line([i / 2, 0, -1], [i / 2, 0, 1]); line([-1, 0, i / 2], [1, 0, i / 2]); }
      line([0, 0, 0], [0, 0.6, 0]); line([0, 0.6, 0], [0.08, 0.45, 0]); line([0, 0.6, 0], [-0.08, 0.45, 0]);
    });
    if (cfg.externalForces.enabled) for (const f of cfg.externalForces.fields) add(f, [1, 0.75, 0.3], line => {
      for (const r of [f.startRange, f.endRange]) if (r > 0) {
        if (f.shape === 'Box') box(line, r, r, r);
        else if (f.shape === 'Cylinder') for (const y of [-f.length / 2, f.length / 2]) { ring(line, a => [r * C(a), y, r * S(a)]); if (y > 0) for (let i = 0; i < 4; i++) line([r * C(i * P / 2), -y, r * S(i * P / 2)], [r * C(i * P / 2), y, r * S(i * P / 2)]); }
        else ball(line, r, f.shape === 'Sphere' ? 2 * P : P);
      }
    });
    if (cfg.trigger.enabled) for (const c of cfg.trigger.colliders) add(c, [1, 0.5, 0.9], line => {
      const x = Math.abs(c.scale.x), y = Math.abs(c.scale.y), z = Math.abs(c.scale.z);
      if (c.shape === 'Box') box(line, x / 2, y / 2, z / 2);
      else if (c.shape === 'Sphere') ball(line, Math.max(x, y, z) / 2);
      else {
        const r = Math.max(x, z) / 2, e = Math.max(0, y - r);
        for (const k of [-1, 1]) { ring(line, a => [r * C(a), k * e, r * S(a)]); ring(line, a => [r * C(a), k * (e + r * S(a)), 0], P); ring(line, a => [0, k * (e + r * S(a)), r * C(a)], P); line([k * r, -e, 0], [k * r, e, 0]); line([0, -e, k * r], [0, e, k * r]); }
      }
    });
    this.helpers.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.helpers.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }

  /** Emitter shape wireframe for the selected system. */
  showShape(cfg: ParticleSystemConfig | null, sim?: ParticleSim) {
    this.showHelpers(cfg);
    this.gizmo.visible = !!cfg && !!sim && cfg.particles && sim.place.active && cfg.shape.enabled;
    if (!cfg || !sim || !this.gizmo.visible) return;
    const { matrix: m, position: p, shape: k } = sim.toWorld, s = cfg.shape, pts: number[] = [], P = Math.PI;
    const line = (a: number[], b: number[]) => pts.push(...a, ...b);
    const ring = (f: (a: number) => number[], from = 0, to = 2 * P) => {
      for (let i = 0; i < 48; i++) line(f(from + (to - from) * i / 48), f(from + (to - from) * (i + 1) / 48));
    };
    const R = s.radius, C = Math.cos, S = Math.sin, arc = s.arc * P / 180;
    if (s.shapeType === 'Sphere' || s.shapeType === 'Hemisphere') {
      const end = s.shapeType === 'Sphere' ? 2 * P : P;
      ring((a) => [R * C(a), R * S(a), 0]);
      ring((a) => [R * C(a), 0, R * S(a)], 0, end);
      ring((a) => [0, R * C(a), R * S(a)], 0, end);
    } else if (s.shapeType === 'Cone') {
      const h = s.coneEmitFrom === 'Volume' ? s.length : Math.max(1, R), T = R + h * Math.tan(Math.min(s.angle, 85) * P / 180);
      ring((a) => [R * C(a), R * S(a), 0], 0, arc);
      ring((a) => [T * C(a), T * S(a), h], 0, arc);
      for (let i = 0; i < 4; i++) { const a = arc * i / 4; line([R * C(a), R * S(a), 0], [T * C(a), T * S(a), h]); }
    } else if (s.shapeType === 'Circle') ring((a) => [R * C(a), R * S(a), 0], 0, arc);
    else if (s.shapeType === 'Donut') {
      const T = s.donutRadius;
      for (const k of [-T, T]) ring((a) => [(R + k) * C(a), (R + k) * S(a), 0], 0, arc);
      for (let i = 0; i < 4; i++) { const a = arc * i / 4; ring((b) => [(R + T * C(b)) * C(a), (R + T * C(b)) * S(a), T * S(b)]); }
    } else if (s.shapeType === 'SingleSidedEdge') { line([-R, 0, 0], [R, 0, 0]); for (const x of [-R, 0, R]) line([x, 0, 0], [x, 0.3, 0]); }
    else if (onSurface(s)) {
      const on = sim.surface, m = on?.mesh ?? { triangles: [], positions: [] }, known: number[][] = [], at = (i: number) => known[i] ??= (on?.vertex?.(i) ?? m.positions.slice(i * 3, i * 3 + 3)).slice(0, 3);
      for (let i = 0; i < Math.min(m.triangles.length, 9000); i += 3) for (let k = 0; k < 3; k++) line(at(m.triangles[i + k]), at(m.triangles[i + (k + 1) % 3]));
    }
    else if (s.shapeType === 'Rectangle') for (const a of [-0.5, 0.5]) { line([-0.5, a, 0], [0.5, a, 0]); line([a, -0.5, 0], [a, 0.5, 0]); }
    else for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) {
      line([-0.5, a, b], [0.5, a, b]); line([a, -0.5, b], [a, 0.5, b]); line([a, b, -0.5], [a, b, 0.5]);
    }
    const g = this.gizmo.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    // Shape TRS, then that of the system by its Scaling Mode, then the Unity -> three.js Z flip.
    const trs = (t: { position: Vec3; rotation: Vec3; scale?: Vec3 }) => new THREE.Matrix4().compose(
      new THREE.Vector3(t.position.x, t.position.y, t.position.z), new THREE.Quaternion(...turnOf(t)),
      t.scale ? new THREE.Vector3(t.scale.x, t.scale.y, t.scale.z) : new THREE.Vector3(1, 1, 1));
    const system = new THREE.Matrix4().set(m[0], m[1], m[2], p.x, m[3], m[4], m[5], p.y, m[6], m[7], m[8], p.z, 0, 0, 0, 1);
    g.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, -1).multiply(system).scale(new THREE.Vector3(k.x, k.y, k.z)).multiply(trs(s)));
  }
}
