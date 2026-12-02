/**
 * Clouds: their soft shadows drifting over the map, about sixteen cells across, ragged at the
 * edges and changing shape as a slower field folds them; denser weather leaves fewer gaps of
 * sun. A shadow's detail stops well before the screen's pixels, so its edge stays soft at any zoom.
 */
export const CLOUDS_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  vec2 c = p / 16.0;
  int octaves = uDetail > 1.5 ? 5 : uDetail > 0.5 ? 4 : 3;
  vec2 f = c * 0.5 - uDriftA.zw;
  vec2 fold = vec2(gnoise(f, vec2(TILE * 0.5)), gnoise(f + 19.1, vec2(TILE * 0.5)));
  float n = fbm(c - uDriftA.xy + fold * 0.7, vec2(TILE), octaves, px * 3.0 / 16.0);
  float cover = mix(0.32, -0.3, uDensity);
  float shade = smoothstep(cover - 0.1, cover + 0.28, n);
  float a = 0.42 * shade;
  return vec4(vec3(0.0, 0.01, 0.03) * a, a);
}
`;
