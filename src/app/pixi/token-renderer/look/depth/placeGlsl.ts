import { LAMP_REACH } from './lamps';
import { ART_GROUND, FLOOR, GROUND, LEANS, RELIEF, WALL, WITHIN } from './relief';
import { SHADE_WIDTHS } from './shadeMaps';
import { MAX_THROWN } from './thrownShadows';

const glsl = (value: number): string => value.toFixed(4);
const INV_LOG2_STEP = (1 / Math.log2(SHADE_WIDTHS.step)).toFixed(5);

/** Which way a token's programs read outlines and shadows: of pictures that move, live; else from their shade maps, and of these with one shadow for all lights. */
export type Outlines = 'live' | 'mapped' | 'combined';

/** What both the token's body and its shadow on the map are placed by, in their vertex shaders. Sets \`vLean\`, \`vArcDir\`, \`vArcCos\` and \`vThrown\`. */
export const PLACE_VERTEX = `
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

/** How the token is turned, with which everything that is given along the map comes to it. */
mat2 place() {
  mat2 turn = mat2(normalize(uTransformMatrix[0].xy), normalize(uTransformMatrix[1].xy));
  vec2 lean = (uTransformMatrix[2].xy - uEye.xy) * uEye.z * turn * SEE;
  vLean = lean / sqrt(1.0 + dot(lean, lean) / (MOST * MOST));
  float arcRad = radians(uArc.x);
  vArcDir = vec2(sin(arcRad), -cos(arcRad));
  float halfArc = uArc.y * 0.5;
  vArcCos = vec3(
    halfArc + ${glsl(LEANS.from)} > 0.0 ? cos(radians(min(halfArc + ${glsl(LEANS.from)}, 180.0))) : 2.0,
    halfArc + ${glsl(LEANS.to)} < 180.0 ? cos(radians(max(halfArc + ${glsl(LEANS.to)}, 0.0))) : -2.0,
    uArc.y < 359.0 ? cos(radians(min(halfArc + 1.0, 180.0))) : -2.0
  );
  for (int i = 0; i < ${MAX_THROWN}; i++) vThrown[i] = vec4(uThrown[i].xy * turn, uThrown[i].zw);
  return turn;
}

/** How far a ring's wall reaches past the hull on \`side\`. */
vec2 wallGrowth(vec2 side) { return uHas.x > 0.5 ? max(-${glsl(WALL)} * vLean * side, 0.0) : vec2(0.0); }

/** How far the token's shadows on the map reach past its hull on \`side\`. */
vec2 shadowGrowth(vec2 side) {
  bool ringed = uHas.x > 0.5;
  bool castsArt = !ringed || (uArc.y > 0.0 && uReaching > 0.5);
  vec2 corner = mix(uBounds.xy, uBounds.zw, aUV);
  vec2 wall = wallGrowth(side);
  vec2 grown = wall + (ringed ? 0.16 : 0.12);
  for (int i = 0; i < ${MAX_THROWN}; i++) {
    if (vThrown[i].w <= 0.0) continue;
    vec2 away = (corner - vThrown[i].xy) * side;
    if (ringed) grown = max(grown, wall + clamp(away * (${glsl(-GROUND)} / max(vThrown[i].z, 0.1)), 0.0, ${glsl(LAMP_REACH)}) + 0.16);
    if (castsArt) grown = max(grown, wall + clamp(away * (${glsl(RELIEF.high - ART_GROUND)} / max(vThrown[i].z - ${glsl(RELIEF.high)}, 0.1)), 0.0, ${glsl(LAMP_REACH + 0.15)}) + 0.16);
  }
  return grown;
}

void setAt(vec2 at) {
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(at, 1.0)).xy, 0.0, 1.0);
  vAt = at / uRadius;
}
`;

