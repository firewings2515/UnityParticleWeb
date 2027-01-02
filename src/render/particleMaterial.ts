import * as THREE from 'three';
import { ALIGNMENTS, COLOR_MODES, RENDER_MODES } from '../core/types';
import type { MaterialConfig, ParticleSystemConfig } from '../core/types';
import { sheetOf } from '../core/defaults';
import type { Space } from '../core/hierarchy';
import { turnScale, type Quat } from '../core/math';
import { getMesh, meshesOf, meshSize } from '../core/meshes';
import { sceneUniforms } from './scenePass';
import { getTexture, hasBlocks } from './textures';
import { sheetSize, spriteTable } from './spriteTable';

// Written from Unity's public URP "Particles Unlit" documentation and from
// measuring its output (docs/unity/), not from its shader source. Output is linear HDR; the viewport does tone mapping and sRGB.

export const vertexShader = /* glsl */ `
in vec4 iPosBlend;
in vec3 iVelocity;
in vec4 iMisc;
in vec4 iColor;
in vec4 iExtra;
in vec4 iMesh;
uniform int uMode;
uniform bool uRaw;           // colours reach the shader as they are
uniform int uAlign;
uniform bool uRoll, uLocal, uEuler, uAligned;
uniform vec3 uPivot;         // of a mesh: already times its size
uniform vec4 uEnds;          // where the vertices of each of them end
// Every particle carries all the meshes, and only its own shows.
int which() { return int(iExtra.w / 8.0); }
bool foreign() { int k = which(); return uMode == 4 && (float(gl_VertexID) >= uEnds[k] || k > 0 && float(gl_VertexID) < uEnds[k - 1]); }
uniform bool uWhole;         // aligned to a system whose parents scale it: all of uMatrix counts, which may shear
uniform mat3 uMatrix;
uniform mat3 uTurn;      // rotation of the system, in Unity's axes
uniform bool uInstanced;      // Enable Mesh GPU Instancing
uniform vec2 uTiles;
uniform bool uCut;            // into sprites instead of tiles
uniform sampler2D uSprites;   // for each: where on the sheet; size and distance of the middle from the pivot
uniform vec2 uStretch;   // velocity scale, length scale
uniform vec2 uSizeLimit; // fractions of the viewport height
uniform vec3 uScale;     // of the transform
out vec2 vUv;
out vec2 vUvNext;
out float vBlend;
out vec4 vColor;
attribute vec4 tangent; // w is 2 where the mesh has none
// Of a mesh: its second and third set of coordinates; the fourth, and its colour with two bytes to a number.
in vec4 iSets, iMore;
out vec3 vTangent, vBitangent; // not for trails
#ifndef BYTES
#define BYTES false
#endif
#ifndef OWN_SHADER
#define OWN_SHADER false
#endif
out vec3 vLook;    // towards the camera, made even at the vertices as Unity does
out vec3 vNormal;  // in Unity's world, like vWorld
out vec3 vWorld;
out float vDepth;  // in front of the camera
uniform float uFlat;
vec3 vAlong; // the way of U, for shaders of the effect's own

vec2 tileUv(vec2 uv, float frame) {
  if (uCut && uMode == 4) return uv; // measured: a mesh gets the whole sheet
  float col = mod(frame, uTiles.x), row = floor(frame / uTiles.x);
  // A mesh is mirrored itself.
  vec2 at = uMode == 4 ? uv : vec2(mod(iExtra.w, 2.0) > 0.5 ? 1.0 - uv.x : uv.x, mod(iExtra.w, 4.0) > 1.5 ? 1.0 - uv.y : uv.y);
  if (uCut) { vec4 r = texelFetch(uSprites, ivec2(int(frame), 0), 0); return r.xy + at * r.zw; }
  return vec2((col + at.x) / uTiles.x, 1.0 - (row + 1.0 - at.y) / uTiles.y);
}

// Unity scales a finished billboard along the axes of the world, wherever the camera looks (measured, docs/unity/).
vec3 scaled(vec3 view) {
  return uScale == vec3(1.0) ? view : mat3(viewMatrix) * (uScale * (transpose(mat3(viewMatrix)) * view));
}

const vec3 FLIP = vec3(1.0, 1.0, -1.0);
bool parallel() { return projectionMatrix[3][3] == 1.0; }
// From the axes of a mesh to the world, for places and for normals.
mat3 grown(mat3 basis) { return uWhole ? uMatrix : basis * mat3(uScale.x, 0.0, 0.0, 0.0, uScale.y, 0.0, 0.0, 0.0, uScale.z); }
mat3 grownNormal(mat3 basis) { return uWhole ? transpose(inverse(uMatrix)) : basis * mat3(1.0 / uScale.x, 0.0, 0.0, 0.0, 1.0 / uScale.y, 0.0, 0.0, 0.0, 1.0 / uScale.z); }
// Axes a billboard is laid out in, by Render Alignment, in Unity's world (measured, docs/unity/).
mat3 axes(vec3 center) {
  if (uAlign == 1) return mat3(1.0);
  if (uAlign == 2) return uTurn;
  if (uAlign == 4) {
    // "Up" is forward in simulation space. Along it Unity falls back to the x axis of the world, which flattens the billboard.
    if (uMode != 4 && uLocal) {
      // Laid out in simulation space, and what comes of it in the world is only set upright again.
      vec3 ahead = inverse(uMatrix) * iVelocity, side = cross(vec3(0.0, 0.0, 1.0), dot(ahead, ahead) > 1e-12 ? normalize(ahead) : vec3(0.0, 0.0, 1.0));
      vec3 z = normalize(dot(ahead, ahead) > 1e-12 ? iVelocity : uMatrix[2]), x = length(side) > 1e-5 ? normalize(uMatrix * side) : vec3(1.0, 0.0, 0.0);
      return mat3(x, cross(z, x), z);
    }
    vec3 up = uMode == 4 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
    vec3 f = dot(iVelocity, iVelocity) > 1e-12 ? normalize(iVelocity) : uMode == 4 ? vec3(0.0, 0.0, 1.0) : up, r = cross(up, f);
    float l = length(r);
    r = l > 1e-5 ? r / l : vec3(1.0, 0.0, 0.0);
    return mat3(r, cross(f, r), f);
  }
  vec3 up = FLIP * vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 ahead = -FLIP * vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  if (!uRoll) { vec3 side = vec3(ahead.z, 0.0, -ahead.x); if (dot(side, side) > 1e-8) up = cross(ahead, normalize(side)); }
  vec3 f = uAlign == 3 ? normalize(center - FLIP * cameraPosition) : ahead;
  vec3 r = cross(up, f);
  float l = length(r);
  r = l > 1e-4 ? r / l : FLIP * vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  return mat3(r, cross(f, r), uAlign == 3 || uMode == 4 ? f : -f);
}
// About z, then x, then y.
vec3 turned(vec3 v, float way) {
  vec3 s = sin(way * vec3(iExtra.yz, iMisc.y)), c = cos(vec3(iExtra.yz, iMisc.y));
  v = vec3(c.z * v.x - s.z * v.y, s.z * v.x + c.z * v.y, v.z);
  v = vec3(v.x, c.x * v.y - s.x * v.z, s.x * v.y + c.x * v.z);
  return vec3(c.y * v.x + s.y * v.z, v.y, c.y * v.z - s.y * v.x);
}

vec3 straight(vec3 v) { float l = length(v); return l > 0.0 ? v / l : v; }

// A billboard's normal, from the ways to its upper corners and to this one, mixed by Normal Direction (measured, docs/unity/).
vec3 cornered(vec3 left, vec3 right, vec3 corner, float most) {
  float t = most * cos(uFlat * 1.57079633);
  return cross(normalize(left), normalize(right)) * (1.0 - t) + normalize(corner) * t;
}

void main() {
  vTangent = vBitangent = vec3(0.0);
  // Unity is left-handed (+Z forward); three.js is right-handed.
  vec3 world = vec3(iPosBlend.xy, -iPosBlend.z);
  vec3 vel = vec3(iVelocity.xy, -iVelocity.z);
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vec2 size = vec2(iMisc.x, iExtra.x);
  // A sprite is as large as its share of the first one says, around its pivot.
  vec4 cut = uCut && uMode != 4 ? texelFetch(uSprites, ivec2(int(iMisc.z), 1), 0) : vec4(1.0, 1.0, 0.0, 0.0);
  vec2 quad = position.xy * cut.xy, pin = uPivot.xy + cut.zw * cut.xy;
  float s = sin(-iMisc.y), c = cos(iMisc.y); // positive rotation is clockwise
  // Horizontal and vertical ones: sized after turning, and the pivot follows a turn of its own (measured, docs/unity/).
  vec2 corner = ((mat2(c, s, -s, c) * position.xy) * cut.xy * 0.70710678 + pin * vec2(cos(iMisc.y + 0.78539816), sin(iMisc.y + 0.78539816))) * size;

  if (uMode == 0) {
    // Only the scale along x counts for the limits.
    float perUnit = projectionMatrix[1][1] * 0.5 / (parallel() ? 1.0 : max(0.001, -mv.z)) * max(1e-6, abs(uScale.x));
    float widest = max(size.x * cut.x, size.y * cut.y), limit = widest > 0.0 ? clamp(widest * perUnit, uSizeLimit.x, max(uSizeLimit.x, uSizeLimit.y)) / perUnit / widest : 1.0;
    vec3 at = turned(vec3(quad * size * limit + pin * size, uPivot.z * size.x), -1.0); // the other way round
    mat3 basis = axes(iPosBlend.xyz);
    // Along the axes of the world, or those of the billboard where every particle has its own.
    mat3 to = uWhole || uAlign >= 3 ? grown(basis) : mat3(uScale * basis[0], uScale * basis[1], uScale * basis[2]);
    vec3 across = to * turned(vec3(1.0, 0.0, 0.0), -1.0), upward = to * turned(vec3(0.0, 1.0, 0.0), -1.0);
    vNormal = cornered(upward * size.y - across * size.x, upward * size.y + across * size.x, (across * position.x * size.x + upward * position.y * size.y) * 2.0, 0.70710678);
    vAlong = normalize(across);
    vec3 off = to * at;
    mv = viewMatrix * vec4(world + FLIP * off, 1.0);
  } else if (uMode == 4) {
    vec3 mirror = vec3(mod(iExtra.w, 2.0) > 0.5 ? -1.0 : 1.0, mod(iExtra.w, 4.0) > 1.5 ? -1.0 : 1.0, mod(iExtra.w, 8.0) > 3.5 ? -1.0 : 1.0);
    vec3 at = (position + FLIP * uPivot) * mirror * vec3(size, iMesh.w);
    // With one angle per axis as a billboard, else about an axis of its own.
    if (uEuler) at = turned(at, uAligned ? -1.0 : 1.0);
    else { float a = iMisc.y; at = at * cos(a) + cross(iMesh.xyz, at) * sin(a) + iMesh.xyz * dot(iMesh.xyz, at) * (1.0 - cos(a)); }
    mat3 basis = axes(iPosBlend.xyz);
    mv = viewMatrix * vec4(world + FLIP * (grown(basis) * at), 1.0);
    // Along an axis without any extent hardly anything is left of a direction (measured).
    vec3 whole = vec3(size, iMesh.w), under = vec3(whole.x > 1e-6 ? 1.0 / whole.x : 1e-6, whole.y > 1e-6 ? 1.0 / whole.y : 1e-6, whole.z > 1e-6 ? 1.0 / whole.z : 1e-6);
    vec3 n = normal * mirror * under;
    if (uEuler) n = turned(n, uAligned ? -1.0 : 1.0);
    else { float a = iMisc.y; n = n * cos(a) + cross(iMesh.xyz, n) * sin(a) + iMesh.xyz * dot(iMesh.xyz, n) * (1.0 - cos(a)); }
    // One without normals gets this, whichever way it is turned.
    vNormal = normal == vec3(0.0) ? vec3(0.0, 0.0, 1.0) : straight(grownNormal(basis) * n);
    vec3 along = tangent.xyz * mirror * vec3(size, iMesh.w), along2 = tangent.xyz * mirror * under;
    if (uEuler) { along = turned(along, uAligned ? -1.0 : 1.0); along2 = turned(along2, uAligned ? -1.0 : 1.0); }
    else { float a = iMisc.y; along = along * cos(a) + cross(iMesh.xyz, along) * sin(a) + iMesh.xyz * dot(iMesh.xyz, along) * (1.0 - cos(a)); along2 = along2 * cos(a) + cross(iMesh.xyz, along2) * sin(a) + iMesh.xyz * dot(iMesh.xyz, along2) * (1.0 - cos(a)); }
    vAlong = straight(grownNormal(basis) * along2);
    vTangent = straight(grown(basis) * along);
    if (!OWN_SHADER && !uInstanced) vTangent = vAlong;
    vBitangent = cross(vNormal, vTangent) * min(tangent.w, 1.0) * (OWN_SHADER || uScale.x * uScale.y * uScale.z >= 0.0 ? 1.0 : -1.0);
    // URP's own turn the matrix of each particle round, which then has no way back: they come out black.
    if (!OWN_SHADER && uInstanced && min(whole.x, min(whole.y, whole.z)) <= 1e-6) vNormal = vec3(0.0);
  } else if (uMode == 1) {
    vec3 v = mat3(viewMatrix) * vel;
    float speed = length(v);
    vec3 along = speed > 1e-4 ? v / speed : vec3(0.0, 1.0, 0.0);
    // Across the motion on screen, and always parallel to the screen.
    vec3 side = vec3(cross(along, normalize(mv.xyz)).xy, 0.0);
    float l = length(side);
    side = l > 1e-4 ? side / l : vec3(1.0, 0.0, 0.0);
    float len = size.y * cut.y * uStretch.y * uScale.x + speed * uStretch.x;
    // Unity lays the texture with +U pointing against the motion.
    // What stands still does not show.
    if (speed < 1e-4) size = vec2(0.0);
    mv.xyz -= along * (position.x + 0.5) * len + scaled(side * position.y * size.x * cut.x) + side * uPivot.x * size.x * cut.x * uScale.x - along * 2.0 * uPivot.y * size.y * cut.y * uScale.y;
    // Its corners count as if turned by 45 degrees.
    mat3 back = mat3(transpose(viewMatrix));
    vec3 upward = FLIP * (back * -scaled(side)), onward = FLIP * (back * -along);
    vAlong = onward;
    vNormal = cornered(upward, onward, uv.x + uv.y > 1.5 ? onward : uv.y > 0.5 ? upward : uv.x > 0.5 ? -upward : -onward, 1.0);
  } else if (uMode == 2) {
    // Unity draws horizontal and vertical billboards at sqrt(1/2) of the particle size.
    mv = viewMatrix * vec4(world + uScale * vec3(corner.x, uPivot.z * size.x, -corner.y), 1.0);
    vec2 left = mat2(c, s, -s, c) * vec2(-0.5, 0.5) * size, over = mat2(c, s, -s, c) * vec2(0.5, 0.5) * size, way = mat2(c, s, -s, c) * position.xy * size;
    vAlong = normalize(uScale * vec3(over.x - left.x, 0.0, over.y - left.y));
    vNormal = cornered(uScale * vec3(left.x, 0.0, left.y), uScale * vec3(over.x, 0.0, over.y), uScale * vec3(way.x, 0.0, way.y), 1.0);
  } else {
    // Not the camera's right: Unity's axis turns away from it as the camera pitches (measured, docs/unity/).
    // Row 2 of the view matrix is the backward direction; three.js z is Unity's -z.
    vec3 back = vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]);
    float flat_ = length(back);
    vec3 right = flat_ > 1e-4 ? normalize(vec3(back.z, 0.0, -back.x / flat_)) : vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]);
    mv = viewMatrix * vec4(world + uScale * (right * corner.x + vec3(0.0, corner.y, 0.0) + vec3(-right.z, 0.0, right.x) * uPivot.z * size.x), 1.0);
    vec2 left = mat2(c, s, -s, c) * vec2(-0.5, 0.5) * size, over = mat2(c, s, -s, c) * vec2(0.5, 0.5) * size, way = mat2(c, s, -s, c) * position.xy * size;
    vAlong = normalize(FLIP * uScale * (right * (over.x - left.x) + vec3(0.0, over.y - left.y, 0.0)));
    vNormal = cornered(FLIP * uScale * (right * left.x + vec3(0.0, left.y, 0.0)), FLIP * uScale * (right * over.x + vec3(0.0, over.y, 0.0)), FLIP * uScale * (right * way.x + vec3(0.0, way.y, 0.0)), 1.0);
  }
  if (!OWN_SHADER) vNormal = normalize(vNormal); // URP's shaders do so before they mix it between the vertices
  // A mirrored picture takes them along.
  if (uMode != 4) { vTangent = mod(iExtra.w, 2.0) > 0.5 ? -vAlong : vAlong; vBitangent = cross(vNormal, vAlong) * (mod(iExtra.w, 4.0) > 1.5 ? 1.0 : -1.0); }
  vWorld = FLIP * (inverse(viewMatrix) * mv).xyz;
  vLook = parallel() ? FLIP * vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(FLIP * cameraPosition - vWorld);
  vDepth = -mv.z;
  gl_Position = foreign() ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * mv;
  vUv = tileUv(uv, iMisc.z);
  vUvNext = tileUv(uMode == 4 ? iSets.xy : uv, iMisc.w);
  vBlend = iPosBlend.w;
  // Unity multiplies particle colours in gamma space, then converts to linear. Both times it keeps 8 bits (measured, docs/unity/).
  vec4 c8 = clamp(iColor, 0.0, 1.0);
  if (uRaw) vColor = vec4(floor(c8.rgb * 255.0 + 0.5) / 255.0, c8.a);
  else vColor = vec4(floor(mix(c8.rgb / 12.92, pow((c8.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, c8.rgb)) * 255.0 + 0.5) / 255.0, c8.a);
  if (uMode == 4) {
    vec4 painted = vec4(floor(iMore.z / 256.0), mod(iMore.z, 256.0), floor(iMore.w / 256.0), mod(iMore.w, 256.0));
    // Where Unity multiplies ahead of the shader it keeps 8 bits once more; linear ones it rounds down (measured).
    vColor = BYTES ? floor(vColor * painted + (uRaw ? 0.5 : 0.001)) / 255.0 : vColor * painted / 255.0;
  }
}`;

