import { losesTrails } from '../render/particleView';
import { FILTER_MODES, lookOf, withLook, WRAP_MODES, type TextureLook } from '../core/textureRef';
import { MAX_NODES, defaultBurst, emptyNode, defaultCollider, defaultField, defaultPlane, defaultState, defaultSubEmitter, defaultSystem } from '../core/defaults';
import { MESH_DISTRIBUTIONS, MASK_INTERACTIONS, ALIGNMENTS, BLEND_MODES, COLOR_MODES, NOISE_QUALITIES, RENDER_MODES, RING_BUFFER_MODES, SCALING_MODES, CLIP_CHANNELS, FIELD_SHAPES, MESH_SHAPE_TYPES, SHAPE_TYPES, SORT_MODES, SOURCE_KINDS, SPREAD_MODES, SPRITE_MESH_TYPES, STOP_ACTIONS, SUB_EMITTER_TYPES, TRAIL_TEXTURE_MODES, TRIGGER_SHAPES } from '../core/types';
import type { EffectFile, MaterialConfig, MinMaxCurve, ParticleSystemConfig, Range } from '../core/types';
import { BUILTIN_MESHES, meshName, parseObj } from '../core/meshes';
import { addModel } from '../render/modelStore';
import { BUILTIN_MODELS, getModel, NO_CLIP, pickClip, pickSkinned, skinned } from '../core/model';
import { FROM_RENDERER, onSurface, sourceIndex } from '../core/surface';
import { subTarget, subtreeEnd } from '../core/hierarchy';
import { BUILTIN_TEXTURES, thumbnail } from '../render/textures';
import { animatorRows, shapeRows } from './animatorEditor';
import { curveEditor } from './curveEditor';
import { spriteRows } from './spriteEditor';
import { h, popup } from './dom';
import { check, colorField, minMax, minMaxGradient, num, numberInput, row, select, slider, vec3 } from './fields';
import type { Ctx } from './fields';
import { customDataRows, shaderPicker, shaderRows, streamRows, type Host } from './shaderEditor';
import { isCustom } from '../shader/registry';

const SPACES = ['Local', 'World'] as const;
const MAX_IMAGE = 4 * 1024 * 1024;
const MAX_MESH = 2 * 1024 * 1024;

/** Unity-style Inspector: Transform, particle modules, then the material. */
export class Inspector {
  readonly el = h('aside', { className: 'inspector', ariaLabel: 'Inspector' });
  private body = h('div', { className: 'inspector-body' });
  private bottom = h('div');
  private open = new Set(['main', 'source', 'emission', 'shape', 'renderer', 'material', 'trailMaterial']);
  private cfg: ParticleSystemConfig | null = null;
  private curve: { label: string; c: MinMaxCurve; signed: boolean } | null = null;
  private ctx: Ctx;
  private host: Host;

  constructor(private changed: () => void, private notify: (msg: string) => void, private effect: () => EffectFile) {
    this.el.append(this.body, this.bottom);
    this.ctx = {
      change: () => this.changed(),
      rebuild: () => this.render(),
      openCurve: (label, c, signed) => {
        this.curve = this.curve?.c === c ? null : { label, c, signed };
        this.renderCurve();
        this.render();
      },
      isCurveOpen: (c) => this.curve?.c === c,
    };
    this.host = { ctx: this.ctx, effect, notify, texture: (label, o, none) => this.texture(label, o, 'texture', none) };
  }

  show(cfg: ParticleSystemConfig | null) {
    if (cfg !== this.cfg) this.curve = null;
    this.cfg = cfg;
    this.render();
    this.renderCurve();
  }

  private renderCurve() {
    const k = this.curve;
    this.bottom.replaceChildren();
    if (!k) return;
    this.bottom.append(curveEditor(k.label, k.c, k.signed, () => {
      this.changed();
      this.body.querySelector('.curve-preview.on')?.dispatchEvent(new Event('curvechange'));
    }, () => { this.curve = null; this.renderCurve(); this.render(); }));
  }

  private section(id: string, title: string, rows: () => (HTMLElement | null)[], toggle?: { enabled: boolean }): HTMLElement {
    const open = this.open.has(id);
    const head = h('button', { className: 'module-title', ariaExpanded: String(open), onclick: () => {
      if (open) this.open.delete(id); else this.open.add(id);
      this.render();
    } }, title);
    let box: HTMLInputElement | null = null;
    if (toggle) {
      box = h('input', { type: 'checkbox', checked: toggle.enabled, ariaLabel: `啟用 ${title}` });
      box.onchange = () => { toggle.enabled = box!.checked; if (toggle.enabled) this.open.add(id); this.changed(); this.render(); };
    }
    return h('section', { className: 'module' + (toggle && !toggle.enabled ? ' off' : '') },
      h('div', { className: 'module-head' }, box ?? h('span', { className: 'nobox' }), head),
      open && h('div', { className: 'module-body' }, ...rows()));
  }

