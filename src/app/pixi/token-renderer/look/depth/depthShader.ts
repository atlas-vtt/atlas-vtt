/**
 * A token seen from an eye over the middle of the view: its ring stands on the map with its top on the footprint, its
 * background lies sunk in the opening, and its art is one bent sheet that rises from under the ring to over it where it
 * overflows. Lengths are in token radii around the token's centre; a height of 0 is the ring's top.
 */

/**
 * Heights in token radii: the art runs from `low` to `high`, `body` of that by how thick the figure is and the rest by
 * how far it leans out toward its overflow. `see` is how far a height of one shifts half the view's shorter side away
 * from its middle, `settle` how soon that stops growing past it. Steeper art or a longer shift would fold it.
 */
export const RELIEF = { low: -0.2, high: 0.34, body: 0.38, see: 0.62, settle: 0.35 } as const;
/** Art this wide in radii is as thick as `RELIEF` says; smaller art is thinner by as much, so it is never steeper. */
export const FULL_WIDTH = 2.2;

const glsl = (value: number): string => value.toFixed(4);

/** Where the art's slice over the ring begins and is whole, by the radius of the ring's inner edge. */
export const RISES = { from: 0.5, to: 0.72 } as const;

export const DEPTH_VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec2 aUV;
out vec2 vAt;
flat out vec2 vLean;
flat out vec2 vFall;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec3 uEye;
uniform float uRadius;

const float SEE = ${glsl(RELIEF.see)};
const float SETTLE = ${glsl(RELIEF.settle)};
/** The light falls from the top left of the screen, however the token is turned. */
const vec2 FALL = vec2(0.6, 0.8);

