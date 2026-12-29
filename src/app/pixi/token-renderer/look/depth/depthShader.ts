import { LAMP_REACH, MAX_LAMPS } from './lamps';
import { SHADOW_GLSL, SUN_GLSL } from './shadowGlsl';
import { SHAPE_GLSL } from './shapeGlsl';

/**
 * A token seen from an eye over the middle of the view: its ring stands on the map with its top on the footprint, its
 * background lies sunk in the opening, and its art is one bent sheet that rises from under the ring to over it where it
 * overflows. Lengths are in token radii around the token's centre; a height of 0 is the ring's top.
 */

/** How high a ring stands. Art sinks no deeper (`RELIEF.low`), or a gap would open between it and the foot of the wall. */
export const WALL = 0.1;
/** How deep the background lies in the opening. */
export const FLOOR = -0.21;
/**
 * Heights in token radii: the art runs from `low` to `high`, `body` of that by how thick the figure is and the rest by
 * how far it leans out toward its overflow. `see` is how far a height of one shifts half the view's shorter side away
 * from its middle, `most` the shift it nears further out. Steeper art or a longer shift would fold or tear it.
 */
export const RELIEF = { low: -0.1, high: 0.36, body: 0.42, see: 0.62, most: 0.6 } as const;
/** Art this wide in radii is as thick as `RELIEF` says; smaller art is thinner by as much, so it is never steeper. */
export const FULL_WIDTH = 2.2;

const glsl = (value: number): string => value.toFixed(4);

/**
 * How far past the ends of its slice the art still leans out, in degrees (below 0: within the slice): by the ends it has
 * come down to about the ring, so where the ring closes over it nothing stands high and stops at a line.
 */
export const LEANS = { from: -32, to: 18 } as const;

export const DEPTH_VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec2 aUV;
out vec2 vAt;
flat out vec2 vLean;
flat out vec2 vSun;
flat out vec4 vLamps[${MAX_LAMPS}];

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec3 uEye;
uniform float uRadius;

const float SEE = ${glsl(RELIEF.see)};
const float MOST = ${glsl(RELIEF.most)};
/** Where the lamps stand from the token's middle along the map, their heights over it, and their shares of the light. */
uniform vec4 uLamps[${MAX_LAMPS}];
${SUN_GLSL}

/** How far past the token a lamp's shadow falls on the map, toward the side away from it. */
vec2 shadowOf(vec4 lamp) {
  float away = length(lamp.xy);
  return lamp.w > 0.0 && away > 1e-3 ? -lamp.xy / away * min(${glsl(LAMP_REACH)}, 0.62 * away) : vec2(0.0);
}

