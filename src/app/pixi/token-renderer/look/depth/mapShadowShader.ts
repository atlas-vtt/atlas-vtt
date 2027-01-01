import { placeFragment, PLACE_VERTEX, type Outlines } from './placeGlsl';
import { SHADOW_GLSL } from './shadowGlsl';

/** Where on the map a shadow may fall around the token, and the ring's close edge shadow. */
export const MAP_SHADE_REACH_GLSL = `
void mapShadeReach(out vec2 ground, out float near, out float ringEdge) {
  bool ringed = hasRing();
  // The map lies as deep as the ring is high.
  ground = vAt + (ringed ? WALL : 0.0) * vLean;
  // Out on the map more and more other light comes round the token, and what stands beside it hides less in its shade.
  // Art that moves cannot be blurred this wide: its box stands for it.
  float figure = !(uMapped.x > 0.5) ? 1.0 - smoothstep(0.0, 0.45, length(max(abs(ground - uArtBox.xy - 0.5 * uArtBox.zw) - 0.5 * uArtBox.zw, 0.0))) : artAlpha(ground, 0.2);
  // Thin parts that reach past the ring cover little of what is around them, and throw a shadow all the same: near the ring, not on the next token.
  near = smoothstep(0.0, 0.15, figure);
  vec2 ringPair = ringed ? ringAlphaPair(ground, 0.2, 0.025) : vec2(0.0);
  if (ringed) near = max(max(near, smoothstep(0.0, 0.3, ringPair.x)), 1.0 - smoothstep(1.12, 1.34, length(ground)));
  ringEdge = ringPair.y;
}
`;

/** How dark the map is at vAt in the token's shade. */
export const MAP_SHADE_GLSL = `${MAP_SHADE_REACH_GLSL}
float mapShade() {
  bool ringed = hasRing();
  vec2 ground;
  float near;
  float ringEdge;
  mapShadeReach(ground, near, ringEdge);
  float dark = 0.0;
  if (near > 0.001) {
    dark = (1.0 - dot(lightLeft(ground, GROUND, vec2(1.0, ringed && (uArc.y == 0.0 || !(uReaching > 0.5)) ? 0.0 : 1.0)), vec3(0.30, 0.59, 0.11))) * near;
  }
  return ringed ? max(dark, 0.36 * ringEdge) : dark;
}
`;

/** The token's shadow on the map alone, for pictures with shade maps: a mesh under the token's own (`depthPart.ts`). */
export const MAP_SHADOW_VERTEX = `#version 300 es
precision highp float;
${PLACE_VERTEX}
/** 0 where the token's body draws its shadow itself. */
uniform float uApart;
void main() {
  place();
  vec2 side = aUV * 2.0 - 1.0;
  // The corners of the hole in its middle (\`annulusOf\`) stay where they are.
  setAt((aPosition + step(-0.5, aUV.x) * uRadius * shadowGrowth(side) * side) * uApart);
}`;

export const mapShadowFragment = (outlines: Outlines): string => `#version 300 es
precision highp float;
precision highp sampler2D;
${placeFragment(outlines)}
${SHADOW_GLSL}${MAP_SHADE_GLSL}
void main() {
  dx = dFdx(vAt);
  dy = dFdy(vAt);
  pixel = max(length(dx), length(dy));
  finalColor = vec4(0.0, 0.0, 0.0, mapShade()) * uColor.a * uWorldColorAlpha.a;
}`;