  private render() {
    const s = this.cfg, x = this.ctx;
    if (!s) { this.body.replaceChildren(h('p', { className: 'hint' }, '沒有選取物件')); return; }
    const scroll = this.body.scrollTop;
    const name = h('input', { type: 'text', className: 'name', value: s.name, ariaLabel: '名稱', maxLength: 80 });
    name.onchange = () => {
      const now = name.value.trim() || (s.particles ? 'Particle System' : 'GameObject'), nodes = this.effect().systems, at = nodes.indexOf(s);
      // Sub-emitters go by name.
      const named = nodes.flatMap((n, i) => n.subEmitters.items.filter((e) => subTarget(nodes, i, e.target) === at));
      const born = nodes.filter((n) => n.particles && sourceIndex(nodes, n.shape) === at);
      s.name = name.value = now;
      for (const n of born) n.shape.source = now;
      for (const e of named) e.target = now;
      this.changed();
    };
    const m = s.main, sh = s.shape, t = s.textureSheetAnimation, r = s.renderer;
    const type = sh.shapeType, surface = onSurface(sh), stretch = r.renderMode === 'Stretch';

    const top = [
      h('div', { className: 'object-head' }, name),
      this.section('transform', 'Transform', () => [vec3(x, 'Position', s.transform.position), vec3(x, 'Rotation', s.transform.rotation), vec3(x, 'Scale', s.transform.scale)]),
    ];
    if (!s.particles) { this.body.replaceChildren(...top, this.section('source', 'Renderer', () => this.source(s)), h('p', { className: 'hint' }, s.source.kind === 'None' ? '空物件：移動、旋轉、縮放或關閉它，會影響所有子物件' : s.source.kind === 'SpriteMask' ? '遮罩本身不會顯示。在粒子系統或 Sprite Renderer 的 Masking 選擇只畫裡面或外面' : '粒子系統的 Shape 可以選這個物件，讓粒子從它的表面發射')); return; }
    this.body.replaceChildren(...top,
      h('h2', {}, 'Particle System'),
      this.section('main', 'Main', () => [
        num(x, 'Duration', m, 'duration', { min: 0.05 }, '一個發射週期的秒數'),
        check(x, 'Looping', m, 'loop', '', true),
        m.loop ? check(x, 'Prewarm', m, 'prewarm', '一開始就像已經播放了一段時間') : null,
        m.loop && m.prewarm ? null : minMax(x, 'Start Delay', m.startDelay, { min: 0 }),
        minMax(x, 'Start Lifetime', m.startLifetime, { min: 0 }),
        minMax(x, 'Start Speed', m.startSpeed, { signed: true }),
        this.split('3D Start Size', m, 'startSize3D', m.startSize, [m.startSizeY, m.startSizeZ]),
        minMax(x, m.startSize3D ? 'Start Size X' : 'Start Size', m.startSize, { min: 0 }),
        m.startSize3D ? minMax(x, 'Start Size Y', m.startSizeY, { min: 0 }) : null,
        m.startSize3D ? minMax(x, 'Start Size Z', m.startSizeZ, { min: 0 }, '只影響 Mesh，Billboard 看不出差別') : null,
        check(x, '3D Start Rotation', m, 'startRotation3D', '', true),
        m.startRotation3D ? minMax(x, 'Start Rotation X', m.startRotationX, { signed: true, step: 1 }) : null,
        m.startRotation3D ? minMax(x, 'Start Rotation Y', m.startRotationY, { signed: true, step: 1 }) : null,
        minMax(x, m.startRotation3D ? 'Start Rotation Z' : 'Start Rotation', m.startRotation, { signed: true, step: 1 }, '角度，正值為順時針'),
        slider(x, 'Flip Rotation', m, 'flipRotation', 0, 1, '反向旋轉的粒子比例'),
        minMaxGradient(x, 'Start Color', m.startColor),
        minMax(x, 'Gravity Modifier', m.gravityModifier, { signed: true }),
        select(x, 'Simulation Space', m, 'simulationSpace', ['Local', 'World']),
        num(x, 'Simulation Speed', m, 'simulationSpeed', { min: 0 }),
        select(x, 'Delta Time', { get v() { return m.useUnscaledTime ? 'Unscaled' : 'Scaled'; }, set v(k) { m.useUnscaledTime = k === 'Unscaled'; } }, 'v', ['Scaled', 'Unscaled'], {}, false, 'Unscaled 不受 Unity 的 Time Scale 影響；網頁上沒有差別'),
        select(x, 'Scaling Mode', m, 'scalingMode', SCALING_MODES),
        num(x, 'Max Particles', m, 'maxParticles', { min: 0, max: 50000, int: true, step: 5 }),
        check(x, 'Auto Random Seed', m, 'useAutoRandomSeed', '每次重播使用新的亂數種子', true),
        m.useAutoRandomSeed ? null : num(x, 'Random Seed', m, 'randomSeed', { min: 0, int: true }),
        select(x, 'Stop Action', m, 'stopAction', STOP_ACTIONS, {}, false, '播完之後 Unity 要做什麼；網頁只會匯出這個設定'),
        select(x, 'Ring Buffer Mode', m, 'ringBufferMode', RING_BUFFER_MODES, { PauseUntilReplaced: 'Pause Until Replaced', LoopUntilReplaced: 'Loop Until Replaced' }, true, '粒子不會因為壽命到了而消失，直到數量滿了被新的取代'),
        m.ringBufferMode === 'LoopUntilReplaced' ? this.range('Loop Range', m.ringBufferLoop, 0, 1) : null,
      ]),
      this.section('emission', 'Emission', () => [minMax(x, 'Rate over Time', s.emission.rateOverTime, { min: 0 }), minMax(x, 'Rate over Distance', s.emission.rateOverDistance, { min: 0 }, '發射器每移動一單位發射幾顆；預覽時可用畫面下方的「移動」'), this.bursts(s)], s.emission),
      this.section('shape', 'Shape', () => [
        select(x, 'Shape', sh, 'shapeType', SHAPE_TYPES, { SingleSidedEdge: 'Edge', MeshRenderer: 'Mesh Renderer', SkinnedMeshRenderer: 'Skinned Mesh Renderer', SpriteRenderer: 'Sprite Renderer' }, true),
        type in FROM_RENDERER ? this.emitFrom(s) : null, type === 'SkinnedMeshRenderer' ? this.part(s) : null,
        type === 'Sprite' ? this.texture('Sprite', sh, 'sprite', 'None') : null, type === 'Sprite' ? select(x, 'Mesh Type', sh, 'spriteMeshType', SPRITE_MESH_TYPES, {}, false, 'Full Rect 用整張圖，Tight 只用不透明部分的外圍') : null, type === 'Sprite' ? num(x, 'Pixels Per Unit', sh, 'spritePixelsPerUnit', { min: 0.01, step: 1 }, '多少像素等於一單位') : null,
        ...(type === 'Sprite' ? this.pivot(sh.spritePivot) : []),
        type === 'Cone' ? num(x, 'Angle', sh, 'angle', { min: 0, max: 90, step: 0.25 }) : null,
        type === 'Mesh' ? this.mesh('Mesh', sh) : null,
        surface ? select(x, 'Type', sh, 'meshShapeType', MESH_SHAPE_TYPES, {}, true, '從頂點、邊或三角形發射') : null,
        surface && sh.meshShapeType === 'Vertex' ? select(x, 'Mode', sh, 'meshSpawnMode', ['Random', 'Loop', 'PingPong'], { PingPong: 'Ping-Pong' }, false, '隨機挑頂點，或照順序輪流') : null,
        surface ? num(x, 'Normal Offset', sh, 'normalOffset', { step: 0.01 }, '沿著法線離開表面的距離') : null,
        ...(surface && !type.startsWith('Sprite') ? [check(x, 'Single Material', sh, 'useMeshMaterialIndex', '只從一個材質區塊（submesh）發射；Mode 是 Loop 時沒有作用', true), sh.useMeshMaterialIndex ? num(x, 'Material Index', sh, 'meshMaterialIndex', { int: true, min: 0, max: 63 }) : null,
          check(x, 'Use Mesh Colors', sh, 'useMeshColors', '乘上模型的頂點顏色；沒有頂點顏色時乘上它材質的顏色')] : []),
        type !== 'Box' && type !== 'Rectangle' && !surface ? num(x, 'Radius', sh, 'radius', { min: 0 }) : null,
        type === 'Donut' ? num(x, 'Donut Radius', sh, 'donutRadius', { min: 0 }, '管子的半徑') : null,
        type === 'SingleSidedEdge' ? this.spread(sh, 'radius') : null,
        type !== 'Box' && type !== 'Rectangle' && type !== 'SingleSidedEdge' && !surface ? slider(x, 'Radius Thickness', sh, 'radiusThickness', 0, 1, '0 = 只從表面發射，1 = 整個體積') : null,
        type === 'Cone' || type === 'Circle' || type === 'Donut' ? slider(x, 'Arc', sh, 'arc', 0, 360) : null,
        type === 'Cone' || type === 'Circle' || type === 'Donut' ? this.spread(sh, 'arc') : null,
        type === 'Cone' ? select(x, 'Emit from', sh, 'coneEmitFrom', ['Base', 'Volume'], {}, true) : null,
        type === 'Cone' && sh.coneEmitFrom === 'Volume' ? num(x, 'Length', sh, 'length', { min: 0 }) : null,
        type === 'Box' ? select(x, 'Emit from', sh, 'boxEmitFrom', ['Volume', 'Shell', 'Edge']) : null,
        this.texture('Texture', sh, 'texture', 'None'),
        ...(sh.texture ? [select(x, 'Clip Channel', sh, 'textureClipChannel', CLIP_CHANNELS), slider(x, 'Clip Threshold', sh, 'textureClipThreshold', 0, 1, '低於這個值的位置不發射'), check(x, 'Color affects Particles', sh, 'textureColorAffectsParticles'),
          check(x, 'Alpha affects Particles', sh, 'textureAlphaAffectsParticles'), check(x, 'Bilinear Filtering', sh, 'textureBilinearFiltering')] : []),
        vec3(x, 'Position', sh.position), vec3(x, 'Rotation', sh.rotation), vec3(x, 'Scale', sh.scale),
        check(x, 'Align To Direction', sh, 'alignToDirection', '讓粒子一開始就朝向飛行方向'),
        slider(x, 'Randomize Direction', sh, 'randomDirectionAmount', 0, 1),
        slider(x, 'Spherize Direction', sh, 'sphericalDirectionAmount', 0, 1),
        num(x, 'Randomize Position', sh, 'randomPositionAmount', { min: 0 }),
      ], sh),
      this.section('velocity', 'Velocity over Lifetime', () => {
        const z = s.velocityOverLifetime, o = { signed: true };
        return [minMax(x, 'Linear X', z.x, o), minMax(x, 'Linear Y', z.y, o), minMax(x, 'Linear Z', z.z, o), select(x, 'Space', z, 'space', SPACES),
          minMax(x, 'Orbital X', z.orbitalX, o, '繞著系統中心旋轉，每秒弧度'), minMax(x, 'Orbital Y', z.orbitalY, o), minMax(x, 'Orbital Z', z.orbitalZ, o),
          minMax(x, 'Offset X', z.orbitalOffsetX, o, '旋轉中心的位置'), minMax(x, 'Offset Y', z.orbitalOffsetY, o), minMax(x, 'Offset Z', z.orbitalOffsetZ, o),
          minMax(x, 'Radial', z.radial, o, '離開中心的速度'), minMax(x, 'Speed Modifier', z.speedModifier, o, '所有速度再乘上這個值')];
      }, s.velocityOverLifetime),
      this.section('limit', 'Limit Velocity over Lifetime', () => {
        const z = s.limitVelocityOverLifetime, o = { min: 0 };
        return [this.split('Separate Axes', z, 'separateAxes', z.limit, [z.limitY, z.limitZ]), minMax(x, z.separateAxes ? 'X' : 'Speed', z.limit, o),
          ...(z.separateAxes ? [minMax(x, 'Y', z.limitY, o), minMax(x, 'Z', z.limitZ, o), select(x, 'Space', z, 'space', SPACES)] : []),
          slider(x, 'Dampen', z, 'dampen', 0, 1, '超過上限的部分減少得多快'), minMax(x, 'Drag', z.drag, o),
          check(x, 'Multiply by Size', z, 'multiplyDragByParticleSize'), check(x, 'Multiply by Velocity', z, 'multiplyDragByParticleVelocity')];
      }, s.limitVelocityOverLifetime),
      this.section('inherit', 'Inherit Velocity', () => [select(x, 'Mode', s.inheritVelocity, 'mode', ['Initial', 'Current']), minMax(x, 'Multiplier', s.inheritVelocity.curve, { signed: true }, m.simulationSpace === 'World' ? '跟著發射器移動的速度' : '只在 Simulation Space 是 World 時有作用')], s.inheritVelocity),
      this.section('emitterSpeed', 'Lifetime by Emitter Speed', () => [minMax(x, 'Multiplier', s.lifetimeByEmitterSpeed.curve, { min: 0 }), this.range('Speed Range', s.lifetimeByEmitterSpeed.range)], s.lifetimeByEmitterSpeed),
      this.section('force', 'Force over Lifetime', () => {
        const z = s.forceOverLifetime, o = { signed: true };
        return [minMax(x, 'X', z.x, o), minMax(x, 'Y', z.y, o), minMax(x, 'Z', z.z, o), select(x, 'Space', z, 'space', SPACES), check(x, 'Randomize', z, 'randomized', '兩個數值之間每一步重新抽，而不是出生時抽一次')];
      }, s.forceOverLifetime),
      this.section('color', 'Color over Lifetime', () => [minMaxGradient(x, 'Color', s.colorOverLifetime.color, true)], s.colorOverLifetime),
      this.section('colorSpeed', 'Color by Speed', () => [minMaxGradient(x, 'Color', s.colorBySpeed.color, true), this.range('Speed Range', s.colorBySpeed.range)], s.colorBySpeed),
      this.section('size', 'Size over Lifetime', () => {
        const z = s.sizeOverLifetime, o = { min: 0, onlyCurves: true };
        return [this.split('Separate Axes', z, 'separateAxes', z.size, [z.y, z.z]), minMax(x, z.separateAxes ? 'X' : 'Size', z.size, o), ...(z.separateAxes ? [minMax(x, 'Y', z.y, o), minMax(x, 'Z', z.z, o, '只影響 Mesh，Billboard 看不出差別')] : [])];
      }, s.sizeOverLifetime),
      this.section('sizeSpeed', 'Size by Speed', () => {
        const z = s.sizeBySpeed, o = { min: 0, onlyCurves: true };
        return [this.split('Separate Axes', z, 'separateAxes', z.size, [z.y, z.z]), minMax(x, z.separateAxes ? 'X' : 'Size', z.size, o), ...(z.separateAxes ? [minMax(x, 'Y', z.y, o), minMax(x, 'Z', z.z, o, '只影響 Mesh，Billboard 看不出差別')] : []), this.range('Speed Range', z.range)];
      }, s.sizeBySpeed),
      this.section('rotation', 'Rotation over Lifetime', () => {
        const z = s.rotationOverLifetime, o = { signed: true, step: 1 };
        return [check(x, 'Separate Axes', z, 'separateAxes', '', true), ...(z.separateAxes ? [minMax(x, 'X', z.x, o, '每秒角度'), minMax(x, 'Y', z.y, o, '每秒角度')] : []), minMax(x, z.separateAxes ? 'Z' : 'Angular Velocity', z.z, o, '每秒角度')];
      }, s.rotationOverLifetime),
      this.section('rotationSpeed', 'Rotation by Speed', () => {
        const z = s.rotationBySpeed, o = { signed: true, step: 1 };
        return [check(x, 'Separate Axes', z, 'separateAxes', '', true), ...(z.separateAxes ? [minMax(x, 'X', z.x, o, '每秒角度'), minMax(x, 'Y', z.y, o, '每秒角度')] : []), minMax(x, z.separateAxes ? 'Z' : 'Angular Velocity', z.z, o, '每秒角度'), this.range('Speed Range', z.range)];
      }, s.rotationBySpeed),
      this.section('noise', 'Noise', () => {
        const z = s.noise, o = { signed: true };
        return [check(x, 'Separate Axes', z, 'separateAxes', '', true), minMax(x, z.separateAxes ? 'Strength X' : 'Strength', z.strength, o), ...(z.separateAxes ? [minMax(x, 'Strength Y', z.strengthY, o), minMax(x, 'Strength Z', z.strengthZ, o)] : []),
          num(x, 'Frequency', z, 'frequency', { min: 0.0001, step: 0.01 }, '數值越小越平緩'), minMax(x, 'Scroll Speed', z.scrollSpeed, o), check(x, 'Damping', z, 'damping', '讓強度和 Frequency 成比例'),
          num(x, 'Octaves', z, 'octaveCount', { min: 1, max: 4, int: true }), slider(x, 'Octave Multiplier', z, 'octaveMultiplier', 0, 1), num(x, 'Octave Scale', z, 'octaveScale', { min: 1, max: 4, step: 0.01 }),
          select(x, 'Quality', z, 'quality', NOISE_QUALITIES, { Low: 'Low (1D)', Medium: 'Medium (2D)', High: 'High (3D)' }),
          check(x, 'Remap', z, 'remapEnabled', '', true), ...(z.remapEnabled ? [minMax(x, z.separateAxes ? 'Remap X' : 'Remap Curve', z.remap, o), ...(z.separateAxes ? [minMax(x, 'Remap Y', z.remapY, o), minMax(x, 'Remap Z', z.remapZ, o)] : [])] : []),
          minMax(x, 'Position Amount', z.positionAmount, o), minMax(x, 'Rotation Amount', z.rotationAmount, { signed: true, step: 1 }, '每秒角度'), minMax(x, 'Size Amount', z.sizeAmount, o)];
      }, s.noise),
      this.section('external', 'External Forces', () => {
        const z = s.externalForces, o = { signed: true };
        return [num(x, 'Multiplier', z, 'multiplier'), h('div', { className: 'bursts' }, h('div', { className: 'sub-head' }, h('span', {}, 'Force Fields'),
          h('button', { title: '新增力場', ariaLabel: '新增力場', disabled: z.fields.length >= 8, onclick: () => { z.fields.push(defaultField()); this.changed(); this.render(); } }, '＋')),
          ...z.fields.map((f, i) => h('div', { className: 'burst' }, h('div', { className: 'sub-head' }, h('span', { title: '對應 Unity 的 Particle System Force Field；位置以整個特效的原點為準，只影響這個系統' }, `力場 ${i + 1}`),
            h('button', { title: '移除', ariaLabel: `移除力場 ${i + 1}`, onclick: () => { z.fields.splice(i, 1); this.changed(); this.render(); } }, '−')), vec3(x, 'Position', f.position), vec3(x, 'Rotation', f.rotation),
            select(x, 'Shape', f, 'shape', FIELD_SHAPES, {}, true), num(x, 'Start Range', f, 'startRange', { min: 0 }, '比這個距離更近就沒有作用'), num(x, 'End Range', f, 'endRange', { min: 0 }, '比這個距離更遠就沒有作用'),
            f.shape === 'Cylinder' ? num(x, 'Length', f, 'length', { min: 0 }) : null,
            minMax(x, 'Direction X', f.directionX, o, '曲線的橫軸是離中心的距離'), minMax(x, 'Direction Y', f.directionY, o), minMax(x, 'Direction Z', f.directionZ, o),
            minMax(x, 'Gravity', f.gravity, o, '往中心吸'), slider(x, 'Gravity Focus', f, 'gravityFocus', 0, 1, '吸往哪裡：0 是中心，1 是外緣'),
            minMax(x, 'Rotation Speed', f.rotationSpeed, o, '繞著 Y 軸轉的速度'), minMax(x, 'Rotation Attraction', f.rotationAttraction, { min: 0, max: 1, step: 0.01 }, '多快被帶著轉；0 就完全不轉'),
            minMax(x, 'Drag Strength', f.drag, { min: 0 }), check(x, 'Multiply Drag by Size', f, 'multiplyDragByParticleSize'), check(x, 'Multiply Drag by Velocity', f, 'multiplyDragByParticleVelocity'))))];
      }, s.externalForces),
      this.section('collision', 'Collision', () => {
        const z = s.collision;
        return [h('div', { className: 'bursts' }, h('div', { className: 'sub-head' }, h('span', {}, 'Planes'),
          h('button', { title: '新增平面', ariaLabel: '新增平面', disabled: z.planes.length >= 6, onclick: () => { z.planes.push(defaultPlane()); this.changed(); this.render(); } }, '＋')),
          ...z.planes.map((p, i) => h('div', { className: 'burst' }, h('div', { className: 'sub-head' }, h('span', { title: '粒子從 Y 軸朝向的那一面彈開；位置以整個特效的原點為準' }, `平面 ${i + 1}`),
            h('button', { title: '移除', ariaLabel: `移除平面 ${i + 1}`, onclick: () => { z.planes.splice(i, 1); this.changed(); this.render(); } }, '−')), vec3(x, 'Position', p.position), vec3(x, 'Rotation', p.rotation)))),
          minMax(x, 'Dampen', z.dampen, { min: 0, max: 1, step: 0.01 }, '每次碰撞損失的速度比例'), minMax(x, 'Bounce', z.bounce, { min: 0, max: 2, step: 0.01 }), minMax(x, 'Lifetime Loss', z.lifetimeLoss, { min: 0, max: 1, step: 0.01 }, '每次碰撞損失的壽命比例'),
          num(x, 'Min Kill Speed', z, 'minKillSpeed', { min: 0 }, '碰撞時速度低於這個值就消失'), num(x, 'Max Kill Speed', z, 'maxKillSpeed', { min: 0 }, '碰撞時速度高於這個值就消失'), num(x, 'Radius Scale', z, 'radiusScale', { min: 0, step: 0.01 })];
      }, s.collision),
      this.section('trigger', 'Triggers', () => {
        const z = s.trigger, act = { Ignore: 'Ignore', Kill: 'Kill' };
        return [h('div', { className: 'bursts' }, h('div', { className: 'sub-head' }, h('span', {}, 'Colliders'),
          h('button', { title: '新增碰撞體', ariaLabel: '新增碰撞體', disabled: z.colliders.length >= 6, onclick: () => { z.colliders.push(defaultCollider()); this.changed(); this.render(); } }, '＋')),
          ...z.colliders.map((c, i) => h('div', { className: 'burst' }, h('div', { className: 'sub-head' }, h('span', { title: '位置以整個特效的原點為準；大小是 Unity 內建形狀乘上 Scale' }, `碰撞體 ${i + 1}`),
            h('button', { title: '移除', ariaLabel: `移除碰撞體 ${i + 1}`, onclick: () => { z.colliders.splice(i, 1); this.changed(); this.render(); } }, '−')),
            select(x, 'Shape', c, 'shape', TRIGGER_SHAPES), vec3(x, 'Position', c.position), vec3(x, 'Rotation', c.rotation), vec3(x, 'Scale', c.scale)))),
          select(x, 'Inside', z, 'inside', ['Ignore', 'Kill'], act, false, '碰到碰撞體的粒子要不要消失'), select(x, 'Outside', z, 'outside', ['Ignore', 'Kill'], act), select(x, 'Enter', z, 'enter', ['Ignore', 'Kill'], act), select(x, 'Exit', z, 'exit', ['Ignore', 'Kill'], act),
          num(x, 'Radius Scale', z, 'radiusScale', { min: 0, step: 0.01 })];
      }, s.trigger),
      this.section('trails', 'Trails', () => {
        const z = s.trails, each = z.mode === 'Particles';
        return [losesTrails(s) ? h('p', { className: 'hint' }, '看不到拖尾：Renderer 是 Mesh 並開啟 GPU Instancing，而且粒子和拖尾的 shader 都支援 Instancing 時，Unity 不會畫拖尾。關閉 GPU Instancing 就會出現。') : null,
          select(x, 'Mode', z, 'mode', ['Particles', 'Ribbon'], {}, true), slider(x, 'Ratio', z, 'ratio', 0, 1, '有拖尾的粒子比例'),
          each ? minMax(x, 'Lifetime', z.lifetime, { min: 0, step: 0.01 }, '以粒子壽命的比例計算') : num(x, 'Ribbon Count', z, 'ribbonCount', { min: 1, int: true }),
          each ? num(x, 'Minimum Vertex Distance', z, 'minVertexDistance', { min: 0.001, step: 0.01 }, '粒子移動這麼遠才加一個點') : null, each ? check(x, 'World Space', z, 'worldSpace', '發射器移動時，拖尾留在原地') : null,
          each ? check(x, 'Die with Particles', z, 'dieWithParticles') : check(x, 'Attach Ribbons to Transform', z, 'attachRibbonsToTransform'),
          select(x, 'Texture Mode', z, 'textureMode', TRAIL_TEXTURE_MODES),
          row('Texture Scale', h('div', { className: 'split' }, ...(['x', 'y'] as const).map((k) => numberInput(() => z.textureScale[k], (v) => { z.textureScale[k] = v; this.changed(); }, { label: `Texture Scale ${k}` })))),
          check(x, 'Size affects Width', z, 'sizeAffectsWidth'), each ? check(x, 'Size affects Lifetime', z, 'sizeAffectsLifetime') : null, check(x, 'Inherit Particle Color', z, 'inheritParticleColor'),
          minMaxGradient(x, 'Color over Lifetime', z.colorOverLifetime), minMax(x, 'Width over Trail', z.widthOverTrail, { min: 0 }), minMaxGradient(x, 'Color over Trail', z.colorOverTrail)];
      }, s.trails),
      this.section('sub', 'Sub Emitters', () => this.subEmitters(s), s.subEmitters),
      this.section('sheet', 'Texture Sheet Animation', () => [
        select(x, 'Mode', t, 'sheetMode', ['Grid', 'Sprites'], {}, true),
        ...(t.sheetMode === 'Sprites' ? spriteRows({ ctx: x, notify: this.notify, done: () => { this.changed(); this.render(); }, sheet: this.texture('Sheet', t, 'spriteSheet', 'None'), maxBytes: MAX_IMAGE }, t) : [
        row('Tiles', h('div', { className: 'split' }, ...(['numTilesX', 'numTilesY'] as const).map((k) => h('label', { className: 'vec' }, h('span', { className: 'axis' }, k.slice(-1)),
          numberInput(() => t[k], (v) => { t[k] = v; this.changed(); }, { min: 1, max: 64, int: true, label: `Tiles ${k.slice(-1)}` }))))),
        select(x, 'Animation', t, 'animation', ['WholeSheet', 'SingleRow'], {}, true),
        t.animation === 'SingleRow' ? select(x, 'Row Mode', t, 'rowMode', ['Custom', 'Random'], {}, true) : null,
        t.animation === 'SingleRow' && t.rowMode === 'Custom' ? num(x, 'Row', t, 'rowIndex', { min: 0, max: 63, int: true }) : null]),
        select(x, 'Time Mode', t, 'timeMode', ['Lifetime', 'Speed', 'FPS'], {}, true),
        t.timeMode === 'FPS' ? num(x, 'FPS', t, 'fps', { min: 0 }) : t.timeMode === 'Speed' ? this.range('Speed Range', t.speedRange) : minMax(x, 'Frame over Time', t.frameOverTime, { min: 0, max: 1, step: 0.01 }, '0 到 1，代表整張圖的進度'),
        minMax(x, 'Start Frame', t.startFrame, { min: 0, max: 1, step: 0.01 }, '0 到 1，代表整張圖的進度'),
        t.timeMode !== 'FPS' ? num(x, 'Cycles', t, 'cycleCount', { min: 0 }) : null,
      ], t),
      this.section('customData', 'Custom Data', () => customDataRows(x, s), s.customData),
      this.section('renderer', 'Renderer', () => [
        select(x, 'Render Mode', r, 'renderMode', RENDER_MODES, { Stretch: 'Stretched Billboard' }, true),
        ...(r.renderMode === 'Mesh' ? this.meshes(r) : []),
        stretch ? num(x, 'Camera Scale', r, 'cameraVelocityScale', { step: 0.01 }, '相機移動時也拉長粒子；只在 Unity 播放時有作用，網頁只會匯出這個設定') : null,
        stretch ? num(x, 'Speed Scale', r, 'velocityScale', { step: 0.002 }) : null,
        stretch ? num(x, 'Length Scale', r, 'lengthScale') : null,
        r.renderMode === 'Billboard' || r.renderMode === 'Mesh' ? select(x, 'Render Alignment', r, 'alignment', ALIGNMENTS, {}, false, sh.enabled && sh.alignToDirection ? 'Shape 的 Align To Direction 開啟時，World 以外都會變成 Local' : '') : null,
        r.renderMode === 'Billboard' || r.renderMode === 'Mesh' ? check(x, 'Allow Roll', r, 'allowRoll', '相機側傾時粒子跟著側傾') : null,
        vec3(x, 'Pivot', r.pivot), vec3(x, 'Flip', r.flip, { min: 0, max: 1, step: 0.01 }),
        select(x, 'Sort Mode', r, 'sortMode', SORT_MODES, { Distance: 'By Distance', Depth: 'By Depth' }),
        num(x, 'Sorting Fudge', r, 'sortingFudge', {}, '加在離相機的距離上；負值比較容易畫在上面'),
        this.sortingLayer(r),
        num(x, 'Order in Layer', r, 'sortingOrder', { int: true, min: -32768, max: 32767 }, '同一個 Sorting Layer 裡數字大的畫在上面；相同時依序比 Sorting Priority 和離相機的距離'),
        this.masking(r),
        r.renderMode === 'Billboard' ? num(x, 'Min Particle Size', r, 'minParticleSize', { min: 0, step: 0.01 }, '佔畫面高度的比例') : null,
        r.renderMode === 'Billboard' ? num(x, 'Max Particle Size', r, 'maxParticleSize', { min: 0, step: 0.01 }, '佔畫面高度的比例') : null,
        r.renderMode !== 'Mesh' && r.renderMode !== 'None' ? slider(x, 'Normal Direction', r, 'normalDirection', 0, 1, '受光材質用：1 當成平面，0 當成圓球') : null,
        r.renderMode === 'Mesh' ? check(x, 'Enable Mesh GPU Instancing', r, 'enableGPUInstancing', '只影響支援 GPU Instancing 的自訂 shader：開啟時，物件空間是每顆粒子自己的空間') : null,
        r.renderMode !== 'None' || s.trails.enabled ? check(x, 'Apply Active Color Space', r, 'applyActiveColorSpace', '開啟時，粒子顏色先從 sRGB 轉成 Linear 再交給 shader；關閉時原樣交給 shader，顏色會變亮') : null,
        ...streamRows(x, r),
        ...(s.trails.enabled ? streamRows(x, r, true) : []),
      ], r),
      h('h2', {}, 'Material'),
      this.material('material', '', r.material),
      s.trails.enabled ? this.material('trailMaterial', 'Trail：', r.trailMaterial) : '',
    );
    this.body.scrollTop = scroll;
  }

