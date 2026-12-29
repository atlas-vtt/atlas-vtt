import { LAMP_HEIGHT, SUN_FALL } from './lamps';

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
flat out vec2 vFall;
flat out vec2 vSun;
flat out vec4 vLamps;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec3 uEye;
uniform float uRadius;

const float SEE = ${glsl(RELIEF.see)};
const float MOST = ${glsl(RELIEF.most)};
/** The way shadows fall and the light from nowhere does, and where two lights stand, along the map: the same however the token is turned. */
uniform vec2 uFall;
uniform vec4 uLamps;
const vec2 SUN = vec2(${glsl(SUN_FALL[0])}, ${glsl(SUN_FALL[1])});

void main() {
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vAt = aPosition / uRadius;
  vec2 from = (uTransformMatrix[2].xy - uEye.xy) * uEye.z;
  mat2 turn = mat2(normalize(uTransformMatrix[0].xy), normalize(uTransformMatrix[1].xy));
  vec2 lean = from * turn * SEE;
  vLean = lean / sqrt(1.0 + dot(lean, lean) / (MOST * MOST));
  vFall = uFall * turn;
  vSun = SUN * turn;
  vLamps = vec4(uLamps.xy * turn, uLamps.zw * turn);
}`;

export const DEPTH_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vAt;
flat in vec2 vLean;
flat in vec2 vFall;
flat in vec2 vSun;
flat in vec4 vLamps;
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
/** 1 where there is a ring, where there is a background; and how dark the art's shade on that is. */
uniform vec3 uHas;
/** The level of the art's and the ring's smaller copies that is 128 texels a token radius wide. */
uniform vec2 uLod;
/** How thick the art's figure is: 1, less for small art. */
uniform float uThick;
uniform vec3 uRingTint;
uniform vec3 uBackTint;
/** The shares of the light from nowhere and of the two lights, and the lights' hues. */
uniform vec3 uShares;
uniform vec3 uHueA;
uniform vec3 uHueB;
uniform vec4 uColor;

const float LAMP_HEIGHT = ${glsl(LAMP_HEIGHT)};
const float LOW = ${glsl(RELIEF.low)};
const float HIGH = ${glsl(RELIEF.high)};
const float FLOOR = ${glsl(FLOOR)};
const float WALL = ${glsl(WALL)};
/** Without a ring the figure stands on the map: its heights begin a little over it. */
const float STAND = 0.26;
const float BODY = ${glsl(RELIEF.body)};
/** The shade of the ring's rim in its opening: warm, so what lies there keeps its colour. */
const vec3 SHADE = vec3(0.30, 0.34, 0.36);
/** How much stronger than daylight a lamp shapes what it falls on. */
const float LAMP = 2.0;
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

/** The light and dark of the art, blurred by soft steps of its smaller copies, and never finer than the screen shows it. */
float toneAt(vec2 uv, float soft) { return dot(textureLod(uArt, uv, uLod.x + max(soft, log2(pixel * 128.0))), vec4(0.24, 0.40, 0.11, 0.25)); }

/** The way a light at lamp falls on p along the token, the shorter the more it falls from above. */
vec2 fallOf(vec2 lamp, vec2 p) { vec2 away = p - lamp; return away / length(vec3(away, LAMP_HEIGHT)); }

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

/**
 * How much lighter or darker light falling along fall makes the art at p: by the bend of its body, read over more than
 * a cell of its heights or their grid would show, and finely by its own light and dark, as ink and paint catch it.
 */
float shapeAt(vec2 p, vec2 uv, vec2 fall, float strength) {
  float reach = 0.03 * max(uArtBox.z, uArtBox.w);
  float bend = (bodyAt(p + fall * reach) - bodyAt(p - fall * reach)) * BODY * (HIGH - LOW) / (2.0 * reach);
  vec2 lit = fall * 0.012 / uArtBox.zw;
  float grain = toneAt(uv + lit, 1.0) - toneAt(uv - lit, 1.0);
  return clamp(bend * 0.45 * strength, -0.12 * strength, 0.14 * strength) + clamp(grain * 0.55 * strength, -0.10 * strength, 0.16 * strength);
}

/**
 * How a lamp at lamp shapes the art at p: as daylight does and stronger, and by what daylight leaves out: the forms painted
 * between outline and ink, and the side of the whole figure that is nearer to it. Its light has its hue, its shade none.
 */
vec3 lampGain(vec2 p, vec2 uv, vec2 lamp, vec3 hue) {
  vec2 fall = fallOf(lamp, p);
  vec2 lit = fall * 0.045 / uArtBox.zw;
  float forms = clamp((toneAt(uv + lit, 3.2) - toneAt(uv - lit, 3.2)) * 0.9, -0.22, 0.26);
  float shape = shapeAt(p, uv, fall, LAMP) + forms - 0.34 * dot(fall, p);
  return shape > 0.0 ? shape * mix(vec3(1.0), hue * 1.5, 0.6) : vec3(max(shape, -0.6));
}

/** What a lamp adds to a ring's edge or wall that faces out, a unit vector. */
vec3 catches(vec2 facing, vec2 p, vec2 lamp, vec3 hue) { return max(0.0, -dot(facing, fallOf(lamp, p))) * mix(vec3(1.0), hue * 1.5, 0.75); }
vec3 lampsOn(vec2 facing, vec2 p) { return catches(facing, p, vLamps.xy, uHueA) * uShares.y + catches(facing, p, vLamps.zw, uHueB) * uShares.z; }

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
  bool lamps = uShares.y + uShares.z > 0.0;
  if (lamps && ring.a > 0.0) {
    // The rounded edges of its top, where its blurred outline falls off, catch a lamp on the side that faces it.
    vec2 e = vec2(0.03, 0.0);
    float l = uLod.y + 1.5;
    vec2 off = vec2(softAlpha(uRing, uRingBox, p - e.xy, l) - softAlpha(uRing, uRingBox, p + e.xy, l), softAlpha(uRing, uRingBox, p - e.yx, l) - softAlpha(uRing, uRingBox, p + e.yx, l));
    float much = min(length(off), 1.0);
    if (much > 0.001) ring.rgb = min(ring.rgb * (1.0 + 1.5 * much * lampsOn(off / length(off), p)), vec3(ring.a));
  }
  // A wall thinner than a pixel comes in with its width, so a pan never makes it appear at once.
  float shown = smoothstep(0.0, 1.0, length(vLean) * WALL / pixel);
  if (ring.a > 0.996 || shown <= 0.0) return ring;
  vec4 tone = textureLod(uRing, within(uRingBox, p + 0.5 * WALL * vLean), uLod.y + 3.0);
  // Seen past the middle the way the light falls, a token shows the walls that face the light: outer ones face away from its middle, inner ones toward it.
  vec3 light = vec3(clamp(1.0 + 0.9 * dot(vLean, vSun), 0.6, 1.4) * uShares.x + 0.75 * (1.0 - uShares.x));
  if (lamps) {
    vec2 from = p - uRim.xy;
    float far = max(length(from), 1e-4);
    light += 1.3 * lampsOn(from / far * (far > uRim.z * 1.08 ? 1.0 : -1.0), p);
  }
  vec3 side = min(tone.rgb / max(tone.a, 0.05) * light, 1.0);
  for (int i = 1; i <= SLICES; i++) {
    float down = float(i) / float(SLICES);
    at = within(uRingBox, p + down * WALL * vLean);
    // Slices lie in one another's shade, not on top of one another: a ring one can see through keeps its clearness.
    float more = max(0.0, textureGrad(uRing, at, rx, ry).a * inside(at, edge) * shown - ring.a);
    ring += vec4(side * mix(0.72, 0.34, down), 1.0) * more;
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
  // Shaped by each light by its share, and by the strength of a light close by, which paints its side in its hue.
  vec3 gain = vec3(shapeAt(p, uv, vSun, 1.0) * uShares.x);
  if (uShares.y > 0.0) gain += lampGain(p, uv, vLamps.xy, uHueA) * uShares.y;
  if (uShares.z > 0.0) gain += lampGain(p, uv, vLamps.zw, uHueB) * uShares.z;
  art.rgb = min(art.rgb * (1.0 + gain), vec3(art.a));

  float hole = uOpening.z > 0.0
    ? 1.0 - smoothstep(-pixel, pixel, length(vAt - uOpening.xy) - uOpening.z)
    : texture(uShape, within(uShapeBox, vAt)).a * inside(within(uShapeBox, vAt), pixel / uShapeBox.zw);

  bool ringed = uHas.x > 0.5;
  bool open = !ringed || length(vAt - uRim.xy) < uClear;
  vec4 ring = vec4(0.0);
  if (!open) {
    ring = ringAt(vAt);
    ring.rgb *= uRingTint;
    vec2 near = vAt - vFall * 0.085;
    if (ring.a > 0.0) ring.rgb *= 1.0 - 0.5 * softAlpha(uArt, uArtBox, near, uLod.x + 3.2) * slice(near);
  }

  // Under the ring: the background sunk in the opening, with the shade of the art and of the rim on it, and past it the shadows on the map.
  vec4 below = vec4(0.0);
  if (ring.a < 0.996) {
    vec4 back = vec4(0.0);
    if (hole > 0.0 && uHas.y > 0.5) {
      vec2 deep = vAt - (ringed ? FLOOR : 0.0) * vLean;
      back = textureGrad(uBack, clamp(within(uBackBox, deep), 0.004, 0.996), dx / uBackBox.zw, dy / uBackBox.zw) * vec4(uBackTint, 1.0);
      back.rgb *= 1.0 - uHas.z * softAlpha(uArt, uArtBox, deep - vFall * 0.10, uLod.x + 3.6);
      if (ringed) back.rgb *= 1.0 - SHADE * smoothstep(0.86, 1.14, length(deep - uRim.xy - vFall * 0.09) / uRim.z);
    }
    // The map lies as deep as the ring is high.
    vec2 ground = vAt + (ringed ? WALL : 0.0) * vLean;
    float ringShade = ringed ? softAlpha(uRing, uRingBox, ground - vFall * 0.07, uLod.y + 4.5) : 0.0;
    vec2 far = ground - vFall * (ringed ? 0.20 : 0.10);
    float artShade = softAlpha(uArt, uArtBox, far, uLod.x + 4.2);
    if (artShade > 0.0) artShade *= slice(far);
    below = over(back * hole, vec4(0.0, 0.0, 0.0, 0.5 * max(ringShade, artShade * 0.8)));
  }

  if (!ringed) {
    finalColor = over(art, below) * uColor;
    return;
  }

  // Two whole pictures, the art under the ring and the art over it, and the slice says how much of each: laid over each other they would double the art's soft edges.
  vec4 sunk = art * hole;
  // The rim shades what stays under it.
  float free = freed(p);
  sunk.rgb *= 1.0 - (1.0 - free) * 0.30 * smoothstep(0.84, 1.08, length(p - uRim.xy - vFall * 0.05) / uRim.z);
  finalColor = mix(over(ring, over(sunk, below)), over(art, over(ring, below)), slice(p)) * uColor;
}`;
