import { constant, curve, emptyNode, key, over, gradient, linearKeys, rgba, solid } from '../core/defaults';
import { ALIGNMENTS, SCALING_MODES, SORT_MODES, type ParticleSystemConfig, type Vec3 } from '../core/types';
import type { BenchCase } from './cases';

type Edit = (s: ParticleSystemConfig) => void;
type Add = (id: string, group: string, title: string, systems: ParticleSystemConfig[], steps: number[], extra?: Partial<BenchCase>) => void;
const xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const all = (...e: Edit[]): Edit => s => { for (const f of e) f(s); };
const SPACES = ['Local', 'World'] as const, MODES = ['Mesh', 'Billboard'] as const;

/** The pivot of meshes of every size, aligned particles under a scaled parent, and an orthographic camera. */
export function viewCases(add: Add, one: (edit: Edit) => ParticleSystemConfig, maps: { LETTER: string; RAMP: string; BUMPS: string; OBJ: string }, own: { shield: Edit; instanced: Edit; normal: Edit; tangent: Edit }) {
  const { LETTER, RAMP, BUMPS, OBJ } = maps, front = { position: xyz(0, 1.5, -6), target: xyz(0, 1.5, 0) }, oblique = { position: xyz(3, 3.5, -5), target: xyz(0, 1, 0) }, roll = { position: xyz(5, 4, 2), target: xyz(1, 1, 0) };
  const turned: Edit = s => { Object.assign(s.main, { startRotation3D: true, startRotationX: constant(20), startRotationY: constant(35), startRotation: constant(50), startSize3D: true, startSize: constant(1.3), startSizeY: constant(0.8), startSizeZ: constant(1.6) }); };
  const mesh = (ref: string): Edit => s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: ref }); Object.assign(s.renderer.material, { surfaceType: 'Opaque', renderFace: 'Both' }); };
  const lit: Edit = s => { Object.assign(s.renderer.material, { shader: 'Universal Render Pipeline/Particles/Lit', normalMap: BUMPS, smoothness: 0.6 }); };

  {
    const G = 'Mesh Pivot', pivot: Edit = s => { s.renderer.pivot = xyz(0.3, -0.2, 0.25); };
    for (const name of ['Cylinder', 'Capsule', 'Quad', 'Plane']) add(`mesh-pivot-${name.toLowerCase()}`, G, `內建網格 ${name}`, [one(all(turned, mesh(`builtin:${name}`), pivot, s => { if (name === 'Plane') s.main.startSize = s.main.startSizeZ = constant(0.2); }))], [1], name === 'Capsule' ? { camera: roll, slack: 0.06 } : { camera: roll });
    for (const a of ALIGNMENTS) add(`mesh-pivot-own-${a.toLowerCase()}`, G, `自訂 OBJ，Alignment ${a}、不等比縮放`, [one(all(turned, mesh(OBJ), pivot, s => { s.renderer.alignment = a; s.transform.rotation = xyz(-30, 60, 0); s.transform.scale = xyz(1.4, 0.7, 1.1); s.main.startSpeed = constant(0.5); }))], [1, 30], { camera: roll });
    for (const [id, flip] of [['x', xyz(1, 0, 0)], ['yz', xyz(0, 1, 1)]] as const) add(`mesh-pivot-flip-${id}`, G, `自訂 OBJ，Flip ${id.toUpperCase()}`, [one(all(turned, mesh(OBJ), pivot, s => { s.renderer.flip = flip; }))], [1], { camera: roll });
    add('mesh-pivot-spin', G, '自訂 OBJ，單軸旋轉', [one(all(mesh(OBJ), pivot, s => { s.main.startSize = constant(1.2); s.main.startRotation = constant(40); }))], [1], { camera: roll });
    add('mesh-pivot-lit', G, '自訂 OBJ，Lit 與 Normal Map', [one(all(turned, mesh(OBJ), pivot, lit))], [1], { camera: roll });
    for (const on of [true, false]) add(`mesh-pivot-shader${on ? '' : '-off'}`, G, `自訂 shader，GPU Instancing ${on ? '開' : '關'}`, [one(all(turned, own.instanced, mesh(OBJ), pivot, s => { s.renderer.enableGPUInstancing = on; }))], [1], { camera: roll });
  }
  {
    const G = 'Alignment 與父子縮放';
    const under = (which: 'own' | 'parent', s: ParticleSystemConfig): ParticleSystemConfig[] => {
      if (which === 'own') { s.transform = { position: xyz(0, 1.2, 0), rotation: xyz(-30, 60, 20), scale: xyz(1.5, 0.7, 1.2) }; return [s]; }
      const g = emptyNode('Group');
      g.transform = { position: xyz(0, 1.2, 0), rotation: xyz(0, 20, 15), scale: xyz(1.8, 1, 0.6) }; s.transform = { position: xyz(0, 0, 0), rotation: xyz(-30, 40, 0), scale: xyz(1, 1.5, 0.8) }; s.depth = 1;
      return [g, s];
    };
    const base = (mode: 'Mesh' | 'Billboard', scaling: ParticleSystemConfig['main']['scalingMode'], space: 'Local' | 'World'): Edit => all(turned, s => { s.main.scalingMode = scaling; s.main.simulationSpace = space; s.main.startSpeed = constant(0.3); s.renderer.material.renderFace = 'Both'; }, mode === 'Mesh' ? mesh('builtin:Cube') : () => {});
    for (const which of ['own', 'parent'] as const) for (const mode of MODES) for (const space of SPACES) for (const a of ALIGNMENTS)
      add(`shear-${which}-${mode.toLowerCase()}-${a.toLowerCase()}-${space.toLowerCase()}`, G, `${which === 'own' ? '自己' : '父子都'}不等比縮放，Hierarchy、${mode}、Alignment ${a}、${space} 空間`, under(which, one(all(base(mode, 'Hierarchy', space), s => { s.renderer.alignment = a; }))), [1, 30], { camera: oblique });
    for (const scaling of SCALING_MODES) if (scaling !== 'Hierarchy') for (const mode of MODES) add(`shear-parent-${mode.toLowerCase()}-mode-${scaling.toLowerCase()}`, G, `Scaling Mode ${scaling}，${mode}、Alignment Local`, under('parent', one(all(base(mode, scaling, 'Local'), s => { s.renderer.alignment = 'Local'; }))), [1], { camera: oblique });
    for (const mode of ['Stretch', 'HorizontalBillboard', 'VerticalBillboard'] as const) for (const space of SPACES) add(`shear-parent-${mode.toLowerCase()}-${space.toLowerCase()}`, G, `父子都不等比縮放，Hierarchy、${mode}、${space} 空間`, under('parent', one(all(base('Billboard', 'Hierarchy', space), s => { s.main.startRotation3D = false; s.renderer.renderMode = mode; s.renderer.lengthScale = 1.5; }))), [1, 30], { camera: oblique });
    const local: Edit = s => { s.renderer.alignment = 'Local'; };
    for (const mode of MODES) {
      add(`shear-parent-${mode.toLowerCase()}-pivot`, G, `${mode}，Alignment Local 與 Pivot、Flip`, under('parent', one(all(base(mode, 'Hierarchy', 'Local'), local, s => { s.renderer.pivot = xyz(0.3, -0.2, 0.25); s.renderer.flip = xyz(1, 0, 0); if (mode === 'Mesh') s.renderer.mesh = OBJ; }))), [1], { camera: oblique });
      add(`shear-parent-${mode.toLowerCase()}-lit`, G, `${mode}，Alignment Local，Lit 與 Normal Map`, under('parent', one(all(base(mode, 'Hierarchy', 'Local'), local, lit, s => { s.renderer.normalDirection = 0.5; }))), [1], { camera: oblique });
      add(`shear-parent-${mode.toLowerCase()}-direction`, G, `${mode}，Align To Direction`, under('parent', one(all(base(mode, 'Hierarchy', 'Local'), s => { Object.assign(s.shape, { enabled: true, shapeType: 'Box', alignToDirection: true, rotation: xyz(40, 20, 0), scale: xyz(0.001, 0.001, 0.001) }); }))), [1], { camera: oblique });
      for (const [id, e] of [['normal', own.normal], ['tangent', own.tangent]] as const) add(`shear-parent-${mode.toLowerCase()}-${id}`, G, `${mode}，自訂 shader 收到的 ${id}`, under('parent', one(all(base(mode, 'Hierarchy', 'Local'), local, e))), [1], { camera: oblique });
    }
    for (const d of [1, 0.5]) {
      add(`shear-parent-tangent-${d * 10}`, G, `Billboard，Alignment Local，Normal Direction ${d}，自訂 shader 收到的切線`, under('parent', one(all(base('Billboard', 'Hierarchy', 'Local'), local, own.tangent, s => { s.renderer.normalDirection = d; }))), [1], { camera: oblique });
      add(`shear-parent-lit-${d * 10}`, G, `Billboard，Alignment Local，Lit 與 Normal Map，Normal Direction ${d}`, under('parent', one(all(base('Billboard', 'Hierarchy', 'Local'), local, lit, s => { s.renderer.normalDirection = d; }))), [1], { camera: oblique });
      add(`shear-parent-lit-plain-${d * 10}`, G, `Billboard，Alignment Local，Lit，Normal Direction ${d}`, under('parent', one(all(base('Billboard', 'Hierarchy', 'Local'), local, lit, s => { s.renderer.material.normalMap = ''; s.renderer.normalDirection = d; }))), [1], { camera: oblique });
      add(`turned-lit-${d * 10}`, G, `Billboard，Alignment Local，沒有縮放，Lit 與 Normal Map，Normal Direction ${d}`, [one(all(base('Billboard', 'Hierarchy', 'Local'), local, lit, s => { s.transform = { position: xyz(0, 1.2, 0), rotation: xyz(10, 30, 20), scale: xyz(1, 1, 1) }; s.renderer.normalDirection = d; }))], [1], { camera: oblique });
    }
    for (const which of ['own', 'parent'] as const) for (const d of [0.5, 0]) add(`shear-${which}-flat-${d * 10}`, G, `Billboard，Alignment Local，Normal Direction ${d}，自訂 shader 收到的法線`, under(which, one(all(base('Billboard', 'Hierarchy', 'Local'), local, own.normal, s => { s.renderer.normalDirection = d; }))), [1], { camera: oblique });
    for (const which of ['own', 'parent'] as const) for (const mode of MODES) add(`shear-${which}-${mode.toLowerCase()}-velocity-curved`, G, `${mode}，Alignment Velocity，受重力轉彎`, under(which, one(all(base(mode, 'Hierarchy', 'Local'), s => { s.renderer.alignment = 'Velocity'; s.main.gravityModifier = constant(0.3); }))), [1, 30], { camera: oblique });
    for (const space of SPACES) add(`shear-own-stretch-${space.toLowerCase()}`, G, `自己不等比縮放，Hierarchy、Stretch、${space} 空間`, under('own', one(all(base('Billboard', 'Hierarchy', space), s => { s.main.startRotation3D = false; s.renderer.renderMode = 'Stretch'; s.renderer.lengthScale = 1.5; }))), [1, 30], { camera: oblique });
    add('shear-own-stretch-tall', G, '自己不等比縮放，World 空間的 Stretch，Y 較大', under('own', one(all(base('Billboard', 'Hierarchy', 'World'), s => { s.main.startRotation3D = false; s.main.startSize = constant(0.6); s.main.startSizeY = constant(1.4); s.renderer.renderMode = 'Stretch'; s.renderer.lengthScale = 1.5; s.renderer.velocityScale = 0.4; }))), [1, 30], { camera: oblique });
    for (const space of SPACES) add(`shear-own-stretch-ramp-${space.toLowerCase()}`, G, `自己不等比縮放，${space} 空間的 Stretch，重力是曲線`, under('own', one(all(base('Billboard', 'Hierarchy', space), s => { s.main.startRotation3D = false; s.main.gravityModifier = curve(linearKeys(0, 1), 0.5); s.renderer.renderMode = 'Stretch'; s.renderer.lengthScale = 1.5; s.renderer.velocityScale = 0.4; }))), [1, 30], { camera: oblique });
    for (const scaling of ['Local', 'Shape'] as const) add(`shear-own-velocity-${scaling.toLowerCase()}`, G, `Billboard，Alignment Velocity，Scaling Mode ${scaling}`, under('own', one(all(base('Billboard', scaling, 'Local'), s => { s.renderer.alignment = 'Velocity'; s.main.gravityModifier = constant(0.3); }))), [1, 30], { camera: oblique });
    add('shear-parent-shader', G, 'Mesh，GPU Instancing 的自訂 shader', under('parent', one(all(base('Mesh', 'Hierarchy', 'Local'), own.instanced, local))), [1], { camera: oblique });
    add('shear-parent-limit', G, 'Billboard，Alignment Local 與 Max Particle Size', under('parent', one(all(base('Billboard', 'Hierarchy', 'Local'), local, s => { s.renderer.maxParticleSize = 0.15; }))), [1], { camera: oblique });
    add('shear-negative', G, '負的縮放，Alignment Local', [one(all(base('Billboard', 'Hierarchy', 'Local'), local, s => { s.transform = { position: xyz(0, 1.2, 0), rotation: xyz(10, 30, 20), scale: xyz(-1.4, 0.8, 1) }; }))], [1], { camera: oblique });
  }
  {
    const G = '正交相機', flat = { camera: { ...front, size: 3 } }, high = { camera: { ...oblique, size: 2.5 } }, side = { camera: { ...roll, size: 3 } };
    const wall = () => one(all(mesh('builtin:Cube'), s => { Object.assign(s.main, { startRotation3D: true, startRotationX: constant(20), startRotationY: constant(35), startRotation: constant(10), startSize: constant(1.6) }); }));
    const sheet = (e: Edit) => one(s => { s.renderer.alignment = 'World'; Object.assign(s.main, { startRotation3D: true, startRotationX: constant(65), startSize: constant(3.4) }); s.renderer.material.renderFace = 'Both'; e(s); });
    const show = (id: string, title: string, systems: ParticleSystemConfig[], steps = [1], extra: Partial<BenchCase> = high) => add(`ortho-${id}`, G, title, systems, steps, extra);
    const off: Edit = s => { s.transform.position = xyz(1, 1.8, 0.8); s.transform.rotation = xyz(-30, 60, 0); s.main.startSpeed = constant(0.8); };
    show('front', '正面', [one(() => {})], [1], flat);
    show('small', 'Orthographic Size 1.2', [one(() => {})], [1], { camera: { ...oblique, size: 1.2 } });
    for (const mode of MODES) for (const a of ALIGNMENTS) show(`${mode.toLowerCase()}-${a.toLowerCase()}`, `${mode}，Alignment ${a}`, [one(all(turned, off, mode === 'Mesh' ? mesh(OBJ) : s => { s.renderer.material.renderFace = 'Both'; }, s => { s.renderer.alignment = a; }))], [1, 40], side);
    show('roll-off', 'Allow Roll 關閉，Facing', [one(all(turned, off, s => { s.renderer.allowRoll = false; s.renderer.alignment = 'Facing'; s.renderer.material.renderFace = 'Both'; }))], [1], side);
    for (const mode of ['Stretch', 'HorizontalBillboard', 'VerticalBillboard'] as const) show(mode.toLowerCase(), mode, [one(all(off, s => { s.renderer.renderMode = mode; s.renderer.lengthScale = 1.5; s.renderer.velocityScale = 0.4; s.main.startRotation = constant(20); s.main.startSize = constant(1); }))], [1, 40]);
    show('stretch-side', 'Stretch，橫過畫面', [one(s => { s.transform.position = xyz(-1.8, 3, 1); s.transform.rotation = xyz(-20, 110, 0); s.main.startSpeed = constant(1); s.main.startSize = constant(0.7); s.renderer.renderMode = 'Stretch'; s.renderer.velocityScale = 0.4; })], [1, 60], flat);
    show('stretch-towards', 'Stretch，朝相機飛，離中心較遠', [one(s => { s.transform.position = xyz(1.8, 2.4, 1); s.transform.rotation = xyz(5, 170, 0); s.main.startSpeed = constant(2); s.main.startSize = constant(0.7); s.renderer.renderMode = 'Stretch'; s.renderer.velocityScale = 0.4; })], [1, 40], flat);
    for (const [id, distance] of [['', 1], ['-far', 2.5]] as const) {
      const camera = { position: xyz(3 * distance, 1 + 2.5 * distance, -5 * distance), target: xyz(0, 1, 0), size: 2.5 };
      show(`limit${id}`, `Max Particle Size，距離 ×${distance}`, [one(s => { s.main.startSize = constant(8); s.renderer.maxParticleSize = 0.4; })], [1], { camera });
      show(`limit-min${id}`, `Min Particle Size，距離 ×${distance}`, [one(s => { s.main.startSize = constant(0.1); s.renderer.minParticleSize = 0.3; })], [1], { camera });
    }
    show('limit-scale', 'Max Particle Size 與縮放', [one(s => { s.main.startSize = constant(8); s.renderer.maxParticleSize = 0.3; s.transform.scale = xyz(0.5, 1.5, 1); })]);
    // Across the view, where distance and depth disagree.
    for (const mode of SORT_MODES) show(`sort-${mode.toLowerCase()}`, `Sort Mode ${mode}，橫跨畫面`, [one(s => {
      s.main.loop = true; s.main.duration = 2; s.main.startSpeed = constant(1.5); s.main.startSize = constant(0.9); s.main.startLifetime = curve([key(0, 0.9, 0), key(0.4, 2, 0), key(1, 1.4, 0)]); s.emission.bursts = []; s.emission.rateOverTime = constant(9);
      s.transform.position = xyz(-1.8, 1.5, -2.5); s.transform.rotation = xyz(0, 97, 0); s.renderer.sortMode = mode;
    })], [60, 110], flat);
    const at = (color: ReturnType<typeof solid>, p: Vec3, e: Edit = () => {}) => one(s => { s.main.startColor = color; s.transform.position = p; s.main.startSize = constant(1.8); e(s); }), RED = solid(rgba(1, 0.35, 0.3)), BLUE = solid(rgba(0.35, 0.5, 1));
    show('systems', '系統先後：深度與距離不同', [at(RED, xyz(2, 1.5, -2)), at(BLUE, xyz(1, 1.5, -1.8))], [1], flat);
    show('systems-swapped', '系統先後：深度與距離不同，清單相反', [at(BLUE, xyz(1, 1.5, -1.8)), at(RED, xyz(2, 1.5, -2))], [1], flat);
    show('systems-behind', '系統先後：一個在相機後面', [at(BLUE, xyz(0.6, 1.5, -5)), at(RED, xyz(0, 1.5, -3))], [1], flat);
    show('systems-fudge', '系統先後：Sorting Fudge', [at(RED, xyz(0, 1.5, 0), s => { s.renderer.sortingFudge = -1.2; }), at(BLUE, xyz(0.8, 1.5, -1))], [1], flat);
    show('trail', '拖尾', [one(s => { s.main.startSpeed = constant(2); s.main.startSize = constant(0.6); s.transform.rotation = xyz(-50, 60, 0); s.main.gravityModifier = constant(0.2); s.trails.enabled = true; s.renderer.trailMaterial.baseMap = RAMP; s.trails.colorOverTrail = over(gradient([[0, 1, 0.2, 0.1], [1, 0.1, 0.4, 1]], [[0, 1], [1, 0.3]])); })], [20, 40], side);
    show('soft', 'Soft Particles', [wall(), sheet(s => { Object.assign(s.renderer.material, { softParticles: true, softNear: 0.2, softFar: 0.7 }); })]);
    show('camera-fade', 'Camera Fading', [sheet(s => { Object.assign(s.renderer.material, { cameraFading: true, cameraNear: 5.2, cameraFar: 6.6 }); })]);
    show('camera-fade-near', 'Camera Fading，範圍很近', [sheet(s => { Object.assign(s.renderer.material, { cameraFading: true, cameraNear: 0.05, cameraFar: 0.15 }); })]);
    show('distortion', 'Distortion', [wall(), one(s => { s.transform.position = xyz(0, 1.5, -1.6); s.main.startSize = constant(2); Object.assign(s.renderer.material, { distortion: true, normalMap: BUMPS, baseMap: RAMP, distortionStrength: 3 }); })]);
    for (const shader of ['Simple Lit', 'Lit'] as const) for (const mode of MODES) show(`${shader === 'Lit' ? 'lit' : 'simple'}-${mode.toLowerCase()}`, `${shader}，${mode}`, [one(all(turned, mode === 'Mesh' ? mesh('builtin:Cylinder') : () => {}, s => { Object.assign(s.renderer.material, { shader: `Universal Render Pipeline/Particles/${shader}`, baseMap: mode === 'Mesh' ? '' : LETTER, specularHighlights: true, smoothness: 0.6, renderFace: 'Both' }); s.renderer.normalDirection = 0.5; }))]);
    show('shader-shield', '自訂 shader：邊緣光與接觸面', [wall(), one(own.shield)], [1, 40]);
    show('shader-instanced', '自訂 shader：GPU Instancing', [one(all(turned, own.instanced, mesh(OBJ)))]);
    show('size-curve', '大小隨時間超過上限', [one(s => { s.sizeOverLifetime = { ...s.sizeOverLifetime, enabled: true, size: curve(linearKeys(0, 1)) }; s.main.startSize = constant(6); s.renderer.maxParticleSize = 0.5; })], [20, 60, 100]);
  }
}