  private material(id: string, prefix: string, mat: MaterialConfig): HTMLElement {
    const x = this.ctx, lit = mat.shader.endsWith('Simple Lit') ? 'Simple Lit' : mat.shader.endsWith('Lit') ? 'Lit' : '', clear = mat.surfaceType === 'Transparent';
    return this.section(id, prefix + mat.shader.replace('Universal Render Pipeline/Particles/', 'URP / Particles / '), () => isCustom(mat) ? [shaderPicker(this.host, mat), ...shaderRows(this.host, mat)] : mat.shader === 'PixelFX/Sprite' ? [
        shaderPicker(this.host, mat),
        this.texture('Sprite Texture', mat, 'baseMap'),
        colorField(x, 'Tint', mat.baseColor),
        slider(x, 'Intensity', mat, 'intensity', 0, 8, '亮度，大於 1 會進入 HDR'),
        slider(x, 'Hue Shift', mat, 'hueShift', -180, 180, '旋轉色相的角度'),
      ] : [
        shaderPicker(this.host, mat),
        select(x, 'Surface Type', mat, 'surfaceType', ['Opaque', 'Transparent'], {}, true),
        mat.surfaceType === 'Transparent' ? select(x, 'Blending Mode', mat, 'blendingMode', BLEND_MODES, {}, true) : null,
        lit === 'Lit' && clear && (mat.blendingMode === 'Alpha' || mat.blendingMode === 'Additive') ? check(x, 'Preserve Specular Lighting', mat, 'preserveSpecular', '透明的地方也保留完整反光') : null,
        select(x, 'Render Face', mat, 'renderFace', ['Front', 'Back', 'Both']),
        check(x, 'Alpha Clipping', mat, 'alphaClipping', '', true),
        mat.alphaClipping ? slider(x, 'Threshold', mat, 'threshold', 0, 1) : null,
        select(x, 'Color Mode', mat, 'colorMode', COLOR_MODES, {}, false, '材質顏色與粒子顏色的混合方式'),
        this.texture('Base Map', mat, 'baseMap'),
        colorField(x, 'Base Color', mat.baseColor),
        lit === 'Lit' ? this.texture('Metallic Map', mat, 'specularMap', 'None') : null,
        lit === 'Lit' && !mat.specularMap ? slider(x, 'Metallic', mat, 'metallic', 0, 1) : null,
        lit === 'Simple Lit' ? check(x, 'Specular Highlights', mat, 'specularHighlights', '', true) : null,
        lit === 'Simple Lit' && mat.specularHighlights ? this.texture('Specular Map', mat, 'specularMap', 'None') : null,
        lit === 'Simple Lit' && mat.specularHighlights ? colorField(x, 'Specular Color', mat.specularColor, false) : null,
        lit ? slider(x, 'Smoothness', mat, 'smoothness', 0, 1, '越大反光越集中') : null,
        lit || (clear && mat.distortion) ? this.texture('Normal Map', mat, 'normalMap', 'None') : null,
        lit && mat.normalMap ? num(x, 'Normal Scale', mat, 'normalScale', { step: 0.01 }) : null,
        check(x, 'Emission', mat, 'emission', '', true),
        mat.emission ? this.texture('Emission Map', mat, 'emissionMap') : null,
        mat.emission ? colorField(x, 'Emission Color', mat.emissionColor, false) : null,
        mat.emission ? slider(x, 'Intensity', mat, 'emissionIntensity', -10, 10, 'HDR 強度，每加 1 亮度加倍') : null,
        check(x, 'Flip-Book Blending', mat, 'flipbookBlending', '需要啟用 Texture Sheet Animation'),
        clear ? check(x, 'Soft Particles', mat, 'softParticles', '靠近不透明物體時淡出；可在畫面上方打開「地面」來看', true) : null,
        clear && mat.softParticles ? num(x, 'Near', mat, 'softNear', { min: 0, step: 0.01 }) : null,
        clear && mat.softParticles ? num(x, 'Far', mat, 'softFar', { min: 0, step: 0.01 }) : null,
        clear ? check(x, 'Camera Fading', mat, 'cameraFading', '靠近相機時淡出', true) : null,
        clear && mat.cameraFading ? num(x, 'Near', mat, 'cameraNear', { min: 0, step: 0.01 }) : null,
        clear && mat.cameraFading ? num(x, 'Far', mat, 'cameraFar', { min: 0, step: 0.01 }) : null,
        clear ? check(x, 'Distortion', mat, 'distortion', '用 Normal Map 扭曲後方的不透明物體', true) : null,
        clear && mat.distortion ? num(x, 'Strength', mat, 'distortionStrength', { min: 0, max: 100, step: 0.01 }) : null,
        clear && mat.distortion ? slider(x, 'Blend', mat, 'distortionBlend', 0, 1) : null,
        num(x, 'Sorting Priority', mat, 'queueOffset', { int: true, min: -50, max: 50 }, '改變 Render Queue；Order in Layer 相同時，數字大的畫在上面'),
      ]);
  }

