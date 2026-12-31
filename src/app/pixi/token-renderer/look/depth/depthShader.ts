import { MAX_LAMPS } from './lamps';
import { placeFragment, PLACE_VERTEX, type Outlines } from './placeGlsl';
import { MAP_SHADE_REACH_GLSL } from './mapShadowShader';
import { RELIEF } from './relief';
import { RING_GLSL } from './ringGlsl';
import { SHADOW_GLSL, SUN_GLSL } from './shadowGlsl';
import { SHAPE_GLSL } from './shapeGlsl';

/**
 * Draws a token as `relief.ts` lays it out. `whole` with its shadow on the map; else that lies in a mesh of its own
 * under it (`mapShadowShader.ts`), whose pixels are many and need little of this.
 */

const glsl = (value: number): string => value.toFixed(4);

export const depthVertex = (whole: boolean): string => `#version 300 es
precision highp float;
precision highp sampler2D;
${PLACE_VERTEX}
flat out vec2 vSun, vPainted;
flat out vec3 vEyeDir, vSunDir;
flat out vec4 vRingWhole;
flat out float vLeanLen;
flat out vec4 vLamps[${MAX_LAMPS}];

uniform sampler2D uRing;
uniform vec3 uPaintedBy;
/** Where the lamps stand from the token's middle along the map, their heights over it, and their shares of the light. */
uniform vec4 uLamps[${MAX_LAMPS}];
${SUN_GLSL}

void main() {
  mat2 turn = place();
  vLeanLen = length(vLean);
  vSun = SUN * turn;
  vPainted = uPaintedBy.xy * turn;
  vEyeDir = normalize(vec3(-vLean, 1.0));
  vSunDir = normalize(vec3(-vSun, 0.92));
  vRingWhole = uHas.x > 0.5 ? textureLod(uRing, vec2(0.5), 12.0) : vec4(1.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) vLamps[i] = vec4(uLamps[i].xy * turn, uLamps[i].zw);
  // The hull grows on each side only as far as what is drawn there reaches.
  vec2 side = aUV * 2.0 - 1.0;
  vec2 artLean = (!(uHas.x > 0.5) || uArc.y > 0.0) ? max(max(${glsl(RELIEF.high)} * vLean * side, ${glsl(RELIEF.low)} * vLean * side), 0.0) + 0.02 : vec2(0.0);
  setAt(aPosition + uRadius * max(artLean, ${whole ? 'shadowGrowth(side)' : 'wallGrowth(side) + 0.03'}) * side);
}`;