export const trailShader = /* glsl */ `
in vec4 color;
uniform bool uRaw;
out vec2 vUv;
out vec2 vUvNext;
out float vBlend;
out vec4 vColor;
out vec3 vNormal, vWorld, vTangent, vBitangent, vLook;
out float vDepth;
void main() {
  vec4 mv = viewMatrix * vec4(position.xy, -position.z, 1.0);
  gl_Position = projectionMatrix * mv;
  vLook = projectionMatrix[3][3] == 1.0 ? vec3(viewMatrix[0][2], viewMatrix[1][2], -viewMatrix[2][2]) : normalize(vec3(cameraPosition.xy, -cameraPosition.z) - position);
  vWorld = position; vDepth = -mv.z;
  vTangent = vBitangent = vec3(0.0);
  vNormal = vec3(viewMatrix[0][2], viewMatrix[1][2], -viewMatrix[2][2]);
  vUv = vUvNext = uv;
  vBlend = 0.0;
  if (uRaw) vColor = color;
  else vColor = vec4(mix(color.rgb / 12.92, pow((max(color.rgb, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, color.rgb)), color.a);
}`;

const fragmentShader = /* glsl */ `
uniform sampler2D uBaseMap;
uniform sampler2D uEmissionMap;
uniform vec4 uBaseColor;
uniform vec3 uEmission;
uniform int uColorMode;
uniform float uCutoff;
uniform bool uClip, uEmissive, uFlipbook, uModulate, uOpaque, uSprite;
uniform float uHueShift, uIntensity;
uniform int uLit; // 0 no, 1 Simple Lit, 2 Lit
uniform bool uSoftOn, uFadeOn, uDistort, uHasNormal, uHasSpecular, uHighlights, uPreserve;
uniform vec2 uSoft, uFade, uDistortion; // near and far; strength and blend
uniform float uNormalScale, uMetallic, uSmoothness;
/** Unity packs x into alpha. */
uniform bool uPacked;
uniform vec3 uSpecularColor;
uniform sampler2D uNormalMap, uSpecularMap, uSceneDepth, uSceneColor;
uniform vec2 uScreen, uNearFar;
uniform bool uParallel;
uniform vec3 uLightDir, uLightColor;
uniform vec4 uSH[7];
uniform samplerCube uMirror;
in vec3 vNormal, vWorld, vTangent, vBitangent, vLook;
in float vDepth;
in vec2 vUv;
in vec2 vUvNext;
in float vBlend;
in vec4 vColor;
out vec4 fragColor;

vec4 sampleSheet(sampler2D map) {
  vec4 a = texture(map, vUv);
  return uFlipbook ? mix(a, texture(map, vUvNext), vBlend) : a;
}
vec3 toHsv(vec3 c) {
  vec4 p = mix(vec4(c.bg, -1.0, 2.0 / 3.0), vec4(c.gb, 0.0, -1.0 / 3.0), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-6)), d / (q.x + 1e-6), q.x);
}
vec3 toRgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
vec3 combine(vec3 m, vec3 p) {
  if (uColorMode == 1) return m + p;
  if (uColorMode == 2) return m - p;
  if (uColorMode == 3) return mix(2.0 * m * p, 1.0 - 2.0 * (1.0 - m) * (1.0 - p), step(0.5, m));
  if (uColorMode == 4) { vec3 h = toHsv(p), k = toHsv(m); return toRgb(vec3(h.xy, k.z)); }
  if (uColorMode == 5) return abs(m - p);
  return m * p;
}

// PixelFX/Sprite, ported from BaronCyrus/PixelEffects (MIT, Copyright (c) 2026 BaronCyrus). The texture is
// premultiplied with additive glow stored under zero alpha.
vec4 pixelfxSprite() {
  vec4 c = texture(uBaseMap, vUv), tint = vColor * uBaseColor;
  float a = radians(uHueShift), s = sin(a), k = cos(a);
  const vec3 axis = vec3(0.57735);
  c.rgb = max(c.rgb * k + cross(axis, c.rgb) * s + axis * dot(axis, c.rgb) * (1.0 - k), 0.0);
  return vec4(c.rgb * tint.rgb * (tint.a * uIntensity), c.a * tint.a);
}

vec3 ambient(vec3 n) {
  vec4 a = vec4(n, 1.0), b = n.xyzz * n.yzzx;
  return vec3(dot(uSH[0], a), dot(uSH[1], a), dot(uSH[2], a)) + vec3(dot(uSH[3], b), dot(uSH[4], b), dot(uSH[5], b)) + uSH[6].rgb * (n.x * n.x - n.y * n.y);
}

// One directional light and what comes from everywhere. Lit follows the approximation of GGX in Unity's talk
// "Optimizing PBR for Mobile" (SIGGRAPH 2015), Simple Lit is Blinn-Phong; checked against Unity's output.
vec3 lit(vec4 c, vec3 bump) {
  if (vNormal == vec3(0.0)) return vec3(0.0);
  vec3 n = normalize(vNormal), look = normalize(vLook);
  if (uHasNormal) {
    vec3 px = dFdx(vWorld), py = dFdy(vWorld);
    vec2 ux = dFdx(vUv), uy = dFdy(vUv);
    vec3 t = px * uy.y - py * ux.y, b = py * ux.x - px * uy.x;
    float turn = ux.x * uy.y - uy.x * ux.y < 0.0 ? -1.0 : 1.0;
    t = normalize(t * turn - n * dot(n, t * turn));
    b = normalize(b * turn - n * dot(n, b * turn));
    // Mixed between vertices as they are.
    if (vTangent != vec3(0.0)) { t = vTangent; b = vBitangent; n = vNormal; }
    n = normalize(t * bump.x + b * bump.y + n * bump.z);
  }
  vec4 map = uHasSpecular ? sampleSheet(uSpecularMap) : vec4(1.0);
  vec3 h = normalize(uLightDir + look);
  float nl = clamp(dot(n, uLightDir), 0.0, 1.0), nh = clamp(dot(n, h), 0.0, 1.0), lh = clamp(dot(uLightDir, h), 0.0, 1.0), smoothness = uLit == 1 && uHasSpecular ? map.a : uSmoothness * map.a;
  if (uLit == 1) {
    vec3 shine = uHighlights ? uSpecularColor * map.rgb * pow(nh, exp2(10.0 * smoothness + 1.0)) : vec3(0.0);
    return c.rgb * (ambient(n) + uLightColor * nl) + uLightColor * shine;
  }
  float metallic = uHasSpecular ? map.r : uMetallic, rough = max((1.0 - smoothness) * (1.0 - smoothness), 0.0078125);
  vec3 diffuse = c.rgb * 0.96 * (1.0 - metallic) * (uPreserve ? c.a : 1.0), mirror = mix(vec3(0.04), c.rgb, metallic);
  float d = nh * nh * (rough * rough - 1.0) + 1.00001;
  float shine = rough * rough / (d * d * max(0.1, lh * lh) * (rough * 4.0 + 2.0));
  float rim = 1.0 - clamp(dot(n, look), 0.0, 1.0), dull = 1.0 - smoothness;
  rim *= rim; rim *= rim;
  vec3 seen = textureLod(uMirror, reflect(-look, n), dull * (1.7 - 0.7 * dull) * 6.0).rgb;
  vec3 around = seen / (max(dull * dull, 0.0078125) * max(dull * dull, 0.0078125) + 1.0) * mix(mirror, vec3(clamp(smoothness + 1.0 - 0.96 * (1.0 - metallic), 0.0, 1.0)), rim);
  return diffuse * ambient(n) + around + (diffuse + mirror * shine) * uLightColor * nl;
}

void main() {
  if (uSprite) { fragColor = pixelfxSprite(); return; }
  vec4 base = sampleSheet(uBaseMap) * uBaseColor;
  vec4 c = vec4(combine(base.rgb, vColor.rgb), base.a * vColor.a);
  if (uClip && c.a < uCutoff) discard;
  if (uModulate) c.rgb = mix(vec3(1.0), c.rgb, c.a);
  vec3 bump = vec3(0.0, 0.0, 1.0);
  if (uHasNormal) { vec4 packed_ = sampleSheet(uNormalMap); bump.xy = vec2(packed_.x * (uPacked ? packed_.w : 1.0), packed_.y) * 2.0 - 1.0; bump.z = sqrt(1.0 - clamp(dot(bump.xy, bump.xy), 0.0, 1.0)); if (uLit == 2) bump.xy *= uNormalScale; }
  float fade = 1.0;
  vec2 screen = gl_FragCoord.xy / uScreen;
  if (uSoftOn) {
    float d = texture(uSceneDepth, screen).r, z = d * 2.0 - 1.0, there = uParallel ? mix(uNearFar.x, uNearFar.y, d) : 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x));
    fade *= clamp((there - uSoft.x - vDepth) / max(1e-5, uSoft.y - uSoft.x), 0.0, 1.0);
  }
  // Measured: with Multiply, this blends towards white once more.
  if (uSoftOn) { c.a *= fade; if (uModulate) c.rgb = mix(vec3(1.0), c.rgb, c.a); fade = 1.0; }
  // Measured: under an orthographic camera URP reads the depth as if it were in perspective, so nearly everything counts as right in front.
  float ahead = uParallel ? 1.0 / mix(1.0 / uNearFar.x, 1.0 / uNearFar.y, (vDepth - uNearFar.x) / (uNearFar.y - uNearFar.x)) : vDepth;
  if (uFadeOn) fade *= clamp((ahead - uFade.x) / max(1e-5, uFade.y - uFade.x), 0.0, 1.0);
  if (uFadeOn) c.a *= fade;
  if (uDistort) c.rgb = mix(texture(uSceneColor, screen + bump.xy * uDistortion.x * 0.1 * c.a).rgb, c.rgb, clamp(c.a - uDistortion.y, 0.0, 1.0));
  vec3 glow = uEmissive ? sampleSheet(uEmissionMap).rgb * uEmission : vec3(0.0);
  if (uLit > 0) c.rgb = lit(c, bump);
  c.rgb += glow;
  fragColor = vec4(c.rgb, uOpaque ? 1.0 : c.a);
}`;

