import { GLSL_VERSION, MAX_STEPS } from './glsl';
import { TILE_SMOOTH_GLSL } from './tileSmoothShader';

/** Triangles in world pixels, drawn into the tile over `uTileRect`. */
export const statueVertex = `${GLSL_VERSION}
in vec2 aPosition;
uniform vec4 uTileRect;
out vec2 vWorld;
void main() {
  vWorld = aPosition;
  gl_Position = vec4((aPosition - uTileRect.xy) / uTileRect.zw * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * The inside of a statue (`StatueTiles`): each texel takes the light of the floor in front of the
 * statue, where the way from the texel to the light has left the statue's own walls (`uOneWay`)
 * and stands clear of them. Another wall on that way (`uField`) stops the light as ever.
 */
export const statueFragment = `${GLSL_VERSION}
in vec2 vWorld;
uniform vec2 uLight;
out vec4 finalColor;
${TILE_SMOOTH_GLSL}
void main() {
  if (clearance(vWorld) < 0.02) discard;
  vec2 way = uLight - vWorld;
  float len = length(way);
  vec2 dir = way / max(len, 1e-3);
  float room = 4.0 * uTexel;
  float before = 0.0;
  float s = 0.0;
  bool left = false;
  bool lit = false;
  vec2 at = vWorld;
  for (int i = 0; i < ${MAX_STEPS}; i++) {
    // The light stands inside the statue too: the tile holds its light already.
    if (s >= len) break;
    at = vWorld + dir * s;
    if (uFieldClearance(at) < 0.02) break;
    float c = uOneWayClearance(at);
    if (c < 0.02) left = true;
    else if (left && (c >= room || c < before)) {
      lit = true;
      break;
    }
    before = max(c, 0.0);
    s += max(min(c, uFieldClearance(at)), 0.5 * uTexel);
  }
  if (!lit) discard;
  // After the loop, never in it: compiled into every step, the smoothing's reads take a driver minutes.
  finalColor = vec4(smoothedAt(ivec2(floor((at - uTileRect.xy) / uTexel))), 0.0, 0.0, 1.0);
}`;