export const depthFragment = (outlines: Outlines, whole: boolean): string => `#version 300 es
precision highp float;
precision highp sampler2D;
${placeFragment(outlines)}
flat in vec2 vSun, vPainted;
flat in vec3 vEyeDir, vSunDir;
flat in vec4 vRingWhole;
flat in float vLeanLen;
flat in vec4 vLamps[${MAX_LAMPS}];

uniform sampler2D uBack, uPainted;
uniform vec4 uBackBox;
/** uMeets: inner edge radius where art must rise over the ring. */
uniform float uMeets, uSunShare;
uniform vec3 uRingTint, uBackTint, uPaintedBy;
uniform vec4 uHues[${MAX_LAMPS}];
const int SLICES = 12;
// The art is read from finer copies of its picture than its size asks for: blended between two of them it lost a fifth of
// its fine detail. Measured on painted figures 130 to 300 pixels large, less gains nothing in calm and more flickers as the map moves.
const float SHARP = 0.6;

vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }

${SHAPE_GLSL}
${SHADOW_GLSL}${whole ? MAP_SHADE_REACH_GLSL : ''}
/** How much of the art at p, seen here, lies over the ring: further in there is no ring for it to lie over. A painted mask is meant as painted. */
float slice(vec2 p) {
  if (!hasRing()) return 1.0;
  return freed(p) * (uArc.z > 1.5 ? 1.0 : smoothstep(0.80, 0.92, length(vAt - uRim.xy) / uMeets));
}

${RING_GLSL}
void main() {
  dx = dFdx(vAt);
  dy = dFdy(vAt);
  pixel = max(length(dx), length(dy));

  float hole = openExact(vAt);
  bool ringed = hasRing();
  bool open = !ringed || length(vAt - uRim.xy) < uClear;

  vec2 pA = vAt - LOW * vLean;
  vec2 pB = vAt - HIGH * vLean;
  vec2 lo = min(pA, pB), hi = max(pA, pB);
  bool inArtBox = all(greaterThanEqual(hi, uArtBox.xy - pixel)) && all(lessThanEqual(lo, uArtBox.xy + uArtBox.zw + pixel));
  // Outside the overflow arc (or without overflow) the ring sits in front of the art, so an opaque ring occludes it completely.
  bool mayBeAbove = !ringed || (uArc.y > 0.0 && inArtBox && (uArc.z > 1.5 || length(vAt - uRim.xy) > 0.80 * uMeets) && (uArc.z > 0.5 || !segmentPastArc(pA, pB, vArcCos.z)));

  // Drawn at this one place: Windows compiles it anew for each place that calls it, and it is half of the shader.
  vec4 ring = open ? vec4(0.0) : drawnRing();
  int need = ring.a > 0.0 && uArc.y > 0.0 && uReaching > 0.5 ? 1 : 0;
  bool opaqueRingOnly = !mayBeAbove && ring.a >= 0.996;

  vec2 p = vAt;
  vec4 art = vec4(0.0);
  float above = 0.0;
  vec4 back = vec4(0.0);
  vec2 deep = vAt;
  float backScale = 1.0;
  vec4 sunk = vec4(0.0);
  float sunkZ = 0.0;
  float sunkBy = 0.0;
  ${whole ? 'vec2 mapGround = vAt; float mapNear = 0.0; float mapRingEdge = 0.0; float mapDark = 0.0; bool wantMap = false;' : ''}

  if (!opaqueRingOnly) {
    bool inArt = inArtBox && (mayBeAbove || hole > 0.0);
    if (inArt) {
      if (vLeanLen > 1e-4) {
        int steps = vLeanLen > 0.32 ? 4 : vLeanLen > 0.14 ? 3 : 2;
        for (int i = 0; i < 4; i++) {
          if (i >= steps) break;
          p = vAt - heightAt(p) * vLean;
        }
      }
      above = mayBeAbove ? slice(p) : 0.0;
      if (hole > 0.0 || above > 0.0) {
        vec2 uv = within(uArtBox, p);
        if (all(greaterThanEqual(uv, -pixel / uArtBox.zw)) && all(lessThanEqual(uv, 1.0 + pixel / uArtBox.zw))) {
          art = textureGrad(uArt, uv, SHARP * dx / uArtBox.zw, SHARP * dy / uArtBox.zw) * inside(uv, pixel / uArtBox.zw);
          if (art.a > 0.0) art.rgb = shadeArt(art, p, uv);
        }
      }
    }
    if (art.a <= 0.0) above = 0.0;

    float seen = 1.0 - art.a * mix(hole, 1.0, above);

    // Under the ring: the background sunk in the opening, with the shade of the art and of the rim on it, and past it the shadows on the map.
    if (ring.a < 0.996 && seen > 0.004) {
      if (hole > 0.0 && uHas.y > 0.5) {
        deep = vAt - (ringed ? FLOOR : 0.0) * vLean;
        back = textureGrad(uBack, clamp(within(uBackBox, deep), 0.004, 0.996), dx / uBackBox.zw, dy / uBackBox.zw) * vec4(uBackTint, 1.0);
        if (uHas.z > 0.0) {
          back.rgb /= max(textureGrad(uPainted, clamp(within(uBackBox, deep), 0.0, 1.0), dx / uBackBox.zw, dy / uBackBox.zw).r, 0.3);
          back.rgb *= min(1.0, uHas.z * 1.02 / max(dot(back.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-3));
        }
        // Close under the art and in the corner of the wall hardly any light comes.
        float corner = !ringed ? 0.0 : uOpening.z > 0.0 ? smoothstep(0.90, 1.12, length(deep - uRim.xy) / uRim.z) : 1.0 - openSoft(deep, 0.1);
        float ao = artAlpha(deep, 0.055);
        if (ao > 0.0) ao *= 1.0 - smoothstep(-0.06, 0.18, heightAt(deep));
        backScale = (1.0 - 0.14 * ao) * (1.0 - 0.22 * corner);
        need |= 2;
      }
      ${whole ? `if (back.a * hole < 0.996) {
        wantMap = true;
        mapShadeReach(mapGround, mapNear, mapRingEdge);
        if (mapNear > 0.001) need |= 8;
      }` : ''}
    }

    // Two whole pictures, the art under the ring and the art over it, and the slice says how much of each: laid over each other they would double the art's soft edges.
    if (ringed && art.a > 0.0) {
      sunk = art * hole;
      // The ring keeps the light from what lies deeper than its top.
      if (sunk.a > 0.0 && above < 0.996 && ring.a < 0.996) {
        sunkZ = heightAt(p);
        sunkBy = (1.0 - freed(p)) * clamp(-sunkZ / 0.04, 0.0, 1.0);
        if (sunkBy > 0.0) need |= 4;
      }
    }
  }

  // Shadows are asked at this one place: Windows compiles lightLeft anew for each call site, which was most of its compile time.
  while (need != 0) {
    int job;
    vec2 g;
    float h;
    vec2 by;
    if ((need & 1) != 0) {
      job = 1; need ^= 1;
      g = vAt; h = 0.0; by = vec2(0.0, 1.0);
    } else if ((need & 2) != 0) {
      job = 2; need ^= 2;
      g = deep; h = ringed ? FLOOR : -WALL; by = vec2(1.0);
    }${whole ? ` else if ((need & 4) != 0) {
      job = 4; need ^= 4;
      g = p; h = min(sunkZ, -0.02); by = vec2(1.0, 0.0);
    } else {
      job = 8; need ^= 8;
      g = mapGround; h = GROUND; by = vec2(1.0, ringed && (uArc.y == 0.0 || !(uReaching > 0.5)) ? 0.0 : 1.0);
    }` : ` else {
      job = 4; need ^= 4;
      g = p; h = min(sunkZ, -0.02); by = vec2(1.0, 0.0);
    }`}
    vec3 left = lightLeft(g, h, by);
    if (job == 1) {
      // A ring is dark enough by itself to swallow a shadow as faint as paper shows it.
      ring.rgb = inShade(ring.rgb, left * mix(vec3(1.0), sqrt(left), 0.6));
    } else if (job == 2) {
      back.rgb = inShade(back.rgb, left) * backScale;
    } else if (job == 4) {
      sunk.rgb *= mix(vec3(1.0), left, sunkBy);
    }${whole ? ` else {
      mapDark = (1.0 - dot(left, vec3(0.30, 0.59, 0.11))) * mapNear;
    }` : ''}
  }

  if (opaqueRingOnly) {
    finalColor = ring * uColor * uWorldColorAlpha;
    return;
  }
  vec4 below = ${whole ? 'wantMap ? over(back * hole, vec4(0.0, 0.0, 0.0, ringed ? max(mapDark, 0.36 * mapRingEdge) : mapDark)) : back * hole' : 'back * hole'};
  if (!ringed) {
    finalColor = over(art, below) * uColor * uWorldColorAlpha;
    return;
  }
  if (art.a <= 0.0) {
    finalColor = over(ring, below) * uColor * uWorldColorAlpha;
    return;
  }
  finalColor = mix(over(ring, over(sunk, below)), over(art, over(ring, below)), above) * uColor * uWorldColorAlpha;
}`;