const BLEND: Record<string, [THREE.BlendingSrcFactor, THREE.BlendingDstFactor]> = {
  Alpha: [THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor],
  Premultiply: [THREE.OneFactor, THREE.OneMinusSrcAlphaFactor],
  Additive: [THREE.SrcAlphaFactor, THREE.OneFactor],
  Multiply: [THREE.DstColorFactor, THREE.ZeroFactor],
};

export function createParticleMaterial(trail = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: trail ? trailShader : vertexShader, fragmentShader,
    uniforms: {
      uMode: { value: 0 }, uEnds: { value: new THREE.Vector4() }, uRaw: { value: false }, uTiles: { value: new THREE.Vector2(1, 1) }, uInstanced: { value: true }, uCut: { value: false }, uSprites: { value: null },
      uStretch: { value: new THREE.Vector2() }, uSizeLimit: { value: new THREE.Vector2(0, 0.5) }, uScale: { value: new THREE.Vector3(1, 1, 1) },
      uAlign: { value: 0 }, uRoll: { value: true }, uLocal: { value: true }, uEuler: { value: false }, uAligned: { value: false }, uPivot: { value: new THREE.Vector3() }, uTurn: { value: new THREE.Matrix3() }, uWhole: { value: false }, uMatrix: { value: new THREE.Matrix3() },
      uBaseMap: { value: null }, uEmissionMap: { value: null }, uBaseColor: { value: new THREE.Vector4(1, 1, 1, 1) },
      uEmission: { value: new THREE.Vector3() }, uColorMode: { value: 0 }, uCutoff: { value: 0.5 },
      uClip: { value: false }, uEmissive: { value: false }, uFlipbook: { value: false },
      uModulate: { value: false }, uOpaque: { value: false },
      uFlat: { value: 1 }, uLit: { value: 0 }, uSoftOn: { value: false }, uFadeOn: { value: false }, uDistort: { value: false }, uHasNormal: { value: false }, uHasSpecular: { value: false }, uHighlights: { value: true }, uPreserve: { value: false },
      uSoft: { value: new THREE.Vector2() }, uFade: { value: new THREE.Vector2() }, uDistortion: { value: new THREE.Vector2() }, uNormalScale: { value: 1 }, uMetallic: { value: 0 }, uSmoothness: { value: 0.5 },
      uSpecularColor: { value: new THREE.Vector3(1, 1, 1) }, uNormalMap: { value: null }, uPacked: { value: false }, uSpecularMap: { value: null }, ...sceneUniforms,
      uSprite: { value: false }, uHueShift: { value: 0 }, uIntensity: { value: 1 },
    },
    blending: THREE.CustomBlending,
    toneMapped: false,
  });
}