  private range(label: string, r: Range, min = -Infinity, max = Infinity): HTMLElement {
    return row(label, h('div', { className: 'split' }, ...(['min', 'max'] as const).map((k) =>
      numberInput(() => r[k], (v) => { r[k] = v; this.changed(); }, { min, max, label: `${label} ${k}` }))));
  }

  /** A switch for one value per axis. The other axes start out with what there was. */
  private split<K extends string>(label: string, o: Record<K, boolean>, k: K, from: MinMaxCurve, to: MinMaxCurve[]): HTMLElement {
    const el = h('input', { type: 'checkbox', checked: o[k], ariaLabel: label });
    el.onchange = () => { o[k] = el.checked; if (el.checked) for (const c of to) Object.assign(c, structuredClone(from)); this.changed(); this.render(); };
    return row(label, el);
  }

  /** Mode, Spread and Speed of the arc or of an edge's radius. */
  private spread(sh: ParticleSystemConfig['shape'], k: 'arc' | 'radius'): HTMLElement {
    const x = this.ctx, mode = sh[`${k}Mode`];
    return h('div', { className: 'bursts' }, select(x, 'Mode', sh, `${k}Mode`, SPREAD_MODES, { PingPong: 'Ping-Pong' }, true),
      slider(x, 'Spread', sh, `${k}Spread`, 0, 1, '只從間隔這麼遠的位置發射，0 為不限制'),
      mode === 'Loop' || mode === 'PingPong' ? minMax(x, 'Speed', sh[`${k}Speed`], { signed: true }, '每秒幾圈') : null);
  }

