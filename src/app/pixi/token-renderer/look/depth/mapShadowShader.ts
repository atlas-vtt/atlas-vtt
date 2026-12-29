import { LAMP_REACH } from './lamps';
import { ART_GROUND, FLOOR, GROUND, LEANS, RELIEF, WALL, WITHIN } from './relief';
import { SHADE_WIDTHS } from './shadeMaps';
import { SHADOW_GLSL } from './shadowGlsl';
import { MAX_THROWN } from './thrownShadows';

const glsl = (value: number): string => value.toFixed(4);
const INV_LOG2_STEP = (1 / Math.log2(SHADE_WIDTHS.step)).toFixed(5);

/**
 * Map-shadow pass for static 3D tokens whose art and ring have preblurred shade maps.
 * Separate from the body shader so shadow margin pixels skip art, ring, relief, and lamp uniforms.
 */
export const MAP_SHADOW_VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec2 aUV;
out vec2 vAt;
flat out vec2 vLean, vArcDir;
flat out vec3 vArcCos;
flat out vec4 vThrown[${MAX_THROWN}];

uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec3 uEye, uHas, uArc;
uniform vec4 uBounds;
uniform float uRadius, uReaching;
uniform vec4 uThrown[${MAX_THROWN}];

const float SEE = ${glsl(RELIEF.see)};
const float MOST = ${glsl(RELIEF.most)};

