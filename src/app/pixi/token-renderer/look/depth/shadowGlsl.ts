import { SUN_FALL } from './lamps';
import { ART_GROUND } from './relief';
import { MAX_THROWN } from './thrownShadows';

const glsl = (value: number): string => value.toFixed(4);

/**
 * The shadows a token casts, on itself and on the map. A place in shade looks toward the light: what of the token its
 * way there meets lies between them. The art is one sheet, so that is one place, found in a few steps as the parallax
 * finds its own. High parts throw a long soft shadow and low ones a short sharp one, and each light has its own, which
 * takes only that light away. Uses the uniforms and the helpers of `depthShader.ts`.
 */
export const SHADOW_GLSL = `
/** How much wider a shadow's edge gets by the height it falls from, and how wide it is where it touches what throws it, in radii. */
const float SPREAD = 0.075;
const float SHARPEST = 0.008;
/** How much richer a colour is in full shade. */
const float DEEPENS = 0.55;

/** Whether the art about \`wide\` radii around p comes over the ring, so the end of its slice throws a soft shadow as its outline does. */
float freedAbout(vec2 p, float wide) {
  if (uHas.x < 0.5 || uArc.y == 0.0) return freed(p);
  if (uArc.z < 0.5) { float soft = degrees(wide / max(length(p), 0.25)); return 1.0 - past(p, -3.0 - soft, soft); }
  float sum = 0.0;
  for (int i = 0; i < 4; i++) sum += freed(p + AROUND[i] * wide);
  return 0.25 * sum;
}

/** How much of \`lamp\` (its height last) the art keeps from the place \`g\` that lies \`ground\` high. */
float artCast(vec2 g, float ground, vec3 lamp) {
  vec2 ray = lamp.xy - g;
  float invH = 1.0 / (lamp.z - ground);
  vec2 far = g + ray * clamp((HIGH - ground) * invH, 0.0, 0.8);
  if (uMapped.x > 0.5) {
    float span = max(uArtBox.z, uArtBox.w) * 0.8;
    vec2 mid = uArtBox.xy + 0.5 * uArtBox.zw;
    if (any(lessThan(max(g, far), mid - span)) || any(greaterThan(min(g, far), mid + span))) return 0.0;
  }
  // On the ring's top only art freed over the ring casts a shadow; skip rays whose whole segment lies past the arc.
  if (uHas.x > 0.5 && ground > -0.005 && uArc.z < 0.5 && uArc.y < 359.0) {
    float dg = dot(g, g), df = dot(far, far);
    if (dg >= 1e-8 && df >= 1e-8) {
      float cg = dot(g, vArcDir) * inversesqrt(dg);
      float cf = dot(far, vArcDir) * inversesqrt(df);
      if (cg <= vArcCos.y && cf <= vArcCos.y && (g.x * vArcDir.y - g.y * vArcDir.x) * (far.x * vArcDir.y - far.y * vArcDir.x) >= 0.0) return 0.0;
    }
  }
  float z = uHas.x < 0.5 ? STAND * 0.8 : 0.5 * (LOW + HIGH);
  float rise = 0.0;
  vec2 q = g;
  // Each step goes only a part of the way: on the steep side of a round body the whole of it would swing from side to side.
  for (int i = 0; i < 3; i++) {
    q = g + ray * clamp((z - ground) * invH, 0.0, 0.8);
    rise = heightAt(q) - ground;
    z = mix(z, ground + max(rise, 0.01), 0.68);
  }
  // What lies deeper than the place throws nothing up on it.
  if (rise <= 0.0) return 0.0;
  float wide = max(SHARPEST + SPREAD * (z - ground), ground > -0.005 ? 0.016 : 0.0);
  float there = artAlpha(q, wide);
  if (there < 0.003) return 0.0;
  // Art the ring cuts off is not there to cast anything, and art within it lies too deep to shade its top.
  float kept = uHas.x < 0.5 ? 1.0 : ground > -0.005 ? freedAbout(q, wide) : max(freedAbout(q, wide), uOpening.z > 0.0 ? 1.0 - smoothstep(0.94, 1.06, length(q - uRim.xy) / uRim.z) : openAt(q, 0.05));
  return there * kept * smoothstep(0.0, 0.07, rise);
}

/** The same of the ring, whose wall stands on the map: slices of it up to its top throw one shadow, each as wide as leaves no gap to the next. */
float ringCast(vec2 g, float ground, vec3 lamp) {
  if (uHas.x < 0.5 || ground > -0.005) return 0.0;
  vec2 way = (lamp.xy - g) * (-ground / (lamp.z - ground));
  float wayLen = length(way);
  if (uClear > 0.0) {
    float pad = 4.5 * max(max(SHARPEST - SPREAD * ground, wayLen * 0.10), 0.045);
    if (max(length(g - uRim.xy), length(g + way - uRim.xy)) < uRim.z - pad) return 0.0;
    // Outside a circular ring, a ray pointing away from its centre cannot cross the ring.
    vec2 ringMid = uRingBox.xy + 0.5 * uRingBox.zw;
    vec2 fromMid = g - ringMid;
    if (dot(fromMid, way) >= 0.0 && length(fromMid) > 0.5 * max(uRingBox.z, uRingBox.w) + pad) return 0.0;
  }
  float clear = 1.0;
  // Top slice first: it lands furthest into the ring and exits on the first read across the shadow's core.
  for (int i = 3; i >= 1; i--) {
    float up = float(i) / 3.0;
    clear *= 1.0 - ringAlpha(g + way * up, max(SHARPEST - SPREAD * ground * up, wayLen * 0.10));
    if (clear < 0.004) return 1.0;
  }
  return 1.0 - clear;
}

float shaded(vec2 g, float ground, vec3 lamp, vec2 by) {
  float ring = by.x > 0.0 ? by.x * ringCast(g, ground, lamp) : 0.0;
  float art = by.y > 0.0 && ring < 0.996 ? by.y * artCast(g, ground < FLOOR - 0.01 ? ${glsl(ART_GROUND)} : ground, lamp) : 0.0;
  return 1.0 - (1.0 - ring) * (1.0 - art);
}

/** What the shadows of the ring and of the art (by how much each counts, \`by\`) leave of the light at \`g\`, \`ground\` high. */
vec3 lightLeft(vec2 g, float ground, vec2 by) {
  vec3 left = vec3(1.0);
  for (int i = 0; i < ${MAX_THROWN}; i++) {
    if (vThrown[i].w <= 0.0) break;
    left -= uTakes[i].rgb * shaded(g, ground, vThrown[i].xyz, by);
  }
  return max(left, 0.0);
}

/** \`colour\` in the light that is left: shade deepens a colour, where less light alone would grey it. */
vec3 inShade(vec3 colour, vec3 left) {
  vec3 shade = colour * left;
  float grey = dot(shade, vec3(0.2126, 0.7152, 0.0722));
  return max(mix(vec3(grey), shade, 1.0 + DEEPENS * (1.0 - left.g)), 0.0);
}
`;

export const SUN_GLSL = `const vec2 SUN = vec2(${glsl(SUN_FALL[0])}, ${glsl(SUN_FALL[1])});`;