  private pivot(p: { x: number; y: number }): HTMLElement[] {
    return [num(this.ctx, 'Pivot X', p, 'x', { step: 0.01 }, '0 是圖片左邊，1 是右邊'), num(this.ctx, 'Pivot Y', p, 'y', { step: 0.01 }, '0 是圖片下邊，1 是上邊')];
  }

  /** What a node without a particle system shows. */
  private source(s: ParticleSystemConfig): (HTMLElement | null)[] {
    const x = this.ctx, o = s.source, names = { MeshRenderer: 'Mesh Renderer', SkinnedMeshRenderer: 'Skinned Mesh Renderer', SpriteRenderer: 'Sprite Renderer', SpriteMask: 'Sprite Mask' };
    const kind = h('select', { ariaLabel: 'Type' }, ...SOURCE_KINDS.map((k) => h('option', { value: k }, names[k as keyof typeof names] ?? k)));
    kind.value = o.kind;
    kind.onchange = () => {
      o.kind = kind.value as typeof o.kind;
      if (o.kind === 'SkinnedMeshRenderer' && !o.model) o.model = `builtin:${BUILTIN_MODELS[0]}`;
      this.changed(); this.render();
    };
    const rows = [row('Type', kind)];
    if (o.kind === 'None') return rows;
    rows.push(check(x, 'Visible', o, 'visible', '隱藏後粒子還是會從它的表面發射'));
    if (o.kind === 'MeshRenderer') return [...rows, this.mesh('Mesh', o), this.texture('Base Map', o, 'baseMap'), colorField(x, 'Color', o.color, false)];
    if (o.kind === 'SpriteRenderer') return [...rows, this.texture('Sprite', o, 'sprite', 'None'), select(x, 'Mesh Type', o, 'meshType', SPRITE_MESH_TYPES, {}, false, 'Full Rect 用整張圖，Tight 只用不透明部分的外圍'), num(x, 'Pixels Per Unit', o, 'pixelsPerUnit', { min: 0.01, step: 1 }, '多少像素等於一單位'), ...this.pivot(o.pivot), colorField(x, 'Color', o.color, true),
      check(x, 'Flip X', o, 'flipX', '只影響畫面，不影響粒子發射的位置'), check(x, 'Flip Y', o, 'flipY', '只影響畫面，不影響粒子發射的位置'), this.sortingLayer(o), num(x, 'Order in Layer', o, 'sortingOrder', { int: true }), this.masking(o)];
    if (o.kind === 'SpriteMask') return [...rows.slice(0, 1), check(x, 'Enabled', o, 'visible', '關閉後就不再遮罩'), this.texture('Sprite', o, 'sprite', 'None'), slider(x, 'Alpha Cutoff', o, 'alphaCutoff', 0, 1, '透明度低於這個值的地方不算在遮罩內'), select(x, 'Mesh Type', o, 'meshType', SPRITE_MESH_TYPES, {}, false, 'Full Rect 用整張圖，Tight 只用不透明部分的外圍'), num(x, 'Pixels Per Unit', o, 'pixelsPerUnit', { min: 0.01, step: 1 }, '多少像素等於一單位'), ...this.pivot(o.pivot),
      check(x, 'Custom Range', o, 'customRange', '只遮罩 Back 之後、到 Front 為止（含 Front）的物件；沒有勾選就遮罩全部', true),
      ...(o.customRange ? [this.sortingLayer(o, 'frontLayer', 'Front Sorting Layer'), num(x, 'Front Order in Layer', o, 'frontOrder', { int: true, min: -32768, max: 32767 }), this.sortingLayer(o, 'backLayer', 'Back Sorting Layer'), num(x, 'Back Order in Layer', o, 'backOrder', { int: true, min: -32768, max: 32767 })] : [])];
    const model = getModel(o.model), clips = model?.clips ?? [], pick = h('select', { ariaLabel: 'Clip' }, ...clips.map((c) => h('option', { value: c.name }, `${c.name}（${c.length.toFixed(2)} 秒）`)), h('option', { value: NO_CLIP }, '不播放'));
    pick.value = pickClip(model, o.clip)?.name ?? NO_CLIP;
    pick.onchange = () => { o.clip = pick.value; this.changed(); };
    const play = select(x, 'Playback', o, 'playback', ['Clip', 'Animator'], { Clip: '一段動畫' }, true, 'Animator 可以從一段動畫過渡到另一段'), kindOf = play.querySelector('select')!, then = kindOf.onchange;
    kindOf.onchange = (e) => { if (kindOf.value === 'Animator' && !o.states.length) o.states = [defaultState('State', o.clip)]; then?.call(kindOf, e); };
    return [...rows, this.model(o), this.texture('Base Map', o, 'baseMap', '模型自己的貼圖'), play, ...(o.playback === 'Animator' ? animatorRows(x, o, model)
      : [row('Clip', pick, '這個物件播放的動畫'), num(x, 'Speed', o, 'clipSpeed', { step: 0.01 }, '動畫播放的倍速'), num(x, 'Start Time', o, 'clipOffset', { step: 0.01 }, '從動畫的第幾秒開始'), check(x, 'Loop', o, 'clipLoop')]), ...shapeRows(x, o, model)];
  }