const color = new THREE.Color();
/** How the vertices are laid out. */
export function syncLayout(mat: THREE.ShaderMaterial, cfg: ParticleSystemConfig, space: Space, turn: Quat) {
  const r = cfg.renderer, u = mat.uniforms, sheet = cfg.textureSheetAnimation;
  u.uMode.value = RENDER_MODES.indexOf(r.renderMode);
  u.uScale.value.set(space.size.x, space.size.y, space.size.z);
  // Align To Direction works in the system's own axes, whatever the renderer says, unless that is World.
  u.uAlign.value = ALIGNMENTS.indexOf(cfg.shape.enabled && cfg.shape.alignToDirection && r.alignment !== 'World' ? 'Local' : r.alignment);
  u.uLocal.value = cfg.main.simulationSpace === 'Local';
  // Measured, docs/unity/: only in this one combination.
  // Materials handed to a ParticleView may have been made before there were these two.
  if (u.uWhole) u.uWhole.value = u.uAlign.value === ALIGNMENTS.indexOf('Local') && u.uLocal.value && cfg.main.scalingMode === 'Hierarchy';
  if (u.uMatrix) u.uMatrix.value.set(...space.matrix);
  u.uRoll.value = r.allowRoll;
  u.uAligned.value = cfg.shape.enabled && cfg.shape.alignToDirection;
  u.uEuler.value = u.uAligned.value || cfg.main.startRotation3D || (cfg.rotationOverLifetime.enabled && cfg.rotationOverLifetime.separateAxes) || (cfg.rotationBySpeed.enabled && cfg.rotationBySpeed.separateAxes);
  u.uFlat.value = r.normalDirection;
  u.uPivot.value.set(r.pivot.x, r.pivot.y, r.pivot.z);
  // Measured: a share of the mesh's own size, wherever its middle is.
  if (r.renderMode === 'Mesh') {
    // Measured: with several meshes it is the box around all of them.
    const list = meshesOf(r).map(getMesh), sizes = list.map(meshSize), size = (k: 'x' | 'y' | 'z') => Math.max(...sizes.map(s => s.center[k] + s.half[k])) - Math.min(...sizes.map(s => s.center[k] - s.half[k]));
    let end = 0;
    u.uPivot.value.set(r.pivot.x * size('x'), r.pivot.y * size('y'), r.pivot.z * size('z'));
    list.forEach((m, k) => { u.uEnds.value.setComponent(k, end += m.positions.length / 3); });
  }
  u.uTurn.value.set(...turnScale(turn, { x: 1, y: 1, z: 1 }));
  const cut = spriteTable(sheet, sheetSize(sheet.spriteSheet)), tiles = sheet.enabled && sheet.sheetMode === 'Grid';
  u.uCut.value = !!cut; u.uSprites.value = cut;
  u.uTiles.value.set(tiles ? sheet.numTilesX : 1, tiles ? sheet.numTilesY : 1);
  u.uStretch.value.set(r.velocityScale, r.lengthScale);
  u.uInstanced.value = r.enableGPUInstancing;
  u.uSizeLimit.value.set(r.minParticleSize, r.maxParticleSize);
}
export function syncParticleMaterial(mat: THREE.ShaderMaterial, cfg: ParticleSystemConfig, space: Space, turn: Quat) {
  syncLayout(mat, cfg, space, turn);
  syncMaterial(mat, cfg.renderer.material, cfg.textureSheetAnimation.enabled);
  // Unity puts the texture of the sprites in the place of the material's.
  for (const ref of sheetOf(cfg.textureSheetAnimation)) mat.uniforms.uBaseMap.value = getTexture(ref);
}

