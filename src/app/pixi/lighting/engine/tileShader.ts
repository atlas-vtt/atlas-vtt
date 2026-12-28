import { TILE_RAYS } from '../../../lighting/lightingConstants';
import { GLSL_VERSION, MAX_STEPS, TRACE_GLSL, fieldGlsl } from './glsl';

/**
 * A tile pass covers the corner `uExtent` (0..1) of its target, so passes can draw into scratch
 * targets larger than the tile; `vUv` spans the tile and `gl_FragCoord` is its texel index.
 * `uBand` is the share of the tile's rows one draw covers (first, last), on whole rows.
 */
export const tileVertex = `${GLSL_VERSION}
in vec2 aPosition;
uniform vec2 uExtent;
uniform vec2 uBand;
out vec2 vUv;
void main() {
  vUv = vec2(aPosition.x, mix(uBand.x, uBand.y, aPosition.y));
  gl_Position = vec4(vUv * uExtent * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * The walls one light's tile is traced through: two-way walls and, when `uHasOneWay` is set,
 * the one-way walls that block from its side.
 */
export const TILE_CLEARANCE_GLSL = `
uniform float uHasOneWay;
${fieldGlsl('uField')}
${fieldGlsl('uOneWay')}
float clearance(vec2 w) {
  float c = uFieldClearance(w);
  return uHasOneWay > 0.5 ? min(c, uOneWayClearance(w)) : c;
}`;

/**
 * Share of the flame each texel sees. Leak-proof by construction: a texel is lit only through
 * straight paths that sphere tracing proved clear of every capsule. The cone test proves the
 * whole cone to the flame clear (each ball of clearance covers the widening cone up to the next
 * step); a texel the flame's middle does not reach gets nothing (the rule's shadow: a large
 * flame lit the floor behind a slim pillar at half strength); otherwise `uRays` rays (at most
 * TILE_RAYS) to equal-area strips of the flame, at `uOffsets` across it (`chordOffsets`),
 * jittered within their strip, and the share seen beyond half lights it: the penumbra lies
 * inside the rule's reach and fades to nothing on its edge, where half the flame shows.
 * This is the raw tile: `tileSmoothFragment` smooths it.
 */
export const tileFragment = `${GLSL_VERSION}
in vec2 vUv;
uniform vec4 uTileRect;
uniform vec2 uLight;
uniform float uFlame;
uniform float uReach;
uniform float uRays;
uniform float uOffsets[${TILE_RAYS}];
out vec4 finalColor;
${TILE_CLEARANCE_GLSL}
${TRACE_GLSL}

bool reachesFrom(vec2 p, vec2 t, float c0) {
  vec2 d = t - p;
  float len = length(d);
  if (len < 1e-3) return true;
  if (c0 < 0.02) return false;
  if (len <= c0) return true;
  vec2 dir = d / len;
  float s = c0;
  for (int i = 1; i < ${MAX_STEPS}; i++) {
    float c = clearance(p + dir * s);
    if (c < 0.02) return false;
    if (len - s <= c) return true;
    s += c;
  }
  return false;
}

bool coneClear(vec2 p, float c0) {
  vec2 d = uLight - p;
  float len = length(d);
  if (len < 1e-3) return true;
  vec2 dir = d / len;
  float grow = uFlame / len;
  float s = 0.0;
  for (int i = 0; i < ${MAX_STEPS}; i++) {
    float c = i == 0 ? c0 : clearance(p + dir * s);
    float w = grow * s;
    if (c - w < 0.05) return false;
    float step = (c - w) / (1.0 + grow);
    if (s + step >= len) return true;
    s += step;
  }
  return false;
}

void main() {
  vec2 p = uTileRect.xy + vUv * uTileRect.zw;
  float vis = 0.0;
  // The tile is a square around the light's reach: its corners beyond it get no light anyway.
  if (distance(p, uLight) <= uReach) {
    float c0 = clearance(p);
    if (c0 > 0.0) {
      if (coneClear(p, c0)) vis = 1.0;
      // The rule counts light from the flame's middle: where that is hidden, the flame's edge
      // lights nothing, so a shadow's penumbra lies inside the rule's reach, never past it.
      else if (reachesFrom(p, uLight, c0)) {
        vec2 dir = normalize(uLight - p + vec2(1e-6));
        vec2 across = vec2(-dir.y, dir.x) * uFlame;
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
        int rays = int(uRays);
        float hit = 0.0;
        for (int k = 0; k < ${TILE_RAYS}; k++) {
          if (k >= rays) break;
          float lo = k > 0 ? uOffsets[k - 1] : -1.0;
          float hi = k + 1 < rays ? uOffsets[k + 1] : 1.0;
          float x = uOffsets[k] + jitter * (jitter < 0.0 ? uOffsets[k] - lo : hi - uOffsets[k]);
          if (reachesFrom(p, uLight + across * x, c0)) hit += 1.0;
        }
        // Half the flame shows on the rule's shadow edge: the penumbra fades to nothing there.
        vis = max(0.0, 2.0 * hit / float(rays) - 1.0);
      }
    }
  }
  finalColor = vec4(vis, 0.0, 0.0, 1.0);
}`;
