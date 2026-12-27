// Reads the Unity files of the PixelFX package directly: PixelFxAsset (.asset), TextureImporter (.png.meta), .prefab.
// Self-contained on purpose, so scripts/ can run it in Node as well.

export interface Sprite { page: string; x: number; y: number; w: number; h: number; pivotX: number; pivotY: number }
export interface Hit { time: number; freeze: number; shake: number; amplitude: number; push: number }
export interface FxAsset {
  id: string; displayName: string; description: string; frames: Sprite[]; pages: string[]; frameRate: number; loop: boolean;
  size: [number, number]; origin: [number, number]; previewFrame: number; pixelsPerUnit: number; hits: Hit[];
}
export type LoopMode = 'Auto' | 'Loop' | 'Once';
export type EndAction = 'None' | 'Hide' | 'Deactivate' | 'Destroy';
export interface PlayerSettings {
  playOnEnable: boolean; loopMode: LoopMode; speed: number; repeatDelay: number; whenFinished: EndAction;
  hitStop: boolean; hueShift: number; intensity: number; color: [number, number, number, number]; flipX: boolean; flipY: boolean;
}
export const LOOP_MODES: LoopMode[] = ['Auto', 'Loop', 'Once'];
export const END_ACTIONS: EndAction[] = ['None', 'Hide', 'Deactivate', 'Destroy'];

const line = (text: string, key: string) => {
  const m = text.match(new RegExp(`^ *(?:- )?${key}: *(.*)$`, 'm'));
  if (!m) throw new Error(`Unity 檔案缺少欄位 ${key}`);
  return m[1].trim();
};
/** A string field: YAML quotes the ones with special characters. */
const str = (text: string, key: string) => {
  const v = line(text, key);
  return v.startsWith("'") ? v.slice(1, -1).replaceAll("''", "'") : v.startsWith('"') ? JSON.parse(v) as string : v;
};
const num = (text: string, key: string) => {
  const v = Number(line(text, key));
  if (!Number.isFinite(v)) throw new Error(`Unity 欄位 ${key} 不是數字`);
  return v;
};
const vec = (text: string, key: string, axes: string) => {
  const s = line(text, key);
  return [...axes].map(a => Number(s.match(new RegExp(`\\b${a}: *([-\\d.eE+]+)`))?.[1] ?? NaN));
};

/** Sprites by internalID. The IDs are 64-bit, so they stay strings. */
export function parseTextureMeta(meta: string, page: string) {
  const sprites = new Map<string, Sprite>();
  const sheet = meta.slice(meta.indexOf('\n  spriteSheet:'), meta.indexOf('\n    nameFileIdTable:') + 1 || undefined);
  for (const s of sheet.split(/^    - serializedVersion: 2$/m).slice(1)) {
    const [pivotX, pivotY] = vec(s, 'pivot', 'xy');
    sprites.set(line(s, 'internalID'), { page, x: num(s, 'x'), y: num(s, 'y'), w: num(s, 'width'), h: num(s, 'height'), pivotX, pivotY });
  }
  return { guid: line(meta, 'guid'), pixelsPerUnit: num(meta, 'spritePixelsToUnits'), sprites };
}

/** `metas` are the .png.meta files next to the asset: every page of its sheet. */
export function parseFxAsset(asset: string, metas: { page: string; text: string }[]): FxAsset {
  const pages = new Map(metas.map(m => { const p = parseTextureMeta(m.text, m.page); return [p.guid, p] as const; }));
  const frames = [...asset.matchAll(/^  - \{fileID: (-?\d+), guid: ([0-9a-f]{32}), type: 3\}$/gm)].map(([, id, guid], i) => {
    const s = pages.get(guid)?.sprites.get(id);
    if (!s) throw new Error(`第 ${i} 格找不到 sprite ${guid}/${id}`);
    return s;
  });
  const hitText = asset.slice(asset.search(/^  hits:/m));
  return {
    id: line(asset, 'id'), displayName: str(asset, 'displayName'), description: str(asset, 'description'),
    frames, pages: metas.map(m => m.page), frameRate: num(asset, 'frameRate'), loop: num(asset, 'loop') === 1,
    size: vec(asset, 'size', 'xy') as [number, number], origin: vec(asset, 'origin', 'xy') as [number, number],
    previewFrame: num(asset, 'previewFrame'), pixelsPerUnit: [...pages.values()][0].pixelsPerUnit,
    hits: hitText.split(/^  - (?=time:)/m).slice(1).map(h => ({
      time: num(h, 'time'), freeze: num(h, 'freeze'), shake: num(h, 'shake'), amplitude: num(h, 'amplitude'), push: num(h, 'push'),
    })),
  };
}

export function parsePrefab(text: string): PlayerSettings {
  return {
    playOnEnable: num(text, 'playOnEnable') === 1, loopMode: LOOP_MODES[num(text, 'loopMode')], speed: num(text, 'speed'),
    repeatDelay: num(text, 'repeatDelay'), whenFinished: END_ACTIONS[num(text, 'whenFinished')], hitStop: num(text, 'hitStop') === 1,
    hueShift: num(text, 'hueShift'), intensity: num(text, 'intensity'),
    color: vec(text, 'm_Color', 'rgba') as PlayerSettings['color'], flipX: num(text, 'm_FlipX') === 1, flipY: num(text, 'm_FlipY') === 1,
  };
}

/** Where a sprite lands on the effect's canvas (pixels, y down), from its pivot as SpriteRenderer places it. */
export function spritePlacement(fx: Pick<FxAsset, 'origin'>, s: Sprite) {
  return { x: fx.origin[0] - s.pivotX * s.w, y: fx.origin[1] - (1 - s.pivotY) * s.h };
}