void main() {
  vec2 from = (uTransformMatrix[2].xy - uEye.xy) * uEye.z;
  mat2 turn = mat2(normalize(uTransformMatrix[0].xy), normalize(uTransformMatrix[1].xy));
  vec2 lean = from * turn * SEE;
  vLean = lean / sqrt(1.0 + dot(lean, lean) / (MOST * MOST));
  float arcRad = radians(uArc.x);
  vArcDir = vec2(sin(arcRad), -cos(arcRad));
  float halfArc = uArc.y * 0.5;
  vArcCos = vec3(
    halfArc + ${glsl(LEANS.from)} > 0.0 ? cos(radians(min(halfArc + ${glsl(LEANS.from)}, 180.0))) : 2.0,
    halfArc + ${glsl(LEANS.to)} < 180.0 ? cos(radians(max(halfArc + ${glsl(LEANS.to)}, 0.0))) : -2.0,
    uArc.y < 359.0 ? cos(radians(min(halfArc + 1.0, 180.0))) : -2.0
  );
  // Inner annulus vertices carry aUV < 0 and stay pinned inside the opaque opening.
  float expand = step(-0.5, aUV.x);
  vec2 side = aUV * 2.0 - 1.0;
  vec2 boxCorner = mix(uBounds.xy, uBounds.zw, aUV);
  bool ringed = uHas.x > 0.5;
  bool castsArt = !ringed || (uArc.y > 0.0 && uReaching > 0.5);
  vec2 wallLean = ringed ? max(-${glsl(WALL)} * vLean * side, 0.0) : vec2(0.0);
  vec2 grown = wallLean + (ringed ? 0.16 : 0.12);
  for (int i = 0; i < ${MAX_THROWN}; i++) {
    vThrown[i] = vec4(uThrown[i].xy * turn, uThrown[i].zw);
    if (vThrown[i].w > 0.0) {
      if (ringed) grown = max(grown, wallLean + clamp((boxCorner - vThrown[i].xy) * side * (${glsl(-GROUND)} / max(vThrown[i].z, 0.1)), 0.0, ${glsl(LAMP_REACH)}) + 0.16);
      if (castsArt) grown = max(grown, wallLean + clamp((boxCorner - vThrown[i].xy) * side * (${glsl(RELIEF.high - ART_GROUND)} / max(vThrown[i].z - ${glsl(RELIEF.high)}, 0.1)), 0.0, ${glsl(LAMP_REACH + 0.15)}) + 0.16);
    }
  }
  vec2 at = aPosition + expand * uRadius * grown * side;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(at, 1.0)).xy, 0.0, 1.0);
  vAt = at / uRadius;
}`;

export const MAP_SHADOW_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vAt;
flat in vec2 vLean, vArcDir;
flat in vec3 vArcCos;
flat in vec4 vThrown[${MAX_THROWN}];
out vec4 finalColor;

uniform sampler2D uBody, uShape, uSlice, uArtShade, uRingShade;
uniform vec2 uMapped;
uniform vec4 uArtBox, uRingBox, uArtMap, uRingMap, uShapeBox;
uniform vec3 uOpening, uRim, uArc, uHas;
uniform float uClear, uThick, uReaching;
uniform vec4 uTakes[${MAX_THROWN}], uColor;

const float LOW = ${glsl(RELIEF.low)}, HIGH = ${glsl(RELIEF.high)}, FLOOR = ${glsl(FLOOR)};
const float STAND = 0.26, BODY = ${glsl(RELIEF.body)}, GROUND = ${glsl(GROUND)}, WALL = ${glsl(WALL)};
const vec2 AROUND[4] = vec2[4](vec2(0.62, 0.26), vec2(-0.26, 0.62), vec2(-0.62, -0.26), vec2(0.26, -0.62));

vec2 dx, dy;
float pixel;

vec2 within(vec4 box, vec2 p) { return (p - box.xy) / box.zw; }
float inside(vec2 uv, vec2 px) { vec2 e = smoothstep(-px, px, uv) * smoothstep(-px, px, 1.0 - uv); return e.x * e.y; }

float past(vec2 p, float inner, float outer) {
  float d2 = dot(p, p);
  if (uArc.y >= 359.0 || d2 < 1e-8) return 0.0;
  return smoothstep(inner, outer, degrees(acos(clamp(dot(p, vArcDir) * inversesqrt(d2), -1.0, 1.0))) - uArc.y * 0.5);
}

float bodyAt(vec2 p) { return textureLod(uBody, clamp(within(uArtBox, p), 0.0, 1.0), 0.0).r * uThick; }

float heightAt(vec2 p) {
  float body = bodyAt(p);
  if (uHas.x < 0.5) return STAND * (0.35 + body);
  if (uArc.y == 0.0) return mix(LOW, min(1.0, uRim.z / ${glsl(WITHIN.wide)}) * mix(${glsl(WITHIN.high)}, ${glsl(WITHIN.rim)}, smoothstep(${glsl(WITHIN.from)}, 1.0, length(p - uRim.xy) / uRim.z)), body);
  float d2 = dot(p, p);
  float beyond = 0.0;
  if (uArc.y < 359.0 && d2 >= 1e-8) {
    float c = dot(p, vArcDir) * inversesqrt(d2);
    beyond = c >= vArcCos.x ? 0.0 : c <= vArcCos.y ? 1.0 : smoothstep(${glsl(LEANS.from)}, ${glsl(LEANS.to)}, degrees(acos(clamp(c, -1.0, 1.0))) - uArc.y * 0.5);
  }
  float lean = mix(0.25 + 0.5 * uArc.y / 360.0, 1.0 - beyond, smoothstep(0.1, 0.95, sqrt(d2)));
  return mix(LOW, HIGH, (1.0 - BODY) * lean + BODY * body);
}

float freed(vec2 p) {
  if (uHas.x < 0.5) return 1.0;
  if (uArc.y == 0.0) return 0.0;
  if (uArc.z > 0.5) return textureGrad(uSlice, clamp(within(uArtBox, p), 0.0, 1.0), dx / uArtBox.zw, dy / uArtBox.zw).a;
  return 1.0 - past(p, -3.0, 0.0);
}

float openAt(vec2 p, float soft) {
  if (uOpening.z > 0.0) return 1.0 - smoothstep(-soft, soft, length(p - uOpening.xy) - uOpening.z);
  vec2 uv = within(uShapeBox, p);
  if (soft <= pixel) return textureGrad(uShape, uv, dx / uShapeBox.zw, dy / uShapeBox.zw).a * inside(uv, pixel / uShapeBox.zw);
  float sum = 0.0;
  for (int i = 0; i < 4; i++) sum += textureLod(uShape, uv + AROUND[i] * soft / uShapeBox.zw, 0.0).a * inside(uv + AROUND[i] * soft / uShapeBox.zw, pixel / uShapeBox.zw);
  return 0.25 * sum;
}

bool segmentPastArc(vec2 a, vec2 b, float cosLimit) {
  float da = dot(a, a), db = dot(b, b);
  if (da < 1e-8 || db < 1e-8) return false;
  return dot(a, vArcDir) * inversesqrt(da) <= cosLimit && dot(b, vArcDir) * inversesqrt(db) <= cosLimit
    && (a.x * vArcDir.y - a.y * vArcDir.x) * (b.x * vArcDir.y - b.y * vArcDir.x) >= 0.0;
}

float pickBlur(vec4 blurs, float wide, float logScale) {
  float level = clamp(log2(wide * logScale) * ${INV_LOG2_STEP}, 0.0, 3.0);
  return level < 1.0 ? mix(blurs.r, blurs.g, level) : level < 2.0 ? mix(blurs.g, blurs.b, level - 1.0) : mix(blurs.b, blurs.a, level - 2.0);
}

float mapped(sampler2D maps, vec4 map, vec2 p, float wide) {
  vec2 uv = p * map.z + map.xy;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return 0.0;
  vec2 e = smoothstep(0.0, 0.04, uv) * smoothstep(0.0, 0.04, 1.0 - uv);
  return e.x * e.y * pickBlur(textureLod(maps, uv, 0.0), wide, map.w);
}

float artAlpha(vec2 p, float wide) { return mapped(uArtShade, uArtMap, p, wide); }
float ringAlpha(vec2 p, float wide) { return mapped(uRingShade, uRingMap, p, wide); }

vec2 ringAlphaPair(vec2 p, float wideA, float wideB) {
  vec2 uv = p * uRingMap.z + uRingMap.xy;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return vec2(0.0);
  vec2 e = smoothstep(0.0, 0.04, uv) * smoothstep(0.0, 0.04, 1.0 - uv);
  vec4 blurs = textureLod(uRingShade, uv, 0.0);
  return (e.x * e.y) * vec2(pickBlur(blurs, wideA, uRingMap.w), pickBlur(blurs, wideB, uRingMap.w));
}

${SHADOW_GLSL}

void main() {
  dx = dFdx(vAt);
  dy = dFdy(vAt);
  pixel = max(length(dx), length(dy));
  bool ringed = uHas.x > 0.5;
  if (uColor.a < 0.996 && ringed && uHas.y > 0.5 && openAt(vAt, pixel) >= 0.996) {
    finalColor = vec4(0.0);
    return;
  }
  vec2 ground = vAt + (ringed ? WALL : 0.0) * vLean;
  float figure = artAlpha(ground, 0.2);
  float near = smoothstep(0.0, 0.15, figure);
  vec2 ringPair = ringed ? ringAlphaPair(ground, 0.2, 0.025) : vec2(0.0);
  if (ringed) near = max(max(near, smoothstep(0.0, 0.3, ringPair.x)), 1.0 - smoothstep(1.12, 1.34, length(ground)));
  float dark = 0.0;
  if (near > 0.001) {
    dark = (1.0 - dot(lightLeft(ground, GROUND, vec2(1.0, ringed && (uArc.y == 0.0 || uReaching < 0.5) ? 0.0 : 1.0)), vec3(0.30, 0.59, 0.11))) * near;
  }
  if (ringed) dark = max(dark, 0.36 * ringPair.y);
  finalColor = vec4(0.0, 0.0, 0.0, dark) * uColor.a;
}`;
