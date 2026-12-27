// Draws a sprite like Unity's SpriteRenderer with the PixelFX/Sprite shader, at one screen pixel per effect pixel.
// Shader ported from PixelFxSprite.shader in BaronCyrus/PixelEffects (MIT, Copyright (c) 2026 BaronCyrus).
import { spritePlacement, type FxAsset, type PlayerSettings, type Sprite } from './unityAsset';

export type ColorSpace = 'Linear' | 'Gamma';

const VERT = `#version 300 es
uniform vec4 uRect, uUv; uniform vec2 uCanvas; uniform vec2 uFlip; uniform vec2 uOrigin; out vec2 vUv;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 p = uOrigin + (uRect.xy + q * uRect.zw - uOrigin) * uFlip;
  vUv = uUv.xy + q * uUv.zw;
  gl_Position = vec4(p / uCanvas * 2.0 - 1.0, 0, 1);
}`;
const SPRITE = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec4 uColor; uniform float uIntensity, uHueShift; in vec2 vUv; out vec4 o;
vec3 hue(vec3 c, float degrees) {
  float a = radians(degrees), s = sin(a), k = cos(a);
  const vec3 axis = vec3(0.57735);
  return c * k + cross(axis, c) * s + axis * dot(axis, c) * (1.0 - k);
}
void main() {
  vec4 c = texture(uTex, vUv);
  c.rgb = max(hue(c.rgb, uHueShift), 0.0);
  c.rgb *= uColor.rgb * (uColor.a * uIntensity);
  c.a *= uColor.a;
  o = c;
}`;
const OUTPUT = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform bool uEncode; in vec2 vUv; out vec4 o;
void main() {
  vec3 c = clamp(texture(uTex, vUv).rgb, 0.0, 1.0);
  if (uEncode) c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  o = vec4(c, 1);
}`;
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

export class SpriteView {
  readonly canvas = document.createElement('canvas');
  private gl: WebGL2RenderingContext;
  private sprite: WebGLProgram;
  private output: WebGLProgram;
  private fbo: WebGLFramebuffer;
  private target: WebGLTexture | null = null;
  private targetKey = '';
  private bitmaps = new Map<string, ImageBitmap>();
  private textures = new Map<string, WebGLTexture>();

  constructor() {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('這個瀏覽器不支援 WebGL 2');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('顯示卡不支援 HDR 畫布，無法模擬 Linear 色彩空間');
    this.gl = gl;
    this.sprite = this.program(SPRITE);
    this.output = this.program(OUTPUT);
    this.fbo = gl.createFramebuffer()!;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  private program(fragment: string) {
    const gl = this.gl, p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    return p;
  }

  private texture(format: number, w: number, h: number) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Replaces the sheets. They hold colour under zero alpha, so the browser must not premultiply them. */
  setPages(pages: Map<string, ImageBitmap>) {
    this.textures.forEach(t => this.gl.deleteTexture(t));
    this.textures.clear();
    this.bitmaps.forEach(b => b.close());
    this.bitmaps = pages;
  }

  /** The same sheet is an sRGB texture in a Linear project and a plain one in a Gamma project. */
  private page(name: string, space: ColorSpace) {
    const key = `${space}:${name}`, gl = this.gl;
    let t = this.textures.get(key);
    if (!t) {
      const b = this.bitmaps.get(name)!;
      t = this.texture(space === 'Linear' ? gl.SRGB8_ALPHA8 : gl.RGBA8, b.width, b.height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, b);
      this.textures.set(key, t);
    }
    return t;
  }

  draw(fx: FxAsset, sprite: Sprite | null, s: PlayerSettings, space: ColorSpace, background: [number, number, number]) {
    const gl = this.gl, [w, h] = fx.size, linear = space === 'Linear', conv = (v: number) => (linear ? toLinear(v) : v);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    const key = `${space}:${w}x${h}`;
    if (key !== this.targetKey) {
      gl.deleteTexture(this.target);
      this.target = this.texture(linear ? gl.RGBA16F : gl.RGBA8, w, h);
      this.targetKey = key;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.target, 0);
    }
    const [r, g, b] = background.map(conv);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const set = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);
    const quad = (p: WebGLProgram, x: number, y: number, qw: number, qh: number, uv: number[], flip = [1, 1], origin = [0, 0]) => {
      gl.uniform4f(set(p, 'uRect'), x, y, qw, qh);
      gl.uniform4fv(set(p, 'uUv'), uv);
      gl.uniform2f(set(p, 'uCanvas'), w, h);
      gl.uniform2fv(set(p, 'uFlip'), flip);
      gl.uniform2fv(set(p, 'uOrigin'), origin);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    if (sprite) {
      const p = this.sprite, img = this.bitmaps.get(sprite.page)!, at = spritePlacement(fx, sprite);
      gl.useProgram(p);
      gl.bindTexture(gl.TEXTURE_2D, this.page(sprite.page, space));
      gl.uniform4f(set(p, 'uColor'), conv(s.color[0]), conv(s.color[1]), conv(s.color[2]), s.color[3]);
      gl.uniform1f(set(p, 'uIntensity'), s.intensity);
      gl.uniform1f(set(p, 'uHueShift'), s.hueShift);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // Blend One OneMinusSrcAlpha
      // GL's y runs up like Unity's; images are uploaded top row first, so v runs down
      const top = (img.height - sprite.y - sprite.h) / img.height;
      quad(p, Math.round(at.x), h - Math.round(at.y) - sprite.h, sprite.w, sprite.h,
        [sprite.x / img.width, top + sprite.h / img.height, sprite.w / img.width, -sprite.h / img.height],
        [s.flipX ? -1 : 1, s.flipY ? -1 : 1], [fx.origin[0], h - fx.origin[1]]);
      gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.output);
    gl.bindTexture(gl.TEXTURE_2D, this.target);
    gl.uniform1i(set(this.output, 'uEncode'), linear ? 1 : 0);
    quad(this.output, 0, 0, w, h, [0, 0, 1, 1]);
  }

  /** What is on screen: RGBA bytes, top row first. */
  read() {
    const gl = this.gl, { width: w, height: h } = this.canvas, raw = new Uint8Array(w * h * 4), out = new Uint8ClampedArray(raw.length);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    for (let y = 0; y < h; y++) out.set(raw.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    return out;
  }
}