void main() {
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vAt = aPosition / uRadius;
  vec2 from = (uTransformMatrix[2].xy - uEye.xy) * uEye.z;
  mat2 turn = mat2(normalize(uTransformMatrix[0].xy), normalize(uTransformMatrix[1].xy));
  vLean = from * turn * SEE / (1.0 + SETTLE * length(from));
  vFall = FALL * turn;
}`;

export const DEPTH_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vAt;
flat in vec2 vLean;
flat in vec2 vFall;
out vec4 finalColor;

uniform sampler2D uArt;
uniform sampler2D uBody;
uniform sampler2D uBack;
uniform sampler2D uRing;
uniform sampler2D uShape;
uniform sampler2D uSlice;
uniform vec4 uArtBox;
uniform vec4 uBackBox;
uniform vec4 uRingBox;
/** The opening's centre and the radius the art is cut at; a radius of 0 where a picture (uShape, over the ring's box) cuts it. */
uniform vec3 uOpening;
/** The circle the ring's inner edge follows, for the shade it casts. */
uniform vec3 uRim;
/** The slice the art comes over the ring in: its middle and width in degrees; and 1 where a picture (uSlice, over the art's box) says what of it does. */
uniform vec3 uArc;
/** 1 where there is a ring, where there is a background; and how dark the art's shade on that is. */
uniform vec3 uHas;
/** The level of the art's and the ring's smaller copies that is 128 texels a token radius wide. */
uniform vec2 uLod;
/** How thick the art's figure is: 1, less for small art. */
uniform float uThick;
uniform vec3 uRingTint;
uniform vec3 uBackTint;
uniform vec4 uColor;

const float LOW = ${glsl(RELIEF.low)};
const float HIGH = ${glsl(RELIEF.high)};
const float FLOOR = -0.30;
const float WALL = 0.10;
/** Without a ring the figure stands on the map: its heights begin a little over it. */
const float STAND = 0.26;
const float BODY = ${glsl(RELIEF.body)};
/** The shade of the ring's rim in its opening: warm, so what lies there keeps its colour. */
const vec3 SHADE = vec3(0.30, 0.34, 0.36);
const int SLICES = 8;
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

/** The light and dark of the art, a little blurred. */
float toneAt(vec2 uv) { return dot(textureLod(uArt, uv, uLod.x + 1.0), vec4(0.24, 0.40, 0.11, 0.25)); }

/** How far around the token p lies from the slice's middle: 0 in it, 1 well past its ends. */
float past(vec2 p, float inner, float outer) {
  if (uArc.y >= 359.0) return 0.0;
  float away = abs(mod(degrees(atan(p.x, -p.y)) - uArc.x + 540.0, 360.0) - 180.0) - uArc.y * 0.5;
  return smoothstep(inner, outer, away);
}

float heightAt(vec2 p) {
  float body = textureLod(uBody, clamp(within(uArtBox, p), 0.0, 1.0), 0.0).r * uThick;
  if (uHas.x < 0.5) return STAND * (0.35 + body);
  float middle = 0.25 + 0.5 * uArc.y / 360.0;
  float lean = uArc.y > 0.0 ? mix(middle, 1.0 - past(p, -12.0, 50.0), smoothstep(0.1, 0.95, length(p))) : 0.0;
  return mix(LOW, HIGH, (1.0 - BODY) * lean + BODY * body);
}

/** How much of the art at p may lie over the ring. */
float slice(vec2 p) {
  if (uHas.x < 0.5) return 1.0;
  if (uArc.y == 0.0) return 0.0;
  if (uArc.z > 0.5) return texture(uSlice, clamp(within(uArtBox, p), 0.0, 1.0)).a;
  return (1.0 - past(p, -3.0, 0.0)) * smoothstep(${glsl(RISES.from)}, ${glsl(RISES.to)}, length(p - uRim.xy) / uRim.z);
}

void main() {
  // The place of the sheet this pixel sees: p = at - height(p) lean. The heights are smooth enough (bodyHeights) that this always closes in on one.
  vec2 p = vAt;
  for (int i = 0; i < 5; i++) p = vAt - heightAt(p) * vLean;

  vec2 dx = dFdx(vAt);
  vec2 dy = dFdy(vAt);
  float pixel = max(length(dx), length(dy));
  vec2 uv = within(uArtBox, p);
  vec4 art = texture(uArt, uv) * inside(uv, pixel / uArtBox.zw);
  vec2 e = uArtBox.zw / 48.0;
  vec2 slope = vec2(heightAt(p + vec2(e.x, 0.0)) - heightAt(p - vec2(e.x, 0.0)), heightAt(p + vec2(0.0, e.y)) - heightAt(p - vec2(0.0, e.y))) / (2.0 * e);
  // Lit by the bend of the sheet, and finely by the art's own light and dark, as ink and paint catch it.
  vec2 lit = vFall * 0.012 / uArtBox.zw;
  float grain = toneAt(uv + lit) - toneAt(uv - lit);
  art.rgb = min(art.rgb * (1.0 + clamp(dot(slope, vFall) * 0.34, -0.12, 0.14) + clamp(grain * 0.55, -0.10, 0.16)), vec3(art.a));

  // What lies on the map: the ring's shadow and that of the art past it.
  float ringShade = uHas.x * softAlpha(uRing, uRingBox, vAt + WALL * vLean - vFall * 0.07, uLod.y + 4.5);
  vec2 far = vAt - vFall * (uHas.x > 0.5 ? 0.20 : 0.10);
  float artShade = softAlpha(uArt, uArtBox, far, uLod.x + 4.2) * slice(far);
  vec4 map = vec4(0.0, 0.0, 0.0, 0.5 * max(ringShade, artShade * 0.8));

  // The background, sunk under the ring, with the shade of the art and of the rim on it.
  vec2 deep = vAt - (uHas.x > 0.5 ? FLOOR : 0.0) * vLean;
  vec4 back = uHas.y * texture(uBack, clamp(within(uBackBox, deep), 0.004, 0.996)) * vec4(uBackTint, 1.0);
  back.rgb *= 1.0 - uHas.z * softAlpha(uArt, uArtBox, deep - vFall * 0.10, uLod.x + 3.6);
  back.rgb *= 1.0 - uHas.x * SHADE * smoothstep(0.86, 1.14, length(deep - uRim.xy - vFall * 0.09) / uRim.z);
  float hole = uOpening.z > 0.0
    ? 1.0 - smoothstep(-pixel, pixel, length(vAt - uOpening.xy) - uOpening.z)
    : texture(uShape, within(uRingBox, vAt)).a * inside(within(uRingBox, vAt), pixel / uRingBox.zw);

  if (uHas.x < 0.5) {
    finalColor = over(art, over(back * hole, map)) * uColor;
    return;
  }

  // The ring: slices of it down from its top make its wall, in its own colour without its grain.
  vec4 ring = vec4(0.0);
  float facing = 1.0 - 0.9 * dot(vLean, vFall);
  vec2 rx = dx / uRingBox.zw;
  vec2 ry = dy / uRingBox.zw;
  for (int i = SLICES; i >= 0; i--) {
    float down = float(i) / float(SLICES);
    vec2 at = within(uRingBox, vAt + down * WALL * vLean);
    vec4 top = textureGrad(uRing, at, rx, ry) * inside(at, pixel / uRingBox.zw);
    if (i > 0) {
      vec4 tone = textureLod(uRing, at, uLod.y + 3.0);
      top.rgb = tone.rgb / max(tone.a, 0.05) * top.a * mix(0.72, 0.34, down) * facing;
    }
    ring = over(top, ring);
  }
  ring.rgb *= uRingTint;
  vec2 near = vAt - vFall * 0.085;
  ring.rgb *= 1.0 - 0.5 * softAlpha(uArt, uArtBox, near, uLod.x + 3.2) * slice(near);

  // Two whole pictures, the art under the ring and the art over it, and the slice says how much of each: laid over each other they would double the art's soft edges.
  vec4 sunk = art;
  sunk.rgb *= 1.0 - 0.30 * smoothstep(0.84, 1.08, length(p - uRim.xy - vFall * 0.05) / uRim.z);
  vec4 under = over(ring, over(over(sunk, back) * hole, map));
  vec4 above = over(art, over(ring, over(back * hole, map)));
  finalColor = mix(under, above, slice(p)) * uColor;
}`;
