import { MAX_LAMPS } from './lamps';

/** A ring with the height of its wall, in the light. Uses the uniforms and the helpers of `depthShader.ts` and `shapeGlsl.ts`. */
export const RING_GLSL = `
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
`;