  /** Another model has other clips and shapes. */
  private unplay(o: ParticleSystemConfig['source']) { o.clip = ''; o.playback = 'Clip'; o.states = []; o.shapeWeights = []; }
  private model(o: ParticleSystemConfig['source']): HTMLElement {
    const own = o.model && !o.model.startsWith('builtin:'), pick = h('select', { ariaLabel: 'Model' }, ...BUILTIN_MODELS.map((n) => h('option', { value: `builtin:${n}` }, n)), own ? h('option', { value: o.model }, getModel(o.model)?.name ?? '找不到模型') : null, h('option', { value: '' }, '上傳 FBX 或 GLB…'));
    const file = h('input', { type: 'file', accept: '.fbx,.glb', hidden: true });
    pick.value = o.model;
    pick.onchange = () => { if (pick.value) { o.model = pick.value; this.unplay(o); this.changed(); this.render(); } else { pick.value = o.model; file.click(); } };
    file.onchange = async () => {
      const f = file.files?.[0];
      if (!f) return;
      this.notify(`讀取 ${f.name}…`);
      try {
        const { ref, kept } = await addModel(f), m = getModel(ref)!;
        o.model = ref; this.unplay(o);
        this.changed(); this.render();
        this.notify(!skinned(m).length ? `${m.name} 沒有骨架也沒有 Blend Shape，粒子無法從它身上發射` : kept ? `已載入 ${m.name}：${skinned(m).length} 個部分，${m.clips.length} 段動畫${m.meshes.every((p) => p.looks.every((l) => !l.map)) ? '；檔案裡沒有貼圖，可在 Base Map 指定' : ''}` : '瀏覽器無法保存這個模型，重新整理後要再上傳一次；也可以用「儲存」下載含模型的檔案');
      } catch (e) { this.notify((e as Error).message); }
    };
    return row('Model', h('div', { className: 'control' }, pick, file));
  }

