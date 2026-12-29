import { LAMP_REACH, MAX_LAMPS } from './lamps';
import { ART_GROUND, FLOOR, GROUND, LEANS, RELIEF, WALL, WITHIN } from './relief';
import { RING_GLSL } from './ringGlsl';
import { SHADOW_GLSL, SUN_GLSL } from './shadowGlsl';
import { SHAPE_GLSL } from './shapeGlsl';
import { MAX_THROWN } from './thrownShadows';

/** Draws a token as `relief.ts` lays it out. */

const glsl = (value: number): string => value.toFixed(4);

export const depthVertex = (withMapShadow: boolean): string => `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 aPosition;
in vec2 aUV;
out vec2 vAt;
flat out vec2 vLean, vSun, vPainted, vArcDir;
flat out vec3 vEyeDir, vSunDir, vArcCos;
flat out vec4 vRingWhole;
flat out float vLeanLen;
flat out vec4 vLamps[${MAX_LAMPS}];
flat out vec4 vThrown[${MAX_THROWN}];

uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform sampler2D uRing;
uniform vec3 uEye, uHas, uArc, uPaintedBy;
uniform vec4 uBounds;
uniform float uRadius, uReaching;

const float SEE = ${glsl(RELIEF.see)};
const float MOST = ${glsl(RELIEF.most)};
/** Where the lamps stand from the token's middle along the map, their heights over it, and their shares of the light. */
uniform vec4 uLamps[${MAX_LAMPS}];
uniform vec4 uThrown[${MAX_THROWN}];
${SUN_GLSL}

void main() {
  vec2 from = (uTransformMatrix[2].xy - uEye.xy) * uEye.z;
  mat2 turn = mat2(normalize(uTransformMatrix[0].xy), normalize(uTransformMatrix[1].xy));
  vec2 lean = from * turn * SEE;
  vLean = lean / sqrt(1.0 + dot(lean, lean) / (MOST * MOST));
  vLeanLen = length(vLean);
  vSun = SUN * turn;
  vPainted = uPaintedBy.xy * turn;
  float arcRad = radians(uArc.x);
  vArcDir = vec2(sin(arcRad), -cos(arcRad));
  float halfArc = uArc.y * 0.5;
  vArcCos = vec3(
    halfArc + ${glsl(LEANS.from)} > 0.0 ? cos(radians(min(halfArc + ${glsl(LEANS.from)}, 180.0))) : 2.0,
    halfArc + ${glsl(LEANS.to)} < 180.0 ? cos(radians(max(halfArc + ${glsl(LEANS.to)}, 0.0))) : -2.0,
    uArc.y < 359.0 ? cos(radians(min(halfArc + 1.0, 180.0))) : -2.0
  );
  vEyeDir = normalize(vec3(-vLean, 1.0));
  vSunDir = normalize(vec3(-vSun, 0.92));
  vRingWhole = uHas.x > 0.5 ? textureLod(uRing, vec2(0.5), 12.0) : vec4(1.0);
  // Expand the tight hull on each side only as far as parallax, soft edges and (when drawn together) thrown shadows reach.
  vec2 side = aUV * 2.0 - 1.0;
  bool ringed = uHas.x > 0.5;
  vec2 wallLean = ringed ? max(-${glsl(WALL)} * vLean * side, 0.0) : vec2(0.0);
  vec2 artLean = (!ringed || uArc.y > 0.0) ? max(max(${glsl(RELIEF.high)} * vLean * side, ${glsl(RELIEF.low)} * vLean * side), 0.0) + 0.02 : vec2(0.0);
  vec2 grown = max(artLean, wallLean + ${withMapShadow ? '(ringed ? 0.16 : 0.12)' : '0.03'});
  for (int i = 0; i < ${MAX_LAMPS}; i++) vLamps[i] = vec4(uLamps[i].xy * turn, uLamps[i].zw);
  ${withMapShadow ? `vec2 boxCorner = mix(uBounds.xy, uBounds.zw, aUV);
  bool castsArt = !ringed || (uArc.y > 0.0 && uReaching > 0.5);` : ''}
  for (int i = 0; i < ${MAX_THROWN}; i++) {
    vThrown[i] = vec4(uThrown[i].xy * turn, uThrown[i].zw);
    ${withMapShadow ? `if (vThrown[i].w > 0.0) {
      if (ringed) grown = max(grown, wallLean + clamp((boxCorner - vThrown[i].xy) * side * (${glsl(-GROUND)} / max(vThrown[i].z, 0.1)), 0.0, ${glsl(LAMP_REACH)}) + 0.16);
      if (castsArt) grown = max(grown, wallLean + clamp((boxCorner - vThrown[i].xy) * side * (${glsl(RELIEF.high - ART_GROUND)} / max(vThrown[i].z - ${glsl(RELIEF.high)}, 0.1)), 0.0, ${glsl(LAMP_REACH + 0.15)}) + 0.16);
    }` : ''}
  }
  vec2 at = aPosition + uRadius * grown * side;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(at, 1.0)).xy, 0.0, 1.0);
  vAt = at / uRadius;
}`;

