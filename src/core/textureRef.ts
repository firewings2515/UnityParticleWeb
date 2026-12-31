// How Unity reads a texture is part of the reference to it, as parameters of the data: URL, which any decoder skips:
// data:image/png;wrapu=clamp;filter=point;mips=0;base64,... Without them it is Unity's defaults for a new texture.

export const WRAP_MODES = ['Repeat', 'Clamp', 'Mirror', 'MirrorOnce'] as const;
export const FILTER_MODES = ['Bilinear', 'Point', 'Trilinear'] as const;
export interface TextureLook { wrapU: (typeof WRAP_MODES)[number]; wrapV: (typeof WRAP_MODES)[number]; filter: (typeof FILTER_MODES)[number]; mips: boolean; /** Aniso Level, 1 to 16: how sharp it stays on what is seen from the side. */ aniso: number; /** Six pictures side by side, for the sides of a cube: +X, -X, +Y, -Y, +Z, -Z. */ cube: boolean }

export const IMAGE_REF = /^data:image\/(png|jpeg|webp)((?:;(?:wrapu|wrapv)=(?:repeat|clamp|mirror|mirroronce)|;filter=(?:bilinear|point|trilinear)|;mips=[01]|;aniso=(?:[2-9]|1[0-6])|;cube=1)*);base64,([\w+/=]+)$/;

/** Only the head is looked at: the rest may be megabytes. */
export function lookOf(ref: string): TextureLook {
  const head = ref.startsWith('data:') ? ref.slice(0, ref.indexOf(',')) : '';
  const say = (key: string) => new RegExp(`;${key}=(\\w+)`).exec(head)?.[1];
  const one = <T extends string>(all: readonly T[], key: string) => all.find(m => m.toLowerCase() === say(key)) ?? all[0];
  return { wrapU: one(WRAP_MODES, 'wrapu'), wrapV: one(WRAP_MODES, 'wrapv'), filter: one(FILTER_MODES, 'filter'), mips: say('mips') !== '0', aniso: Math.min(16, Math.max(1, Number(say('aniso')) || 1)), cube: say('cube') === '1' };
}

export function withLook(ref: string, look: Partial<TextureLook>): string {
  if (!ref.startsWith('data:image/')) return ref;
  const l = { ...lookOf(ref), ...look }, at = ref.indexOf(',');
  return ref.slice(0, at).split(';')[0]
    + (l.wrapU === 'Repeat' ? '' : `;wrapu=${l.wrapU.toLowerCase()}`) + (l.wrapV === 'Repeat' ? '' : `;wrapv=${l.wrapV.toLowerCase()}`)
    + (l.filter === 'Bilinear' ? '' : `;filter=${l.filter.toLowerCase()}`) + (l.mips ? '' : ';mips=0') + (l.aniso > 1 ? `;aniso=${l.aniso}` : '') + (l.cube ? ';cube=1' : '') + ';base64' + ref.slice(at);
}
