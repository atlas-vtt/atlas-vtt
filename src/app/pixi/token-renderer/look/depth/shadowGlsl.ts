import { MAX_LAMPS, SUN_FALL } from './lamps';

const glsl = (value: number): string => value.toFixed(4);

/**
 * The shadows a token casts, on itself and on the map. A place in shade looks toward the light: what of the token its
 * way there meets lies between them. The art is one sheet, so that is one place, found in a few steps as the parallax
 * finds its own. High parts throw a long soft shadow and low ones a short sharp one, and each light has its own, which
 * takes only that light away. Uses the uniforms and the helpers of `depthShader.ts`.
 */
export const SHADOW_GLSL = `
/** How dark a place in the full shade of the light from nowhere is, and of a lamp: some light always comes round. */
const float SUN_SHADE = 0.46;
const float LAMP_SHADE = 0.76;
/** How much wider a shadow's edge gets by the height it falls from, and how wide it is at least, in radii. */
const float SPREAD = 0.14;
const float SHARPEST = 0.018;
/** The light from nowhere as a lamp so far that its light falls the same everywhere. */
vec3 sunOver(vec2 g) { return vec3(g - vSun * 20.0, 46.0); }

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
  float z = uHas.x < 0.5 ? STAND * 0.8 : 0.5 * (LOW + HIGH);
  float rise = 0.0;
  vec2 q = g;
  // Each step goes only a part of the way: on the steep side of a round body the whole of it would swing from side to side.
  for (int i = 0; i < 4; i++) {
    q = g + (lamp.xy - g) * clamp((z - ground) / (lamp.z - ground), 0.0, 0.8);
    rise = heightAt(q) - ground;
    z = mix(z, ground + max(rise, 0.01), 0.6);
  }
  // What lies deeper than the place throws nothing up on it.
  if (rise <= 0.0) return 0.0;
  float wide = SHARPEST + SPREAD * (z - ground);
  float there = artAlpha(q, wide);
  if (there < 0.003) return 0.0;
  // Art the ring cuts off is not there to cast anything.
  float kept = uHas.x < 0.5 ? 1.0 : max(freedAbout(q, wide), uOpening.z > 0.0 ? 1.0 - smoothstep(0.94, 1.06, length(q - uRim.xy) / uRim.z) : openAt(q, 0.05));
  return there * kept * smoothstep(0.0, 0.07, rise);
}

/** The same of the ring, whose wall stands on the map: slices of it up to its top throw one shadow, each as wide as leaves no gap to the next. */
float ringCast(vec2 g, float ground, vec3 lamp) {
  if (uHas.x < 0.5 || ground > -0.005) return 0.0;
  vec2 way = (lamp.xy - g) * (-ground / (lamp.z - ground));
  float clear = 1.0;
  for (int i = 1; i <= 3; i++) {
    float up = float(i) / 3.0;
    clear *= 1.0 - blurAlpha(uRing, uRingBox, g + way * up, uLod.y, max(SHARPEST - SPREAD * ground * up, length(way) * 0.16));
  }
  return 1.0 - clear;
}

float shaded(vec2 g, float ground, vec3 lamp, vec2 by) {
  float ring = by.x > 0.0 ? by.x * ringCast(g, ground, lamp) : 0.0;
  float art = by.y > 0.0 ? by.y * artCast(g, ground, lamp) : 0.0;
  return 1.0 - (1.0 - ring) * (1.0 - art);
}

/** What the shadows of the ring and of the art (by how much each counts, \`by\`) leave of the light at \`g\`, \`ground\` high. */
vec3 lightLeft(vec2 g, float ground, vec2 by) {
  vec3 left = vec3(1.0);
  if (uSunShare > 0.02) left -= uSunShare * SUN_SHADE * shaded(g, ground, sunOver(g), by);
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    float share = vLamps[i].w;
    if (share > 0.02) left -= share * LAMP_SHADE * shaded(g, ground, vLamps[i].xyz, by) * mix(vec3(1.0), uHues[i].rgb, 0.35);
  }
  return max(left, 0.0);
}
`;

export const SUN_GLSL = `const vec2 SUN = vec2(${glsl(SUN_FALL[0])}, ${glsl(SUN_FALL[1])});`;