/** What comes from the material itself. */
export function syncMaterial(mat: THREE.ShaderMaterial, m: MaterialConfig, sheet: boolean) {
  const u = mat.uniforms, sprite = m.shader === 'PixelFX/Sprite', transparent = sprite || m.surfaceType === 'Transparent';
  u.uBaseMap.value = getTexture(m.baseMap);
  u.uEmissionMap.value = getTexture(m.emissionMap);
  color.setRGB(m.baseColor.r, m.baseColor.g, m.baseColor.b, THREE.SRGBColorSpace);
  u.uBaseColor.value.set(color.r, color.g, color.b, m.baseColor.a);
  color.setRGB(m.emissionColor.r, m.emissionColor.g, m.emissionColor.b, THREE.SRGBColorSpace).multiplyScalar(2 ** m.emissionIntensity);
  u.uEmission.value.set(color.r, color.g, color.b);
  u.uColorMode.value = COLOR_MODES.indexOf(m.colorMode);
  u.uCutoff.value = m.threshold;
  u.uClip.value = m.alphaClipping;
  u.uEmissive.value = m.emission;
  u.uFlipbook.value = m.flipbookBlending && sheet;
  u.uModulate.value = transparent && m.blendingMode === 'Multiply';
  u.uOpaque.value = !transparent;
  u.uSprite.value = sprite;
  const lit = u.uLit.value = m.shader.endsWith('Simple Lit') ? 1 : m.shader.endsWith('Lit') ? 2 : 0, scene = transparent && !sprite;
  // Unity only offers these on transparent surfaces.
  u.uSoftOn.value = scene && m.softParticles; u.uFadeOn.value = scene && m.cameraFading; u.uDistort.value = scene && m.distortion;
  u.uSoft.value.set(m.softNear, m.softFar); u.uFade.value.set(m.cameraNear, m.cameraFar); u.uDistortion.value.set(m.distortionStrength, m.distortionBlend);
  mat.userData.needsScene = u.uSoftOn.value || u.uDistort.value;
  u.uHasNormal.value = !!m.normalMap && (lit > 0 || u.uDistort.value); u.uNormalMap.value = getTexture(m.normalMap, true); u.uPacked.value = hasBlocks(m.normalMap); u.uNormalScale.value = m.normalScale;
  u.uHasSpecular.value = !!m.specularMap && lit > 0; u.uSpecularMap.value = getTexture(m.specularMap, true);
  color.setRGB(m.specularColor.r, m.specularColor.g, m.specularColor.b, THREE.SRGBColorSpace);
  u.uSpecularColor.value.set(color.r, color.g, color.b);
  u.uMetallic.value = color.setRGB(m.metallic, 0, 0, THREE.SRGBColorSpace).r; // Unity converts this slider like a colour
  u.uSmoothness.value = m.smoothness; u.uHighlights.value = m.specularHighlights;
  const preserve = u.uPreserve.value = lit === 2 && transparent && m.preserveSpecular && (m.blendingMode === 'Alpha' || m.blendingMode === 'Additive');
  u.uHueShift.value = m.hueShift;
  u.uIntensity.value = m.intensity;
  mat.transparent = transparent;
  mat.depthWrite = !transparent;
  const [src, dst] = sprite ? BLEND.Premultiply : transparent ? BLEND[m.blendingMode] : [THREE.OneFactor, THREE.ZeroFactor] as const;
  mat.blendSrc = preserve ? THREE.OneFactor : src; mat.blendDst = dst;
  mat.blendSrcAlpha = THREE.OneFactor; mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  // Matters for horizontal and vertical billboards seen from behind, and where a negative scale turns particles over.
  const side = sprite || m.renderFace === 'Both' ? THREE.DoubleSide : m.renderFace === 'Back' ? THREE.BackSide : THREE.FrontSide;
  if (mat.side !== side) { mat.side = side; mat.needsUpdate = true; }
}