export const depthFragment = (withMapShadow: boolean): string => `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vAt;
flat in vec2 vLean, vSun, vPainted, vArcDir;
flat in vec3 vEyeDir, vSunDir, vArcCos;
flat in vec4 vRingWhole;
flat in float vLeanLen;
flat in vec4 vLamps[${MAX_LAMPS}];
flat in vec4 vThrown[${MAX_THROWN}];
out vec4 finalColor;

uniform sampler2D uArt, uBody, uBack, uRing, uShape, uSlice, uPainted;
/** The art's and the ring's outlines blurred (\`shadeMaps.ts\`), and 1 for each that has them. */
uniform sampler2D uArtShade, uRingShade;
uniform vec2 uMapped;
uniform vec4 uArtBox, uBackBox, uRingBox, uArtMap, uRingMap;
/** The opening's centre and the radius the art is cut at; a radius of 0 where a picture (uShape, over uShapeBox) cuts it. */
uniform vec3 uOpening, uRim;
uniform vec4 uShapeBox;
/** uClear: clear opening radius; uMeets: inner edge radius where art must rise over the ring; uThick: 1, less for small art. */
uniform float uClear, uMeets, uThick, uSunShare, uReaching;
/** uArc: overflow slice (at, width, mask kind); uHas: (ring, back, painted paper); uLod: 128-texel mip levels and max art blur. */
uniform vec3 uArc, uHas, uLod, uRingTint, uBackTint, uPaintedBy;
uniform vec4 uHues[${MAX_LAMPS}], uTakes[${MAX_THROWN}], uColor;

const float LOW = ${glsl(RELIEF.low)}, HIGH = ${glsl(RELIEF.high)}, FLOOR = ${glsl(FLOOR)}, WALL = ${glsl(WALL)};
/** Without a ring the figure stands on the map: its heights begin a little over it. */
const float STAND = 0.26, BODY = ${glsl(RELIEF.body)}, GROUND = ${glsl(GROUND)};
const int SLICES = 12;
const vec2 SOFT = vec2(-0.03, 0.03);

vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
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
  if (uHas.x < 0.5) return STAND * (0.35 + body);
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

/** Whether the art at p comes over the ring where it meets it. */
float freed(vec2 p) {
  if (uHas.x < 0.5) return 1.0;
  if (uArc.y == 0.0) return 0.0;
  if (uArc.z > 0.5) return textureGrad(uSlice, clamp(within(uArtBox, p), 0.0, 1.0), dx / uArtBox.zw, dy / uArtBox.zw).a;
  return 1.0 - past(p, -3.0, 0.0);
}

/** The places a blur reads around a point, turned off the axes so the texels of the copy it reads never line up with them. */
const vec2 AROUND[4] = vec2[4](vec2(0.62, 0.26), vec2(-0.26, 0.62), vec2(-0.62, -0.26), vec2(0.26, -0.62));

/** How far p lies in what cuts the art and the background, 0 to 1 over \`soft\` radii either side of its edge. */
float openAt(vec2 p, float soft) {
  if (uOpening.z > 0.0) return 1.0 - smoothstep(-soft, soft, length(p - uOpening.xy) - uOpening.z);
  vec2 uv = within(uShapeBox, p);
  if (soft <= pixel) return textureGrad(uShape, uv, dx / uShapeBox.zw, dy / uShapeBox.zw).a * inside(uv, pixel / uShapeBox.zw);
  float sum = 0.0;
  for (int i = 0; i < 4; i++) sum += textureLod(uShape, uv + AROUND[i] * soft / uShapeBox.zw, 0.0).a * inside(uv + AROUND[i] * soft / uShapeBox.zw, pixel / uShapeBox.zw);
  return 0.25 * sum;
}

/** Whether the whole segment [a, b] lies strictly past the angle whose cosine is \`cosLimit\`. */
bool segmentPastArc(vec2 a, vec2 b, float cosLimit) {
  float da = dot(a, a), db = dot(b, b);
  if (da < 1e-8 || db < 1e-8) return false;
  return dot(a, vArcDir) * inversesqrt(da) <= cosLimit && dot(b, vArcDir) * inversesqrt(db) <= cosLimit
    && (a.x * vArcDir.y - a.y * vArcDir.x) * (b.x * vArcDir.y - b.y * vArcDir.x) >= 0.0;
}

${SHAPE_GLSL}
${SHADOW_GLSL}
/** How much of the art at p, seen here, lies over the ring: further in there is no ring for it to lie over. A painted mask is meant as painted. */
float slice(vec2 p) {
  if (uHas.x < 0.5) return 1.0;
  return freed(p) * (uArc.z > 1.5 ? 1.0 : smoothstep(0.80, 0.92, length(vAt - uRim.xy) / uMeets));
}

${RING_GLSL}
void main() {
  dx = dFdx(vAt);
  dy = dFdy(vAt);
  pixel = max(length(dx), length(dy));

  float hole = openAt(vAt, pixel);
  bool ringed = uHas.x > 0.5;
  bool open = !ringed || length(vAt - uRim.xy) < uClear;

  vec2 pA = vAt - LOW * vLean;
  vec2 pB = vAt - HIGH * vLean;
  vec2 lo = min(pA, pB), hi = max(pA, pB);
  bool inArtBox = all(greaterThanEqual(hi, uArtBox.xy - pixel)) && all(lessThanEqual(lo, uArtBox.xy + uArtBox.zw + pixel));
  // Outside the overflow arc (or without overflow) the ring sits in front of the art, so an opaque ring occludes it completely.
  bool mayBeAbove = !ringed || (uArc.y > 0.0 && inArtBox && (uArc.z > 1.5 || length(vAt - uRim.xy) > 0.80 * uMeets) && (uArc.z > 0.5 || !segmentPastArc(pA, pB, vArcCos.z)));

  vec4 ring = vec4(0.0);
  if (!open && !mayBeAbove) {
    ring = drawnRing();
    if (ring.a >= 0.996) {
      finalColor = ring * uColor;
      return;
    }
  }

  bool inArt = inArtBox && (mayBeAbove || hole > 0.0);
  vec2 p = vAt;
  vec4 art = vec4(0.0);
  float above = 0.0;
  if (inArt) {
    if (vLeanLen > 1e-4) {
      p = vAt - heightAt(vAt) * vLean;
      p = vAt - heightAt(p) * vLean;
      if (vLeanLen > 0.14) p = vAt - heightAt(p) * vLean;
      if (vLeanLen > 0.32) p = vAt - heightAt(p) * vLean;
    }
    above = mayBeAbove ? slice(p) : 0.0;
    if (hole > 0.0 || above > 0.0) {
      vec2 uv = within(uArtBox, p);
      if (all(greaterThanEqual(uv, -pixel / uArtBox.zw)) && all(lessThanEqual(uv, 1.0 + pixel / uArtBox.zw))) {
        art = textureGrad(uArt, uv, dx / uArtBox.zw, dy / uArtBox.zw) * inside(uv, pixel / uArtBox.zw);
        if (art.a > 0.0) art.rgb = shadeArt(art, p, uv);
      }
    }
  }
  if (art.a <= 0.0) above = 0.0;

  float seen = 1.0 - art.a * mix(hole, 1.0, above);
  if (!open && mayBeAbove && above * art.a < 0.996) ring = drawnRing();

  // Under the ring: the background sunk in the opening, with the shade of the art and of the rim on it, and past it the shadows on the map.
  vec4 below = vec4(0.0);
  if (ring.a < 0.996 && seen > 0.004) {
    vec4 back = vec4(0.0);
    if (hole > 0.0 && uHas.y > 0.5) {
      vec2 deep = vAt - (ringed ? FLOOR : 0.0) * vLean;
      back = textureGrad(uBack, clamp(within(uBackBox, deep), 0.004, 0.996), dx / uBackBox.zw, dy / uBackBox.zw) * vec4(uBackTint, 1.0);
      if (uHas.z > 0.0) {
        back.rgb /= max(textureGrad(uPainted, clamp(within(uBackBox, deep), 0.0, 1.0), dx / uBackBox.zw, dy / uBackBox.zw).r, 0.3);
        back.rgb *= min(1.0, uHas.z * 1.02 / max(dot(back.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3));
      }
      // Close under the art and in the corner of the wall hardly any light comes.
      float corner = !ringed ? 0.0 : uOpening.z > 0.0 ? smoothstep(0.90, 1.12, length(deep - uRim.xy) / uRim.z) : 1.0 - openAt(deep, 0.1);
      float ao = artAlpha(deep, 0.055);
      if (ao > 0.0) ao *= 1.0 - smoothstep(-0.06, 0.18, heightAt(deep));
      back.rgb = inShade(back.rgb, lightLeft(deep, ringed ? FLOOR : -WALL, vec2(1.0))) * (1.0 - 0.14 * ao) * (1.0 - 0.22 * corner);
    }
    ${withMapShadow ? `float dark = 0.0;
    if (back.a * hole < 0.996) {
      // The map lies as deep as the ring is high.
      vec2 ground = vAt + (ringed ? WALL : 0.0) * vLean;
      // Out on the map more and more other light comes round the token, and what stands beside it hides less in its shade.
      // Art that moves cannot be blurred this wide: its box stands for it.
      vec2 beyond = max(abs(ground - uArtBox.xy - 0.5 * uArtBox.zw) - 0.5 * uArtBox.zw, 0.0);
      float figure = uMapped.x < 0.5 ? 1.0 - smoothstep(0.0, 0.45, length(beyond)) : artAlpha(ground, 0.2);
      // Thin parts that reach past the ring cover little of what is around them, and throw a shadow all the same: near the ring, not on the next token.
      float near = smoothstep(0.0, 0.15, figure);
      vec2 ringPair = ringed ? ringAlphaPair(ground, 0.2, 0.025) : vec2(0.0);
      if (ringed) near = max(max(near, smoothstep(0.0, 0.3, ringPair.x)), 1.0 - smoothstep(1.12, 1.34, length(ground)));
      if (near > 0.001) {
        dark = (1.0 - dot(lightLeft(ground, GROUND, vec2(1.0, ringed && (uArc.y == 0.0 || uReaching < 0.5) ? 0.0 : 1.0)), vec3(0.30, 0.59, 0.11))) * near;
      }
      if (ringed) dark = max(dark, 0.36 * ringPair.y);
    }
    below = over(back * hole, vec4(0.0, 0.0, 0.0, dark));` : 'below = back * hole;'}
  }

  if (!ringed) {
    finalColor = over(art, below) * uColor;
    return;
  }
  if (art.a <= 0.0) {
    finalColor = over(ring, below) * uColor;
    return;
  }

  // Two whole pictures, the art under the ring and the art over it, and the slice says how much of each: laid over each other they would double the art's soft edges.
  vec4 sunk = art * hole;
  // The ring keeps the light from what lies deeper than its top.
  if (sunk.a > 0.0 && above < 0.996 && ring.a < 0.996) {
    float z = heightAt(p);
    float sunkBy = (1.0 - freed(p)) * clamp(-z / 0.04, 0.0, 1.0);
    if (sunkBy > 0.0) sunk.rgb *= mix(vec3(1.0), lightLeft(p, min(z, -0.02), vec2(1.0, 0.0)), sunkBy);
  }
  finalColor = mix(over(ring, over(sunk, below)), over(art, over(ring, below)), above) * uColor;
}`;