  /** Which node's renderer a shape emits from. */
  private emitFrom(s: ParticleSystemConfig): HTMLElement {
    const { systems } = this.effect(), sh = s.shape, kind = FROM_RENDERER[sh.shapeType], found = [...new Set(systems.filter((n) => !n.particles && n.source.kind === kind).map((n) => n.name))];
    const pick = h('select', { ariaLabel: 'Source' }, found.includes(sh.source) ? '' : h('option', { value: sh.source }, sh.source ? `找不到 ${sh.source}` : 'None'), ...found.map((n) => h('option', { value: n }, n)), h('option', { value: '\n' }, '新增物件…'));
    pick.value = sh.source;
    pick.onchange = () => {
      if (pick.value !== '\n') sh.source = pick.value;
      else if (systems.length >= MAX_NODES) this.notify(`最多 ${MAX_NODES} 個物件`);
      else {
        const base = { MeshRenderer: 'Mesh', SkinnedMeshRenderer: 'Character', SpriteRenderer: 'Sprite', SpriteMask: 'Mask', None: '' }[kind];
        let name = base;
        for (let i = 1; systems.some((n) => n.name === name); i++) name = `${base} (${i})`;
        const n = emptyNode(name);
        n.source.kind = kind;
        if (kind === 'SkinnedMeshRenderer') n.source.model = `builtin:${BUILTIN_MODELS[0]}`;
        if (kind === 'SpriteRenderer') n.source.color = { r: 1, g: 1, b: 1, a: 1 };
        systems.push(n);
        sh.source = name;
      }
      this.changed(); this.render();
    };
    return row('Source', pick, '粒子從這個物件的表面發射，跟著它移動；粒子系統自己的位置不再有作用');
  }
  /** Which of the skinned meshes of a model. */
  private part(s: ParticleSystemConfig): HTMLElement | null {
    const { systems } = this.effect(), from = systems[sourceIndex(systems, s.shape)], model = from && getModel(from.source.model), all = skinned(model);
    if (all.length < 2) return null;
    const pick = h('select', { ariaLabel: 'Skinned Mesh' }, ...all.map((m) => h('option', { value: m.name }, m.name)));
    pick.value = pickSkinned(model, s.shape.sourceMesh)!.name;
    pick.onchange = () => { s.shape.sourceMesh = pick.value; this.changed(); };
    return row('Skinned Mesh', pick, '這個模型分成好幾個部分，粒子只能從其中一個發射');
  }

  private masking(r: { maskInteraction: ParticleSystemConfig['renderer']['maskInteraction'] }): HTMLElement {
    return select(this.ctx, 'Masking', r, 'maskInteraction', MASK_INTERACTIONS, { None: 'No Masking', VisibleInsideMask: 'Visible Inside Mask', VisibleOutsideMask: 'Visible Outside Mask' }, false, '只畫出 Sprite Mask 裡面或外面的部分；選 Inside 但沒有任何遮罩時什麼都不會畫。不透明材質先於遮罩繪製：Inside 會整個消失，Outside 不受影響');
  }

  private sortingLayer<K extends 'sortingLayer' | 'frontLayer' | 'backLayer' = 'sortingLayer'>(r: { [P in NoInfer<K>]: string }, key = 'sortingLayer' as K, label = 'Sorting Layer'): HTMLElement {
    const LAYERS = ['sortingLayer', 'frontLayer', 'backLayer'] as const;
    /** Everything that names the layer goes along. */
    const rename = (from: string, to: string) => { for (const s of systems) { if (s.renderer.sortingLayer === from) s.renderer.sortingLayer = to; for (const k of LAYERS) if (s.source[k] === from) s.source[k] = to; } };
    const { sortingLayers: layers, systems } = this.effect(), done = () => { this.changed(); this.render(); };
    const pick = h('select', { ariaLabel: label }, ...layers.map((n) => h('option', { value: n }, n)));
    pick.value = layers.includes(r[key]) ? r[key] : 'Default';
    pick.onchange = () => { (r as Record<K, string>)[key] = pick.value; this.changed(); };
    const edit = h('button', { className: 'caret', title: '編輯 Sorting Layers', ariaLabel: '編輯 Sorting Layers' }, '⋯');
    edit.onclick = () => {
      const box = h('div', { className: 'layers' });
      const draw = () => box.replaceChildren(h('div', {}, '越下面的圖層畫在越上面'), ...layers.map((n, i) => {
        const name = h('input', { type: 'text', value: n, disabled: n === 'Default', maxLength: 80, ariaLabel: `圖層 ${i + 1} 名稱` });
        name.onchange = () => {
          const v = name.value.trim();
          if (!v || layers.includes(v)) { name.value = layers[i]; return; }
          rename(layers[i], v);
          layers[i] = v; done(); draw();
        };
        const swap = (j: number) => { [layers[i], layers[j]] = [layers[j], layers[i]]; done(); draw(); };
        return h('div', {}, name,
          h('button', { title: '往後面移', disabled: i === 0, onclick: () => swap(i - 1) }, '↑'), h('button', { title: '往前面移', disabled: i === layers.length - 1, onclick: () => swap(i + 1) }, '↓'),
          h('button', { title: '刪除，使用它的系統改用 Default', disabled: n === 'Default', onclick: () => { rename(n, 'Default'); layers.splice(i, 1); done(); draw(); } }, '−'));
      }), h('button', { disabled: layers.length >= 32, onclick: () => { let k = layers.length; while (layers.includes(`Layer ${k}`)) k++; layers.push(`Layer ${k}`); done(); draw(); } }, '新增圖層'));
      draw();
      popup(edit, box);
    };
    return row(label, h('div', { className: 'with-caret' }, pick, edit), '先比圖層，再比 Order in Layer');
  }

  private subEmitters(s: ParticleSystemConfig): HTMLElement[] {
    const x = this.ctx, list = s.subEmitters.items, { systems } = this.effect(), at = systems.indexOf(s), done = () => { this.changed(); this.render(); };
    const below = [...new Set(systems.slice(at + 1, subtreeEnd(systems, at)).filter((n) => n.particles).map((n) => n.name))];
    const create = (): string => {
      if (systems.length >= MAX_NODES) { this.notify(`最多 ${MAX_NODES} 個物件`); return ''; }
      let k = 0;
      while (below.includes(`SubEmitter${k}`)) k++;
      const n = defaultSystem(`SubEmitter${k}`);
      n.depth = s.depth + 1;
      n.transform.rotation.x = 0;
      systems.splice(subtreeEnd(systems, at), 0, n);
      return n.name;
    };
    const flags = [['Color', 'inheritColor'], ['Size', 'inheritSize'], ['Rotation', 'inheritRotation'], ['Lifetime', 'inheritLifetime'], ['Duration', 'inheritDuration']] as const;
    return [h('div', { className: 'bursts' },
      h('div', { className: 'sub-head' }, h('span', { title: '粒子出生、碰撞或消失時，讓子系統在那裡發射' }, 'Sub Emitters'),
        h('button', { title: '新增 Sub Emitter', ariaLabel: '新增 Sub Emitter', disabled: list.length >= 16, onclick: () => { const free = below.find((n) => !list.some((e) => e.target === n)) ?? create(); if (free) { list.push(defaultSubEmitter(free)); done(); } } }, '＋')),
      ...list.map((e, i) => {
        const pick = h('select', { ariaLabel: `Sub Emitter ${i + 1} 的系統` }, below.includes(e.target) ? '' : h('option', { value: e.target }, e.target ? `找不到 ${e.target}` : 'None'), ...below.map((n) => h('option', { value: n }, n)), h('option', { value: '\n' }, '新增子系統…'));
        pick.value = e.target;
        pick.onchange = () => { e.target = pick.value === '\n' ? create() || e.target : pick.value; done(); };
        return h('div', { className: 'burst' }, h('div', { className: 'sub-head' }, h('span', {}, `Sub Emitter ${i + 1}`),
          h('button', { title: '移除', ariaLabel: `移除 Sub Emitter ${i + 1}`, onclick: () => { list.splice(i, 1); done(); } }, '−')),
          row('System', pick, '必須是這個系統的子物件；它自己不會發射，只由這裡觸發'), select(x, 'Type', e, 'type', SUB_EMITTER_TYPES, {}, false, 'Birth 跟著粒子持續發射；Collision 和 Death 只發射時間為 0 的 Burst'),
          slider(x, 'Emit Probability', e, 'probability', 0, 1), ...flags.map(([label, k]) => check(x, `Inherit ${label}`, e, k)));
      }))];
  }

