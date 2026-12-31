import { between, constant, curve, emptyNode, growing, key, linearKeys, over, gradient, rgba, solid, spinning } from '../core/defaults';
import { ALIGNMENTS, SCALING_MODES, type ParticleSystemConfig, type SheetSprite, type SourceConfig, type Vec3 } from '../core/types';
import type { BenchCase } from './cases';

type Edit = (s: ParticleSystemConfig) => void;
type Add = (id: string, group: string, title: string, systems: ParticleSystemConfig[], steps: number[], extra?: Partial<BenchCase>) => void;
const xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const all = (...e: Edit[]): Edit => s => { for (const f of e) f(s); };

/** Texture Sheet Animation by sprites, and Sprite Masks. */
export function spriteCases(add: Add, one: (edit: Edit) => ParticleSystemConfig, png: (w: number, h: number, pixel: (x: number, y: number) => number[]) => string, maps: { LETTER: string; RAMP: string; RING: string; TILES: string; BUMPS: string; OBJ: string }, oblique: BenchCase['camera'], { streams, passes, sheet }: { streams: (which: number, scale: number[], list: ParticleSystemConfig['renderer']['vertexStreams']) => Edit; passes: Edit; sheet: (which: number, marked: boolean, st?: number[]) => Edit }) {
  const { LETTER, RAMP, RING, TILES, BUMPS, OBJ } = maps, G = 'Sprites 模式';
  const part = (x: number, y: number, width: number, height: number, px = 0.5, py = 0.5): SheetSprite => ({ name: '', x, y, width, height, pivot: { x: px, y: py } });
  // Five parts of their own size and colour, each with a white mark at its bottom left; red in between, which must never show.
  const PARTS = [part(8, 8, 40, 40), part(56, 8, 64, 24), part(8, 56, 24, 64), part(40, 56, 48, 32), part(96, 40, 24, 80)];
  const HUES = [[40, 90, 220], [40, 190, 80], [220, 180, 40], [170, 60, 210], [40, 190, 200]];
  const SHEET = png(128, 128, (x, up) => {
    const y = 127 - up, i = PARTS.findIndex(p => x >= p.x - 2 && y >= p.y - 2 && x < p.x + p.width + 2 && y < p.y + p.height + 2);
    if (i < 0) return [255, 0, 0, 255];
    const p = PARTS[i];
    return x < p.x + 8 && y < p.y + 8 ? [255, 255, 255, 255] : x >= p.x + p.width - 5 ? [20, 20, 20, 255] : [...HUES[i], 255];
  });
  const sprites = (list = PARTS, edit: Edit = () => {}): Edit => s => {
    Object.assign(s.textureSheetAnimation, { enabled: true, sheetMode: 'Sprites', spriteSheet: SHEET, sprites: structuredClone(list), pixelsPerUnit: 100 });
    s.renderer.material.baseMap = SHEET;
    edit(s);
  };
  const pivots = PARTS.map((p, i) => ({ ...p, pivot: { x: [0, 0.5, 1, 0.25, 0.5][i], y: [0, 1, 0.5, 0.75, 0][i] } }));
  const show = (id: string, title: string, edit: Edit, steps = [1, 30, 54, 78, 110], extra: Partial<BenchCase> = {}) => add(`sprites-${id}`, G, title, [one(all(s => { s.main.startSize = constant(1.8); }, edit))], steps, extra);
  show('plain', '大小不同的 5 個 Sprite', sprites());
  show('material', '材質的貼圖和 Sprite 的不同張', sprites(PARTS, s => { s.renderer.material.baseMap = LETTER; }));
  show('none', '沒有 Sprite', sprites([], s => { s.textureSheetAnimation.numTilesX = 2; s.renderer.material.baseMap = LETTER; }), [1, 60]);
  // What counts as full size.
  for (const i of [1, 2, 4]) show(`first-${i}`, `從第 ${i + 1} 個 Sprite 開始`, sprites([PARTS[i], ...PARTS.filter((_, k) => k !== i)]));
  for (const marked of [true, false]) for (const [which, name] of ['_MainTex', '_BaseMap', '_Marked', '_Map', 'TexelSize'].entries()) show(`texture-${marked ? 'marked' : 'plain'}-${which}`, `自訂 shader（${marked ? '有' : '沒有'} MainTexture 標記）的 ${name}`, sprites(PARTS, sheet(which, marked)), [1, 30]);
  show('texture-st', '自訂 shader 的 Tiling 與 Offset', sprites(PARTS, sheet(0, false, [0.8, 1.1, 0.05, 0])), [1, 30]);
  show('outside', 'Sprite 超出圖片，會被裁掉', sprites([part(100, 60, 60, 40, 0, 0), PARTS[0], part(40, 110, 48, 64)]), [1, 60, 110]);
  show('fractions', '邊界不在整數像素上', sprites([part(8.4, 10.03, 37.95, 33.6, 0.5, 0.5), part(58.03, 9.5, 50.94, 20.2, 0.2, 0.7), PARTS[3]]));
  show('one', '只有一個 Sprite', sprites([PARTS[3]]), [1, 60]);
  for (const n of [25, 400]) show(`ppu-${n}`, `Pixels Per Unit ${n}`, sprites(PARTS, s => { s.textureSheetAnimation.pixelsPerUnit = n; }), [1, 30]);
  show('pivots', 'Pivot 各不相同', sprites(pivots));
  show('pivots-rotation', 'Pivot 與旋轉', sprites(pivots, s => { s.main.startRotation = constant(30); }));
  show('pivots-both', 'Pivot 加上 Renderer 的 Pivot', sprites(pivots, s => { s.renderer.pivot = xyz(0.3, -0.2, 0.1); s.main.startRotation = constant(30); }), [1, 30, 54], { camera: oblique });
  show('size-3d', 'Pivot 與 3D Start Size、3D Start Rotation', sprites(pivots, s => { Object.assign(s.main, { startSize3D: true, startSize: constant(1.2), startSizeY: constant(2), startSizeZ: constant(1), startRotation3D: true, startRotationX: constant(20), startRotationY: constant(35), startRotation: constant(10) }); s.renderer.material.renderFace = 'Both'; }));
  for (const [id, flip] of [['x', xyz(1, 0, 0)], ['y', xyz(0, 1, 0)]] as const) show(`flip-${id}`, `Pivot 與 Flip ${id.toUpperCase()}`, sprites(pivots, s => { s.renderer.flip = flip; }));
  for (const mode of ['HorizontalBillboard', 'VerticalBillboard', 'Stretch'] as const) for (const [id, list] of [['', PARTS], ['-pivots', pivots]] as const) show(`${mode.toLowerCase()}${id}`, `${mode}${id && '，Pivot 各不相同'}`, sprites(list, s => {
    s.renderer.renderMode = mode; s.renderer.material.renderFace = 'Both'; s.main.startRotation = constant(20);
    if (mode === 'Stretch') { s.transform.rotation = xyz(-40, 60, 0); s.main.startSpeed = constant(0.5); s.main.startSize = constant(1); Object.assign(s.renderer, { lengthScale: 1.5, velocityScale: 0.3 }); }
  }), [1, 30, 54], { camera: oblique });
  for (const mode of ['HorizontalBillboard', 'VerticalBillboard', 'Stretch'] as const) show(`${mode.toLowerCase()}-both`, `${mode}，Pivot 各不相同，加上 Renderer 的 Pivot、3D Start Size`, sprites(pivots, s => {
    s.renderer.renderMode = mode; s.renderer.material.renderFace = 'Both'; s.main.startRotation = constant(20); s.renderer.pivot = xyz(0.3, -0.2, 0.1);
    Object.assign(s.main, { startSize3D: true, startSize: constant(1.2), startSizeY: constant(0.9), startSizeZ: constant(1) });
    if (mode === 'Stretch') { s.transform.rotation = xyz(-40, 60, 0); s.main.startSpeed = constant(0.5); Object.assign(s.renderer, { lengthScale: 1.5, velocityScale: 0.3 }); }
  }), [1, 30, 54], { camera: oblique });
  for (const a of ALIGNMENTS) show(`align-${a.toLowerCase()}`, `Render Alignment ${a}`, sprites(pivots, s => { s.renderer.alignment = a; s.transform.rotation = xyz(20, 30, 10); s.main.startSpeed = constant(0.2); s.main.startRotation = constant(15); s.renderer.material.renderFace = 'Both'; }), [1, 54], { camera: oblique });
  for (const mode of SCALING_MODES) show(`scale-${mode.toLowerCase()}`, `Scaling Mode ${mode}`, sprites(pivots, s => { s.main.scalingMode = mode; s.transform.scale = xyz(1.4, 0.7, 1.1); }), [1, 54]);
  show('limit', 'Max Particle Size', sprites(pivots, s => { s.main.startSize = constant(6); s.renderer.maxParticleSize = 0.4; }), [1, 30, 54]);
  show('limit-min', 'Min Particle Size', sprites(pivots, s => { s.main.startSize = constant(0.1); s.renderer.minParticleSize = 0.4; }), [1, 30, 54]);
  for (const mesh of ['builtin:Cube', OBJ]) show(`mesh-${mesh === OBJ ? 'own' : 'cube'}`, 'Mesh 模式', sprites(pivots, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh }); s.main.startRotation3D = true; s.main.startRotationX = constant(20); s.main.startRotationY = constant(30); s.renderer.material.surfaceType = 'Opaque'; }), [1, 30, 54]);
  // How it goes from one to the next.
  show('cycles', 'Cycles 3', sprites(PARTS, s => { s.textureSheetAnimation.cycleCount = 3; }), [3, 12, 45, 85, 119]);
  show('start', 'Start Frame 0.5', sprites(PARTS, s => { s.textureSheetAnimation.startFrame = constant(0.5); }), [1, 30, 70, 110]);
  show('curve', 'Frame over Time 曲線', sprites(PARTS, s => { s.textureSheetAnimation.frameOverTime = curve([key(0, 0, 3), key(0.5, 1, 0), key(1, 0.2, -2)]); }), [1, 10, 30, 60, 100]);
  show('fps', 'FPS 7', sprites(PARTS, s => { Object.assign(s.textureSheetAnimation, { timeMode: 'FPS', fps: 7 }); }), [1, 20, 50, 100]);
  show('speed', '依速度', sprites(PARTS, s => { Object.assign(s.textureSheetAnimation, { timeMode: 'Speed', speedRange: { min: 0, max: 3 } }); s.main.startSize = constant(0.8); s.main.gravityModifier = constant(0.2); }), [1, 20, 50, 80]);
  show('row', 'Animation 留在 Single Row', sprites(PARTS, s => { Object.assign(s.textureSheetAnimation, { animation: 'SingleRow', rowMode: 'Custom', rowIndex: 1, numTilesX: 2, numTilesY: 3 }); }), [1, 30, 54, 78, 110]);
  show('blend', 'Flip-Book Blending', sprites(pivots, s => { s.renderer.material.flipbookBlending = true; }), [1, 20, 36, 60, 115]);
  show('lit', 'Lit 與 Normal Map', sprites(PARTS, s => { s.renderer.material.shader = 'Universal Render Pipeline/Particles/Lit'; s.renderer.material.normalMap = BUMPS; }), [1, 30, 54]);
  show('emission', 'Emission Map', sprites(PARTS, s => { Object.assign(s.renderer.material, { emission: true, emissionMap: TILES, emissionColor: rgba(0.5, 0.3, 0.2) }); }), [1, 30]);
  show('pixelfx', 'PixelFX/Sprite 材質', sprites(PARTS, s => { s.renderer.material.shader = 'PixelFX/Sprite'; }), [1, 54]);
  show('trail', '拖尾', sprites(PARTS, s => { s.transform.rotation = xyz(-40, 60, 0); s.main.startSpeed = constant(1.5); s.main.startSize = constant(0.8); s.trails.enabled = true; s.trails.lifetime = constant(0.5); s.renderer.trailMaterial.baseMap = RAMP; }), [30, 54]);
  for (const [id, which, scale, list] of [['uv2', 3, [1, 1, 1, 1], ['UV2']], ['blend', 4, [1, 1, 1, 1], ['UV2', 'AnimBlend']], ['frame', 4, [0.2, 0.2, 0.2, 0.5], ['UV2', 'AnimFrame']], ['size', 4, [0.3, 0.3, 0.3, 0.5], ['UV2', 'SizeXYZ']], ['center', 4, [0.3, 0.3, 0.3, 0.5], ['UV2', 'Center']]] as const)
    show(`stream-${id}`, `頂點資料 ${list.join('、')}`, sprites(pivots, streams(which, [...scale], [...list])), [1, 37, 54, 115]);
  // By birth, every one of them at another place of the sheet.
  add('sprites-row-of', G, '一排粒子，各在不同的 Sprite', [one(sprites(pivots, s => {
    s.emission.bursts = []; s.emission.rateOverTime = constant(5); s.transform.position.x = -2.5; s.transform.rotation.y = 90; Object.assign(s.main, { startSpeed: constant(2.5), startSize: constant(0.7), startColor: solid(rgba(1, 0.9, 0.8, 0.9)) });
    s.rotationOverLifetime = spinning(constant(60)); s.sizeOverLifetime = growing(curve(linearKeys(0.5, 1.2)));
  }))], [60, 110]);
  add('sprites-random', G, 'Start Frame 隨機', [one(sprites(PARTS, s => { s.emission.bursts[0].count = constant(500); s.shape.enabled = true; s.shape.shapeType = 'Box'; s.shape.scale = xyz(4, 3, 0); s.main.startSize = constant(0.1); s.textureSheetAnimation.startFrame = between(0, 1); }))], [1], { random: true });

  const M = 'Sprite Mask';
  const mask = (o: Partial<SourceConfig> = {}, edit: Edit = () => {}) => {
    const s = emptyNode('Mask');
    s.transform.position = xyz(0, 1.5, 0);
    Object.assign(s.source, { kind: 'SpriteMask', sprite: RING, pixelsPerUnit: 32 }, o);
    edit(s);
    return s;
  };
  const inside: Edit = s => { s.renderer.maskInteraction = 'VisibleInsideMask'; }, outside: Edit = s => { s.renderer.maskInteraction = 'VisibleOutsideMask'; };
  const shot = (id: string, title: string, systems: ParticleSystemConfig[], steps = [1], extra: Partial<BenchCase> = {}) => add(`mask-${id}`, M, title, systems, steps, extra);
  const BOTH = [['in', '遮罩內', inside], ['out', '遮罩外', outside]] as const;
  for (const [id, title, how] of BOTH) {
    shot(id, title, [one(how), mask()]);
    shot(`${id}-missing`, `${title}，沒有遮罩`, [one(how)]);
    shot(`${id}-hidden`, `${title}，遮罩隱藏`, [one(how), mask({ visible: false })]);
    shot(`${id}-inactive`, `${title}，遮罩物件關閉`, [one(how), mask({}, s => { s.active = false; })]);
    shot(`${id}-first`, `${title}，遮罩在清單上方`, [mask(), one(how)]);
    shot(`${id}-near`, `${title}，遮罩比粒子近`, [one(how), mask({}, s => { s.transform.position.z = -1; })]);
    shot(`${id}-far`, `${title}，遮罩比粒子遠`, [one(how), mask({}, s => { s.transform.position.z = 1.5; })]);
    shot(`${id}-two`, `${title}，兩個重疊的遮罩`, [one(how), mask({}, s => { s.transform.position.x = -0.5; }), mask({}, s => { s.transform.position.x = 0.4; s.transform.position.y = 1.8; })]);
    shot(`${id}-turned`, `${title}，遮罩旋轉、縮放，Pivot 不在中心`, [one(how), mask({ sprite: LETTER, pivot: { x: 0.25, y: 0.4 }, pixelsPerUnit: 40 }, s => { s.transform.rotation = xyz(20, 40, 10); s.transform.scale = xyz(-1.3, 0.8, 1); })], [1], { camera: oblique });
    shot(`${id}-opaque`, `${title}，不透明材質`, [one(all(how, s => { s.renderer.material.surfaceType = 'Opaque'; })), mask()]);
    shot(`${id}-trail`, `${title}，拖尾`, [one(all(how, s => { s.transform.rotation = xyz(-40, 60, 0); s.transform.position.x = -1; s.main.startSpeed = constant(2); s.main.startSize = constant(0.8); s.trails.enabled = true; })), mask({ pixelsPerUnit: 20 })], [40]);
    shot(`${id}-mesh`, `${title}，Mesh 模式`, [one(all(how, s => { Object.assign(s.renderer, { renderMode: 'Mesh', mesh: 'builtin:Cube' }); s.main.startSize = constant(1.6); s.main.startRotation3D = true; s.main.startRotationX = constant(20); s.main.startRotationY = constant(30); })), mask()]);
    shot(`${id}-custom`, `${title}，有兩個 Pass 的自訂 shader`, [one(all(how, passes)), mask()]);
    shot(`${id}-streams`, `${title}，沒有 Stencil 的自訂 shader`, [one(all(how, streams(3, [1, 1, 1, 1], ['UV2']))), mask()]);
    shot(`${id}-pixelfx`, `${title}，PixelFX/Sprite`, [one(all(how, s => { s.renderer.material.shader = 'PixelFX/Sprite'; })), mask()]);
    shot(`${id}-soft`, `${title}，Distortion`, [one(all(how, s => { Object.assign(s.renderer.material, { distortion: true, normalMap: BUMPS }); })), mask()]);
    shot(`${id}-sprite`, `${title}，Sprite Renderer`, [one(s => { s.main.startSize = constant(0.3); }), (() => { const s = mask({ kind: 'SpriteRenderer', sprite: LETTER, color: rgba(1, 1, 1), maskInteraction: id === 'in' ? 'VisibleInsideMask' : 'VisibleOutsideMask' }); s.name = 'Sprite'; return s; })(), mask({}, s => { s.transform.position.x = 0.4; })]);
    shot(`${id}-sprites`, `${title}，加上 Sprites 模式`, [one(all(sprites(pivots), how)), mask()], [1, 54]);
  }
  for (const v of [0, 0.5, 0.9, 1]) shot(`cutoff-${v}`, `Alpha Cutoff ${v}`, [one(inside), mask({ sprite: RAMP, alphaCutoff: v })]);
  shot('tight', 'Tight 外框，Alpha Cutoff 0', [one(inside), mask({ meshType: 'Tight', alphaCutoff: 0 })]);
  shot('both', '遮罩內外兩個系統', [one(all(inside, s => { s.main.startColor = solid(rgba(1, 0.6, 0.5)); })), one(all(outside, s => { s.main.startColor = solid(rgba(0.5, 0.7, 1)); })), mask()]);
  shot('none', '不受遮罩影響的系統在中間', [one(s => { s.transform.position = xyz(-1, 1.5, 0.5); }), one(all(inside, s => { s.main.startColor = solid(rgba(1, 0.6, 0.5)); })), mask()]);
  shot('moving', '粒子飛過遮罩', [one(all(inside, s => { s.emission.bursts = []; s.emission.rateOverTime = constant(8); s.transform.position.x = -2; s.transform.rotation.y = 90; s.main.startSpeed = constant(2); s.main.startSize = constant(0.7); s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 0.4, 0.3], [1, 0.3, 0.5, 1]], [[0, 1], [1, 0.6]])) }; })), mask()], [40, 110]);
  shot('nested', '遮罩是粒子的子物件，跟著移動', [one(all(inside, s => { s.transform.rotation = xyz(0, 0, 30); s.main.scalingMode = 'Hierarchy'; s.transform.scale = xyz(1.3, 0.8, 1); })), mask({}, s => { s.depth = 1; s.transform.position = xyz(0.2, 0, 0); })]);
  // Custom Range. The order of the particles against the back and the front of the mask.
  for (const order of [-3, -2, 0, 2, 3]) shot(`range-${order}`, `Custom Range -2 到 2，粒子的 Order in Layer 是 ${order}`, [one(all(inside, s => { s.renderer.sortingOrder = order; })), mask({ customRange: true, backOrder: -2, frontOrder: 2 })]);
  for (const layer of ['Behind', 'Default', 'Front']) for (const [id, back, front] of [['low', 'Behind', 'Default'], ['high', 'Default', 'Front']] as const) shot(`layer-${layer.toLowerCase()}-${id}`, `Custom Range ${back} 到 ${front}，粒子在 ${layer}`, [one(all(inside, s => { s.renderer.sortingLayer = layer; })), mask({ customRange: true, backLayer: back, frontLayer: front, backOrder: 0, frontOrder: 0 })]);
  shot('range-equal', 'Custom Range 前後相同', [one(inside), mask({ customRange: true })]);
  shot('range-swapped', 'Custom Range 前後顛倒', [one(inside), mask({ customRange: true, backOrder: 2, frontOrder: -2 })]);
  shot('range-off', '沒有勾 Custom Range，但填了數字', [one(all(inside, s => { s.renderer.sortingOrder = 9; })), mask({ backOrder: 1, frontOrder: 2 })]);
  // Where the mask starts and ends among what has the same order.
  const RANGE = { customRange: true, backOrder: -2, frontOrder: 2 };
  for (const [end, order] of [['back', -2], ['front', 2]] as const) {
    const at = (edit: Edit = () => {}) => one(all(inside, s => { s.renderer.sortingOrder = order; }, edit));
    const probe = (id: string, title: string, edit: Edit, place: Edit) => shot(`${end}-${id}`, `粒子的 Order 等於 ${end}，${title}`, [at(edit), mask(RANGE, place)]);
    shot(`${end}-first`, `粒子的 Order 等於 ${end}，遮罩在清單上方`, [mask(RANGE), at()]);
    probe('near', '遮罩比較近', () => {}, s => { s.transform.position.z = -1; });
    probe('far', '遮罩比較遠', () => {}, s => { s.transform.position.z = 1; });
    probe('pivot', '遮罩的位置比較近，中心比較遠', () => {}, s => { s.source.pivot = { x: 0.5, y: 0 }; s.transform.position = xyz(0, 1, -0.3); s.transform.rotation.x = 60; });
    probe('fudge', 'Sorting Fudge 5', s => { s.renderer.sortingFudge = 5; }, s => { s.transform.position.z = 1; });
    probe('later', 'Sorting Priority 1，遮罩比較近', s => { s.renderer.material.queueOffset = 1; }, s => { s.transform.position.z = -1; });
    probe('sooner', 'Sorting Priority -1，遮罩比較遠', s => { s.renderer.material.queueOffset = -1; }, s => { s.transform.position.z = 1; });
  }
  const letter = (how: SourceConfig['maskInteraction'] = 'None') => { const s = mask({ kind: 'SpriteRenderer', sprite: LETTER, color: rgba(1, 1, 1), maskInteraction: how }); s.name = 'Sprite'; return s; }, small = () => one(s => { s.main.startSize = constant(0.3); });
  shot('tie', 'Sprite Renderer 和粒子在同一處', [small(), letter()]);
  shot('tie-first', 'Sprite Renderer 和粒子在同一處，Sprite 在清單上方', [letter(), small()]);
  shot('tie-mask', 'Sprite Renderer 和粒子在同一處，另有遮罩', [small(), letter(), mask()]);
  shot('tie-out', 'Sprite Renderer 和粒子在同一處，Sprite 在遮罩外、清單上方', [letter('VisibleOutsideMask'), small(), mask({}, s => { s.transform.position.x = 0.4; })]);
  shot('tie-both', 'Sprite Renderer 和粒子在同一處，都在遮罩外', [one(all(outside, s => { s.main.startSize = constant(0.3); })), letter('VisibleOutsideMask'), mask({}, s => { s.transform.position.x = 0.4; })]);
  for (const [end, order] of [['back', -2], ['front', 2]] as const) for (const first of [true, false]) {
    const it = letter('VisibleInsideMask'); it.source.sortingOrder = order;
    shot(`${end}-sprite${first ? '' : '-later'}`, `Sprite Renderer 的 Order 等於 ${end}，遮罩在清單${first ? '下' : '上'}方`, first ? [it, mask(RANGE), small()] : [mask(RANGE), it, small()]);
  }
  shot('range-many', '兩個遮罩各管一個系統，第三個在兩個遮罩外', [
    one(all(inside, s => { s.main.startColor = solid(rgba(1, 0.6, 0.5)); s.renderer.sortingOrder = 1; })), one(all(inside, s => { s.main.startColor = solid(rgba(0.5, 0.7, 1)); s.renderer.sortingOrder = 2; })), one(all(outside, s => { s.main.startColor = solid(rgba(0.5, 1, 0.6, 0.6)); s.renderer.sortingOrder = 3; })),
    mask({ customRange: true, backOrder: 0, frontOrder: 1 }, s => { s.transform.position.x = -0.6; }), mask({ customRange: true, backOrder: 1, frontOrder: 2 }, s => { s.transform.position.x = 0.6; }), mask({ customRange: true, backOrder: 2, frontOrder: 3, sprite: LETTER, pixelsPerUnit: 64 }),
  ]);
  shot('range-cross', '不同範圍的遮罩交疊', [
    one(all(inside, s => { s.main.startColor = solid(rgba(1, 0.6, 0.5)); s.renderer.sortingOrder = 1; })), one(all(outside, s => { s.main.startColor = solid(rgba(0.5, 0.7, 1, 0.7)); s.renderer.sortingOrder = 2; })),
    mask({ customRange: true, backOrder: 0, frontOrder: 2 }, s => { s.transform.position.x = -0.6; }), mask({ customRange: true, backOrder: 1, frontOrder: 3 }, s => { s.transform.position.x = 0.6; }), mask({ sprite: LETTER, pixelsPerUnit: 90 }),
  ]);
}
