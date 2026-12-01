/**
 * Mist: slow banks of fog low over the ground, two of them crossing at their own pace (five and
 * twelve cells across), rolled by a third field, thin in places and thick in others. Its detail
 * stops well before the screen's pixels, so it stays soft at every zoom: banks over the whole map,
 * wisps close by. Lit tops and greyer hollows give it body on dark and bright maps alike.
 */
export const MIST_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  int octaves = 2 + int(uDetail);
  // Detail finer than about eight screen pixels is left out: fog has no hard edges.
  float soft = px * 4.0;
  vec2 r = p / 8.0 - uDriftB.xy;
  vec2 roll = vec2(gnoise(r, vec2(TILE)), gnoise(r + 31.7, vec2(TILE)));
  float near = fbm(p / 5.0 - uDriftA.xy + roll * 0.8, vec2(TILE), octaves, soft / 5.0);
  float far = fbm(p / 12.0 - uDriftA.zw - roll * 0.5 + 17.0, vec2(TILE), octaves, soft / 12.0);
  float bank = clamp(0.5 + near * 1.15 + far * 0.95, 0.0, 1.0);
  float thick = smoothstep(mix(0.62, 0.12, uDensity), 0.95, bank);
  float a = (0.08 + 0.5 * uDensity) * thick;
  vec3 colour = mix(vec3(0.7, 0.74, 0.8), vec3(0.95, 0.96, 0.97), smoothstep(0.35, 0.9, bank));
  return vec4(colour * a, a);
}
`;