/** What both fragment shaders know of the token's parts: where each lies, how high the art is, what cuts it, and the outlines blurred. */
export const placeFragment = (outlines: Outlines): string => `
in vec2 vAt;
flat in vec2 vLean, vArcDir;
flat in vec3 vArcCos;
flat in vec4 vThrown[${MAX_THROWN}];
out vec4 finalColor;

uniform sampler2D uArt, uRing, uBody, uShape, uSlice;
/** The art's and the ring's outlines blurred (\`shadeMaps.ts\`), and 1 for each that has them. */
uniform sampler2D uArtShade, uRingShade;
${outlines === 'live' ? 'uniform vec2 uMapped;' : 'const vec2 uMapped = vec2(1.0);'}
uniform vec4 uArtBox, uRingBox, uArtMap, uRingMap;
/** The opening's centre and the radius the art is cut at; a radius of 0 where a picture (uShape, over uShapeBox) cuts it. */
uniform vec3 uOpening, uRim;
uniform vec4 uShapeBox;
/** uClear: clear opening radius; uThick: 1, less for small art. */
uniform float uClear, uThick, uReaching;
/** uArc: overflow slice (at, width, mask kind); uHas: (ring, back, painted paper); uLod: 128-texel mip levels and max art blur. */
uniform vec3 uArc, uHas, uLod;
uniform vec4 uTakes[${MAX_THROWN}];
/** How the token is tinted and faded: by its own render group, and by all around that. */
uniform vec4 uColor, uWorldColorAlpha;

/**
 * Whether the token has a ring. Asked as every switch here, by \`> 0.5\` and its \`!\` alone: Windows translates shaders by
 * Microsoft's compiler, which runs out of stack and takes the whole graphics process with it where \`x < 0.5\` is asked
 * under \`x > 0.5\`.
 */
bool hasRing() { return uHas.x > 0.5; }

const float LOW = ${glsl(RELIEF.low)}, HIGH = ${glsl(RELIEF.high)}, FLOOR = ${glsl(FLOOR)}, WALL = ${glsl(WALL)};
/** Without a ring the figure stands on the map: its heights begin a little over it. */
const float STAND = 0.26, BODY = ${glsl(RELIEF.body)}, GROUND = ${glsl(GROUND)};
const int SHADOWS = ${outlines === 'combined' ? 1 : MAX_THROWN};
const vec2 SOFT = vec2(-0.03, 0.03);

vec2 within(vec4 box, vec2 p) { return (p - box.xy) / box.zw; }
/** 1 inside a picture and 0 past it, over a pixel at its edge. */
float inside(vec2 uv, vec2 pixel) { vec2 e = smoothstep(-pixel, pixel, uv) * smoothstep(-pixel, pixel, 1.0 - uv); return e.x * e.y; }
/** A picture's alpha blurred by its smaller copies, fading out past its edge. */
float softAlpha(sampler2D picture, vec4 box, vec2 p, float lod) {
  vec2 uv = within(box, p);
  vec2 e = smoothstep(SOFT.x, SOFT.y, uv) * smoothstep(SOFT.x, SOFT.y, 1.0 - uv);
  return textureLod(picture, uv, lod).a * e.x * e.y;
}

/** How the pixel lies on the token: set first of all, as no derivative may be taken in a branch. */
vec2 dx, dy;
float pixel;

/** How far around the token p lies from the slice's middle: 0 in it, 1 well past its ends. */
float past(vec2 p, float inner, float outer) {
  float d2 = dot(p, p);
  if (uArc.y >= 359.0 || d2 < 1e-8) return 0.0;
  return smoothstep(inner, outer, degrees(acos(clamp(dot(p, vArcDir) * inversesqrt(d2), -1.0, 1.0))) - uArc.y * 0.5);
}

float bodyAt(vec2 p) { return textureLod(uBody, clamp(within(uArtBox, p), 0.0, 1.0), 0.0).r * uThick; }

float heightAt(vec2 p) {
  float body = bodyAt(p);
  if (!hasRing()) return STAND * (0.35 + body);
  // Art that stays within its ring rises freely in the middle, and no higher than the ring's top where the ring cuts it.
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

/** The picture of the slice at p, where it has one. */
float sliceAt(vec2 p) { return textureGrad(uSlice, clamp(within(uArtBox, p), 0.0, 1.0), dx / uArtBox.zw, dy / uArtBox.zw).a; }

/** Whether the art at p comes over the ring where it meets it. */
float freed(vec2 p) {
  if (!hasRing()) return 1.0;
  if (uArc.y == 0.0) return 0.0;
  if (uArc.z > 0.5) return sliceAt(p);
  return 1.0 - past(p, -3.0, 0.0);
}

/** The places a blur reads around a point, turned off the axes so the texels of the copy it reads never line up with them. */
const vec2 AROUND[4] = vec2[4](vec2(0.62, 0.26), vec2(-0.26, 0.62), vec2(-0.62, -0.26), vec2(0.26, -0.62));

/** How far p lies in what cuts the art and the background at this pixel. */
float openExact(vec2 p) {
  if (uOpening.z > 0.0) return 1.0 - smoothstep(-pixel, pixel, length(p - uOpening.xy) - uOpening.z);
  vec2 uv = within(uShapeBox, p);
  return textureGrad(uShape, uv, dx / uShapeBox.zw, dy / uShapeBox.zw).a * inside(uv, pixel / uShapeBox.zw);
}

/** How far p lies in what cuts the art and the background, softened over \`soft\` radii either side of its edge. */
float openSoft(vec2 p, float soft) {
  if (uOpening.z > 0.0) return 1.0 - smoothstep(-soft, soft, length(p - uOpening.xy) - uOpening.z);
  vec2 inv = 1.0 / uShapeBox.zw;
  vec2 uv = (p - uShapeBox.xy) * inv;
  vec2 edge = pixel * inv;
  vec2 step = soft * inv;
  float sum = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 at = uv + AROUND[i] * step;
    sum += textureLod(uShape, at, 0.0).a * inside(at, edge);
  }
  return 0.25 * sum;
}

/** Whether the whole segment [a, b] lies strictly past the angle whose cosine is \`cosLimit\`. */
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
/** A picture's coverage blurred by a Gaussian \`wide\` radii wide, from its shade maps (\`shadeMaps.ts\`): as smooth however wide. */
float mapped(sampler2D maps, vec4 map, vec2 p, float wide) {
  vec2 uv = p * map.z + map.xy;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return 0.0;
  vec2 e = smoothstep(0.0, 0.04, uv) * smoothstep(0.0, 0.04, 1.0 - uv);
  return e.x * e.y * pickBlur(textureLod(maps, uv, 0.0), wide, map.w);
}
/** The same of a picture without maps, one that moves: a few reads of itself. */
float sampled(sampler2D picture, vec4 box, vec2 p, float lod, float wide) {
  float level = lod + log2(max(wide * 128.0, 1.0));
  float sum = 1.4 * softAlpha(picture, box, p, level);
  for (int i = 0; i < 4; i++) sum += softAlpha(picture, box, p + AROUND[i] * 1.6 * wide, level);
  return sum / 5.4;
}
/** Wide reads of art that moves would show as four figures. */
float artAlpha(vec2 p, float wide) { return uMapped.x > 0.5 ? mapped(uArtShade, uArtMap, p, wide) : sampled(uArt, uArtBox, p, uLod.x, min(wide, 0.02)); }
float ringAlpha(vec2 p, float wide) { return uMapped.y > 0.5 ? mapped(uRingShade, uRingMap, p, wide) : sampled(uRing, uRingBox, p, uLod.y, wide); }
/** Two blur widths of the ring at the same point from one shade-map read. */
vec2 ringAlphaPair(vec2 p, float wideA, float wideB) {
  if (uMapped.y <= 0.5) return vec2(sampled(uRing, uRingBox, p, uLod.y, wideA), sampled(uRing, uRingBox, p, uLod.y, wideB));
  vec2 uv = p * uRingMap.z + uRingMap.xy;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return vec2(0.0);
  vec2 e = smoothstep(0.0, 0.04, uv) * smoothstep(0.0, 0.04, 1.0 - uv);
  vec4 blurs = textureLod(uRingShade, uv, 0.0);
  return (e.x * e.y) * vec2(pickBlur(blurs, wideA, uRingMap.w), pickBlur(blurs, wideB, uRingMap.w));
}
`;