  private bursts(s: ParticleSystemConfig): HTMLElement {
    const list = s.emission.bursts, x = this.ctx;
    return h('div', { className: 'bursts' },
      h('div', { className: 'sub-head' }, h('span', {}, 'Bursts'),
        h('button', { title: '新增 Burst', ariaLabel: '新增 Burst', disabled: list.length >= 64, onclick: () => { list.push(defaultBurst()); this.changed(); this.render(); } }, '＋')),
      ...list.map((b, i) => h('div', { className: 'burst' },
        h('div', { className: 'sub-head' }, h('span', {}, `Burst ${i + 1}`),
          h('button', { title: '移除', ariaLabel: `移除 Burst ${i + 1}`, onclick: () => { list.splice(i, 1); this.changed(); this.render(); } }, '−')),
        num(x, 'Time', b, 'time', { min: 0 }), minMax(x, 'Count', b.count, { min: 0, step: 1 }),
        num(x, 'Cycles', b, 'cycleCount', { min: 0, int: true }, '0 = 無限次'), num(x, 'Interval', b, 'repeatInterval', { min: 0.01 }),
        slider(x, 'Probability', b, 'probability', 0, 1))));
  }

  /** The meshes of the Renderer: up to four, of which every particle gets one. */
  private meshes(r: ParticleSystemConfig['renderer']): HTMLElement[] {
    const x = this.ctx, more = r.moreMeshes, n = more.length + 1, done = () => { this.changed(); this.render(); };
    const other = (k: number) => { const obj = { get mesh() { return more[k]; }, set mesh(v: string) { more[k] = v; } }; return this.mesh(`Mesh ${k + 2}`, obj); };
    return [this.mesh(n > 1 ? 'Mesh 1' : 'Mesh', r), ...more.map((_, k) => other(k)),
      row('Meshes', h('div', { className: 'control' }, h('button', { title: '新增 Mesh', ariaLabel: '新增 Mesh', disabled: n > 3, onclick: () => { more.push('builtin:Cube'); done(); } }, '＋'),
        h('button', { title: '移除最後一個 Mesh', ariaLabel: '移除最後一個 Mesh', disabled: n < 2, onclick: () => { more.pop(); done(); } }, '−')), '最多 4 個，每顆粒子用其中一個'),
      ...(n > 1 ? [select(x, 'Mesh Distribution', r, 'meshDistribution', MESH_DISTRIBUTIONS, { UniformRandom: 'Uniform Random', NonUniformRandom: 'Non-uniform Random' }, true)] : []),
      ...(n > 1 && r.meshDistribution === 'NonUniformRandom' ? Array.from({ length: n }, (_, k) => { const obj = { get meshWeighting() { return r.meshWeightings[k]; }, set meshWeighting(v: number) { r.meshWeightings[k] = v; } }; return num(x, `Weight ${k + 1}`, obj, 'meshWeighting', { min: 0 }); }) : [])];
  }

  private mesh(label: string, obj: { mesh: string }): HTMLElement {
    const own = !obj.mesh.startsWith('builtin:'), pick = h('select', { ariaLabel: label }, ...BUILTIN_MESHES.map((n) => h('option', { value: `builtin:${n}` }, n)), own ? h('option', { value: obj.mesh }, meshName(obj.mesh)) : null, h('option', { value: '' }, '上傳 OBJ…'));
    const file = h('input', { type: 'file', accept: '.obj', hidden: true }), set = (v: string) => { obj.mesh = v; this.changed(); this.render(); };
    pick.value = obj.mesh;
    pick.onchange = () => { if (pick.value) return set(pick.value); pick.value = obj.mesh; file.click(); };
    file.onchange = async () => {
      const f = file.files?.[0];
      if (!f) return;
      if (f.size > MAX_MESH) return this.notify('模型超過 2 MB，請先簡化');
      try {
        // Only what an ASCII file can hold matters, so other letters (in comments and names) may go.
        const text = (await f.text()).replace(/[^\x00-\x7f]/g, ''), name = f.name.replace(/\.obj$/i, '');
        parseObj(text, name);
        set(`data:model/obj;name=${encodeURIComponent(name)};base64,${btoa(text)}`);
      } catch (e) { this.notify((e as Error).message); }
    };
    return row(label, h('div', { className: 'control' }, pick, file));
  }

  private texture<K extends string>(label: string, mat: Record<K, string>, k: K, none = 'None（白色）'): HTMLElement {
    const ref: string = mat[k];
    const set = (v: string) => { mat[k] = v as Record<K, string>[K]; this.changed(); this.render(); };
    const swatch = (v: string) => h('span', { className: 'swatch', style: thumbnail(v) ? `background-image:url("${thumbnail(v)}")` : v ? '' : 'background:#fff' });
    const name = !ref ? none : ref.startsWith('builtin:') || ref.startsWith('pixelfx:') ? ref.slice(8) : '自訂圖片';
    const b = h('button', { className: 'texture', ariaLabel: `選擇 ${label}` }, swatch(ref), name);
    b.onclick = () => {
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
      const item = (v: string, text: string) => h('button', { className: 'texture' + (v === ref ? ' on' : ''), onclick: () => { close(); set(v); } }, swatch(v), text);
      const close = popup(b, h('div', { className: 'menu' }, item('', none), ...BUILTIN_TEXTURES.map((n) => item(`builtin:${n}`, n)),
        h('button', { onclick: () => file.click() }, '上傳圖片…'), file));
      file.onchange = () => {
        const f = file.files?.[0];
        close();
        if (!f) return;
        if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return this.notify('只支援 PNG、JPEG、WebP 圖片');
        if (f.size > MAX_IMAGE) return this.notify('圖片超過 4 MB，請先縮小');
        const reader = new FileReader();
        reader.onload = () => set(String(reader.result));
        reader.onerror = () => this.notify('圖片讀取失敗');
        reader.readAsDataURL(f);
      };
    };
    if (!ref.startsWith('data:')) return row(label, b);
    const look = lookOf(ref), pick = <T extends string>(name: string, all: readonly T[], now: T, change: (v: T) => Partial<TextureLook>) => {
      const box = h('select', { ariaLabel: `${label} ${name}`, title: name }, ...all.map(v => h('option', { value: v }, v)));
      box.value = now;
      box.onchange = () => set(withLook(ref, change(box.value as T)));
      return box;
    };
    return h('div', {}, row(label, b), row('　Wrap U / V', h('div', { className: 'control' }, pick('Wrap U', WRAP_MODES, look.wrapU, wrapU => ({ wrapU })), pick('Wrap V', WRAP_MODES, look.wrapV, wrapV => ({ wrapV }))), '和 Unity 貼圖匯入設定的 Wrap Mode 相同'),
      row('　Filter', h('div', { className: 'control' }, pick('Filter Mode', FILTER_MODES, look.filter, filter => ({ filter })), pick('Mipmap', ['Mipmap', 'No Mipmap'] as const, look.mips ? 'Mipmap' : 'No Mipmap', v => ({ mips: v === 'Mipmap' }))), '和 Unity 貼圖匯入設定的 Filter Mode、Generate Mipmap 相同'),
      row('　Aniso Level', h('div', { className: 'control' }, pick('Aniso Level', [...new Set([1, 2, 4, 8, 9, 16, look.aniso])].sort((x, y) => x - y).map(String), String(look.aniso), v => ({ aniso: Number(v) }))), '斜著看時的清晰度，Point 沒有作用。Unity 專案的畫質等級若設成 Forced On，每張貼圖至少是 9'));
  }
}