void main() {
  vec2 from = (uTransformMatrix[2].xy - uEye.xy) * uEye.z;
  mat2 turn = mat2(normalize(uTransformMatrix[0].xy), normalize(uTransformMatrix[1].xy));
  vec2 lean = from * turn * SEE;
  vLean = lean / sqrt(1.0 + dot(lean, lean) / (MOST * MOST));
  vSun = SUN * turn;
  // The square grows to hold the shadows on the map; aUV says which corner this is.
  vec4 grown = vec4(0.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    vLamps[i] = vec4(uLamps[i].xy * turn, uLamps[i].zw);
    vec2 shadow = shadowOf(vLamps[i]);
    grown = vec4(min(grown.xy, shadow), max(grown.zw, shadow));
  }
  vec2 at = aPosition + uRadius * mix(grown.xy, grown.zw, aUV);
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(at, 1.0)).xy, 0.0, 1.0);
  vAt = at / uRadius;
}`;

export const DEPTH_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vAt;
flat in vec2 vLean;
flat in vec2 vSun;
flat in vec4 vLamps[${MAX_LAMPS}];
out vec4 finalColor;

uniform sampler2D uArt;
uniform sampler2D uBody;
uniform sampler2D uBack;
uniform sampler2D uRing;
uniform sampler2D uShape;
uniform sampler2D uSlice;
uniform sampler2D uPainted;
uniform vec4 uArtBox;
uniform vec4 uBackBox;
uniform vec4 uRingBox;
/** The opening's centre and the radius the art is cut at; a radius of 0 where a picture (uShape, over uShapeBox) cuts it. */
uniform vec3 uOpening;
uniform vec4 uShapeBox;
/** The circle the ring's inner edge follows, for the shade it casts. */
uniform vec3 uRim;
/** The radius around the rim's middle within which the ring's picture is known to be clear. */
uniform float uClear;
/** The radius the ring's inner edge has at the scene's usual ring size, or now where that is less: the art is cut there, so by there it must have come over the ring. */
uniform float uMeets;
/** The slice the art comes over the ring in: its middle and width in degrees; and 1 where a picture (uSlice, over the art's box) says what of it does, 2 where that is painted by hand. */
uniform vec3 uArc;
/** 1 where there is a ring, where there is a background, and how light its paper is where uPainted says what a painted shadow left of that; 0 where none is. */
uniform vec3 uHas;
/** The level of the art's and the ring's smaller copies that is 128 texels a token radius wide, and how wide the art can be blurred at most. */
uniform vec3 uLod;
/** How thick the art's figure is: 1, less for small art. */
uniform float uThick;
uniform vec3 uRingTint;
uniform vec3 uBackTint;
/** The share of the light from nowhere, and the lamps' hues. */
uniform float uSunShare;
uniform vec4 uHues[${MAX_LAMPS}];
uniform vec4 uColor;

const float LOW = ${glsl(RELIEF.low)};
const float HIGH = ${glsl(RELIEF.high)};
const float FLOOR = ${glsl(FLOOR)};
const float WALL = ${glsl(WALL)};
/** Without a ring the figure stands on the map: its heights begin a little over it. */
const float STAND = 0.26;
const float BODY = ${glsl(RELIEF.body)};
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
vec2 dx;
vec2 dy;
float pixel;

/** How far around the token p lies from the slice's middle: 0 in it, 1 well past its ends. */
float past(vec2 p, float inner, float outer) {
  // The very middle lies in no direction.
  if (uArc.y >= 359.0 || dot(p, p) < 1e-8) return 0.0;
  float away = abs(mod(degrees(atan(p.x, -p.y)) - uArc.x + 540.0, 360.0) - 180.0) - uArc.y * 0.5;
  return smoothstep(inner, outer, away);
}

float bodyAt(vec2 p) { return textureLod(uBody, clamp(within(uArtBox, p), 0.0, 1.0), 0.0).r * uThick; }

float heightAt(vec2 p) {
  float body = bodyAt(p);
  if (uHas.x < 0.5) return STAND * (0.35 + body);
  float middle = 0.25 + 0.5 * uArc.y / 360.0;
  float lean = uArc.y > 0.0 ? mix(middle, 1.0 - past(p, ${glsl(LEANS.from)}, ${glsl(LEANS.to)}), smoothstep(0.1, 0.95, length(p))) : 0.0;
  return mix(LOW, HIGH, (1.0 - BODY) * lean + BODY * body);
}

/** Whether the art at p comes over the ring where it meets it. */
float freed(vec2 p) {
  if (uHas.x < 0.5) return 1.0;
  if (uArc.y == 0.0) return 0.0;
  if (uArc.z > 0.5) return textureGrad(uSlice, clamp(within(uArtBox, p), 0.0, 1.0), dx / uArtBox.zw, dy / uArtBox.zw).a;
  return 1.0 - past(p, -3.0, 0.0);
}

${SHAPE_GLSL}
${SHADOW_GLSL}
/** How much of the art at p, seen here, lies over the ring: further in there is no ring for it to lie over. A painted mask is meant as painted. */
float slice(vec2 p) {
  if (uHas.x < 0.5) return 1.0;
  return freed(p) * (uArc.z > 1.5 ? 1.0 : smoothstep(0.80, 0.92, length(vAt - uRim.xy) / uMeets));
}

/** The ring as it stands at p, slices of it down from its top making its wall in its own colour without its grain. */
vec4 ringAt(vec2 p) {
  vec2 rx = dx / uRingBox.zw;
  vec2 ry = dy / uRingBox.zw;
  vec2 edge = pixel / uRingBox.zw;
  vec2 at = within(uRingBox, p);
  vec4 ring = textureGrad(uRing, at, rx, ry) * inside(at, edge);
  bool lamps = vLamps[0].w + vLamps[1].w + vLamps[2].w > 0.0;
  if (lamps && ring.a > 0.0) {
    // The rounded edges of its top, where its blurred outline falls off, catch a lamp on the side that faces it.
    vec2 e = vec2(0.03, 0.0);
    float l = uLod.y + 1.5;
    vec2 off = vec2(softAlpha(uRing, uRingBox, p - e.xy, l) - softAlpha(uRing, uRingBox, p + e.xy, l), softAlpha(uRing, uRingBox, p - e.yx, l) - softAlpha(uRing, uRingBox, p + e.yx, l));
    float much = min(length(off), 1.0);
    if (much > 0.001) ring.rgb = min(ring.rgb * (1.0 + 1.1 * much * lampsOn(off / length(off), p)), vec3(ring.a));
  }
  // The side of its top nearer to a lamp is lighter.
  float side = 0.0;
  for (int i = 0; i < ${MAX_LAMPS}; i++) side += vLamps[i].w * dot(fallOf(vLamps[i].xyz, p), p) * smoothstep(0.1, 0.9, length(vLamps[i].xy));
  ring.rgb = min(ring.rgb * (1.0 - 0.2 * side), vec3(ring.a));
  // A wall thinner than a pixel comes in with its width, so a pan never makes it appear at once.
  float shown = smoothstep(0.0, 1.0, length(vLean) * WALL / pixel);
  if (ring.a > 0.996 || shown <= 0.0) return ring;
  vec4 tone = textureLod(uRing, within(uRingBox, p + 0.5 * WALL * vLean), uLod.y + 3.0);
  // Seen past the middle the way the light falls, a token shows the walls that face the light: outer ones face away from its middle, inner ones toward it.
  vec3 light = vec3(clamp(1.0 + 0.9 * dot(vLean, vSun), 0.6, 1.4) * uSunShare + 0.65 * (1.0 - uSunShare));
  if (lamps) {
    vec2 from = p - uRim.xy;
    float far = max(length(from), 1e-4);
    // A wall seen past the middle of the ring's width is its outer one.
    light += 1.1 * lampsOn(from / far * (far > 0.5 * (uRim.z + 1.0) ? 1.0 : -1.0), p);
  }
  vec3 wall = min(tone.rgb / max(tone.a, 0.05) * light, 1.0);
  for (int i = 1; i <= SLICES; i++) {
    float down = float(i) / float(SLICES);
    at = within(uRingBox, p + down * WALL * vLean);
    // Slices lie in one another's shade, not on top of one another: a ring one can see through keeps its clearness.
    float more = max(0.0, textureGrad(uRing, at, rx, ry).a * inside(at, edge) * shown - ring.a);
    ring += vec4(wall * mix(0.72, 0.34, down), 1.0) * more;
  }
  return ring;
}

void main() {
  dx = dFdx(vAt);
  dy = dFdy(vAt);
  pixel = max(length(dx), length(dy));

  // The place of the sheet this pixel sees: p = at - height(p) lean. The heights are smooth enough (RELIEF) that this always closes in on one.
  vec2 p = vAt - heightAt(vAt) * vLean;
  p = vAt - heightAt(p) * vLean;
  p = vAt - heightAt(p) * vLean;
  p = vAt - heightAt(p) * vLean;

  vec2 uv = within(uArtBox, p);
  vec4 art = texture(uArt, uv) * inside(uv, pixel / uArtBox.zw);
  // Shaped by each light by its share.
  if (art.a > 0.0) {
    vec3 lit = art.rgb * shapeAt(p, uv, vSun, 1.0) * uSunShare;
    for (int i = 0; i < ${MAX_LAMPS}; i++) if (vLamps[i].w > 0.0) lit += inLamp(art, p, uv, vLamps[i].xyz, uHues[i].rgb) * vLamps[i].w;
    art.rgb = clamp(art.rgb + lit, vec3(0.0), vec3(art.a));
  }

  float hole = uOpening.z > 0.0
    ? 1.0 - smoothstep(-pixel, pixel, length(vAt - uOpening.xy) - uOpening.z)
    : texture(uShape, within(uShapeBox, vAt)).a * inside(within(uShapeBox, vAt), pixel / uShapeBox.zw);

  bool ringed = uHas.x > 0.5;
  bool open = !ringed || length(vAt - uRim.xy) < uClear;
  // What the art over the ring, or all of it in the opening, leaves to be seen of what lies under it.
  float above = slice(p);
  float seen = 1.0 - art.a * mix(hole, 1.0, above);
  vec4 ring = vec4(0.0);
  if (!open && above * art.a < 0.996) {
    ring = ringAt(vAt);
    ring.rgb *= uRingTint;
    if (ring.a > 0.0 && uArc.y > 0.0) ring.rgb *= lightLeft(vAt, 0.0, vec2(0.0, 1.0));
  }

  // Under the ring: the background sunk in the opening, with the shade of the art and of the rim on it, and past it the shadows on the map.
  vec4 below = vec4(0.0);
  if (ring.a < 0.996 && seen > 0.004) {
    vec4 back = vec4(0.0);
    if (hole > 0.0 && uHas.y > 0.5) {
      vec2 deep = vAt - (ringed ? FLOOR : 0.0) * vLean;
      back = textureGrad(uBack, clamp(within(uBackBox, deep), 0.004, 0.996), dx / uBackBox.zw, dy / uBackBox.zw) * vec4(uBackTint, 1.0);
      if (uHas.z > 0.0) {
        back.rgb /= max(texture(uPainted, clamp(within(uBackBox, deep), 0.0, 1.0)).r, 0.3);
        back.rgb *= min(1.0, uHas.z * 1.02 / max(dot(back.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3));
      }
      // Close under the art and in the corner of the wall hardly any light comes.
      float corner = ringed ? smoothstep(0.90, 1.12, length(deep - uRim.xy) / uRim.z) : 0.0;
      back.rgb *= lightLeft(deep, ringed ? FLOOR : -WALL, vec2(1.0)) * (1.0 - 0.14 * artAlpha(deep, 0.05)) * (1.0 - 0.22 * corner);
    }
    float dark = 0.0;
    if (back.a * hole < 0.996) {
      // The map lies as deep as the ring is high.
      vec2 ground = vAt + (ringed ? WALL : 0.0) * vLean;
      dark = 1.0 - dot(lightLeft(ground, -WALL, vec2(1.0, ringed && uArc.y == 0.0 ? 0.0 : 1.0)), vec3(0.30, 0.59, 0.11));
      if (ringed) dark = max(dark, 0.36 * blurAlpha(uRing, uRingBox, ground, uLod.y, 0.04));
    }
    below = over(back * hole, vec4(0.0, 0.0, 0.0, dark));
  }

  if (!ringed) {
    finalColor = over(art, below) * uColor;
    return;
  }

  // Two whole pictures, the art under the ring and the art over it, and the slice says how much of each: laid over each other they would double the art's soft edges.
  vec4 sunk = art * hole;
  // The ring keeps the light from what lies deeper than its top.
  float z = heightAt(p);
  float sunkBy = (1.0 - freed(p)) * clamp(-z / 0.04, 0.0, 1.0);
  if (sunkBy > 0.0) sunk.rgb *= mix(vec3(1.0), lightLeft(p, min(z, -0.02), vec2(1.0, 0.0)), sunkBy);
  finalColor = mix(over(ring, over(sunk, below)), over(art, over(ring, below)), above) * uColor;
}`;
