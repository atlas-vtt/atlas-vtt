import { MAX_LAMPS, SUN_FALL } from './lamps';
import { ROUND } from './relief';

/**
 * A ring with the height of its body, in the light. Uses the uniforms and the helpers of `depthShader.ts` and `shapeGlsl.ts`.
 * A ring's picture has light painted in it. Where its form is known (`uRelief`) that light is taken out and the scene's
 * put in its place; any other ring keeps its own and is only shaded by what its outline and its light and dark tell.
 */
export const RING_GLSL = `
/** Red and green the way each place of the ring faces, blue how much light is painted on it: 2 to the power of 5 b - 3. */
uniform sampler2D uRelief;
/** 1 where that is known, and how much the ring shines. */
uniform vec2 uRelieved;
const float ROUND = ${ROUND.toFixed(4)};
/** The light that reaches what faces away from a light, by what reaches a flat place. */
const float ROUNDABOUT = 0.19;
/** How high the light the rings are painted in stands, by how far it goes along the map. */
const float PAINTED_RISE = 0.92;
const vec2 SUN_PAINTED = vec2(${SUN_FALL.map((value) => value.toFixed(4)).join(', ')});

/** How deep the ring's body lies at p under its top: rounded toward its edges. */
float ringDeep(vec2 p) { return ROUND * (1.0 - smoothstep(0.42, 1.0, ringAlpha(p, 0.042))); }

/** How much light from the way \`to\` a place that faces \`facing\` has, by what a flat one has. */
float litFrom(vec3 facing, vec3 to) { return ROUNDABOUT + (1.0 - ROUNDABOUT) * max(dot(facing, to), 0.0) / max(to.z, 0.45); }
/** How brightly it shines toward \`eye\`: a wide sheen, and in it a glint. */
float shineOf(vec3 facing, vec3 to, vec3 eye) { float s = max(dot(facing, normalize(to + eye)), 0.0); return 0.4 * pow(s, 12.0) + 0.5 * uRelieved.y * pow(s, 60.0) / 0.3; }

/** The ring's colour at q in the scene's light instead of the one painted on it. */
vec3 relit(vec3 ring, float alpha, vec2 q, vec2 uv) {
  vec3 form = textureGrad(uRelief, uv, dx / uRingBox.zw, dy / uRingBox.zw).rgb;
  vec2 lean = form.rg * 2.0 - 1.0;
  vec3 facing = normalize(vec3(lean, sqrt(max(1.0 - dot(lean, lean), 0.03))));
  float painted = exp2(form.b * 5.0 - 3.0);
  vec3 eye = normalize(vec3(-vLean, 1.0));
  // By daylight a ring that is not turned is as painted.
  vec3 sun = normalize(vec3(-vSun, PAINTED_RISE));
  vec3 light = vec3(uSunShare * litFrom(facing, sun) / litFrom(facing, normalize(vec3(-SUN_PAINTED, PAINTED_RISE))));
  vec3 shine = vec3(0.6 * uSunShare * max(shineOf(facing, sun, eye) - shineOf(facing, sun, vec3(0.0, 0.0, 1.0)), 0.0));
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    if (vLamps[i].w <= 0.0) continue;
    vec3 to = normalize(vec3(vLamps[i].xy - q, vLamps[i].z));
    light += vLamps[i].w * litFrom(facing, to) / painted;
    shine += vLamps[i].w * shineOf(facing, to, eye) * mix(vec3(1.0), uHues[i].rgb, 0.5);
  }
  float much = clamp(light.g, 0.07, 6.0);
  vec3 lit = ring * much;
  // What was painted nearly black has the colour of ink: brought to light it takes the colour of the whole ring.
  vec4 whole = textureLod(uRing, vec2(0.5), 12.0);
  const vec3 WEIGHTS = vec3(0.2126, 0.7152, 0.0722);
  float bright = dot(lit, WEIGHTS);
  lit = mix(lit, whole.rgb * bright / max(dot(whole.rgb, WEIGHTS), 1e-3), 0.8 * smoothstep(1.1, 2.6, much));
  // Its light places are worn smooth and shine most, its cracks not at all.
  float smoothness = smoothstep(0.35, 1.7, dot(ring, WEIGHTS) / painted / max(dot(whole.rgb, WEIGHTS) * alpha / max(whole.a, 0.01), 1e-3));
  lit += uRelieved.y * shine * smoothness * alpha;
  // Bright places near full light and keep their hue, however close the lamp.
  float most = max(max(lit.r, lit.g), lit.b);
  float knee = 0.62 * alpha;
  float over = max(most - knee, 0.0) / max(alpha - knee, 1e-3);
  return over > 0.0 ? lit * (knee + (alpha - knee) * over / (1.0 + over)) / most : lit;
}

/** What the outline and the painted light and dark of a ring of unknown form tell of the light on it. */
vec3 shadedAsPainted(vec3 ring, float alpha, vec2 q, vec2 uv) {
  bool lamps = vLamps[0].w + vLamps[1].w + vLamps[2].w > 0.0;
  if (!lamps) return ring;
  // The rounded edges of its top, where its blurred outline falls off, catch a lamp on the side that faces it.
  vec2 e = vec2(0.03, 0.0);
  float l = uLod.y + 1.5;
  vec2 off = vec2(softAlpha(uRing, uRingBox, q - e.xy, l) - softAlpha(uRing, uRingBox, q + e.xy, l), softAlpha(uRing, uRingBox, q - e.yx, l) - softAlpha(uRing, uRingBox, q + e.yx, l));
  float much = min(length(off), 1.0);
  if (much > 0.001) ring *= 1.0 + 1.1 * much * lampsOn(off / length(off), q);
  float side = 0.0;
  float grain = 0.0;
  float fine = max(uLod.y + 0.5, uLod.y + log2(pixel * 128.0));
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    vec2 fall = fallOf(vLamps[i].xyz, q);
    // The side of its top nearer to a lamp is lighter.
    side += vLamps[i].w * dot(fall, q) * smoothstep(0.1, 0.9, length(vLamps[i].xy));
    vec2 step_ = fall * 0.012 / uRingBox.zw;
    if (vLamps[i].w > 0.0) grain += vLamps[i].w * dot(textureLod(uRing, uv + step_, fine).rgb - textureLod(uRing, uv - step_, fine).rgb, vec3(0.3, 0.5, 0.2));
  }
  return min(ring * (1.0 - 0.2 * side) * (1.0 + clamp(1.6 * grain, -0.3, 0.45)), vec3(alpha));
}

/** The ring as it stands at p, slices of it down from its rounded edges making its wall in its own colour without its grain. */
vec4 ringAt(vec2 p) {
  vec2 rx = dx / uRingBox.zw;
  vec2 ry = dy / uRingBox.zw;
  vec2 edge = pixel / uRingBox.zw;
  // Its rounded body, found as the art's place is; a ring that moves has no outline to round it by.
  vec2 q = p;
  bool rounded = uMapped.y > 0.5;
  if (rounded) for (int i = 0; i < 2; i++) q = p + ringDeep(q) * vLean;
  vec2 at = within(uRingBox, q);
  vec4 ring = textureGrad(uRing, at, rx, ry) * inside(at, edge);
  if (ring.a > 0.0) ring.rgb = uRelieved.x > 0.5 ? relit(ring.rgb, ring.a, q, at) : shadedAsPainted(ring.rgb, ring.a, q, at);
  // A wall thinner than a pixel comes in with its width, so a pan never makes it appear at once.
  float shown = smoothstep(0.0, 1.0, length(vLean) * WALL / pixel);
  if (ring.a > 0.996 || shown <= 0.0) return ring;
  bool lamps = vLamps[0].w + vLamps[1].w + vLamps[2].w > 0.0;
  vec4 tone = textureLod(uRing, within(uRingBox, p + 0.5 * WALL * vLean), uLod.y + 3.0);
  // Seen past the middle the way the light falls, a token shows the walls that face the light: outer ones face away from its middle, inner ones toward it.
  vec3 light = vec3(clamp(1.0 + 0.9 * dot(vLean, vSun), 0.6, 1.4) * uSunShare + 0.65 * (1.0 - uSunShare));
  if (lamps) {
    vec2 from = p - uRim.xy;
    float far = max(length(from), 1e-4);
    // A wall seen past the middle of the ring's width is its outer one.
    light += 1.1 * lampsOn(from / far * (far > 0.5 * uRim.z + 0.25 * uRingBox.z ? 1.0 : -1.0), p);
  }
  // The light painted on its edge is none of the wall's.
  if (uRelieved.x > 0.5) light /= clamp(exp2(textureLod(uRelief, within(uRingBox, p + 0.5 * WALL * vLean), 2.0).b * 5.0 - 3.0), 0.3, 1.6);
  vec3 wall = min(tone.rgb / max(tone.a, 0.05) * light, 1.0);
  for (int i = 1; i <= SLICES; i++) {
    // A rounded body reaches down to where its wall begins.
    float down = mix(rounded ? ROUND / WALL : 0.0, 1.0, float(i) / float(SLICES));
    at = within(uRingBox, p + down * WALL * vLean);
    // Slices lie in one another's shade, not on top of one another: a ring one can see through keeps its clearness.
    float more = max(0.0, textureGrad(uRing, at, rx, ry).a * inside(at, edge) * shown - ring.a);
    ring += vec4(wall * mix(uRelieved.x > 0.5 ? 0.9 : 0.72, 0.36, down), 1.0) * more;
  }
  return ring;
}
`;
