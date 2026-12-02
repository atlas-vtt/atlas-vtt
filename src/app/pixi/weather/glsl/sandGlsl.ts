/**
 * Sand: fine fast streaks along the wind in two classes of layers, through a haze of dust that
 * rolls with the wind in broad bands, as thick as the storm is dense.
 */
export const SAND_GLSL = `
/** The dust: noise in cells about 300 screen pixels wide, carried by the third drift and rolled by the fourth. */
float dust(vec2 p, float px) {
  float level = log2(px * 300.0);
  float haze = 0.0;
  for (int i = 0; i < 2; i++) {
    float j = floor(level) + 1.0 + float(i);
    float t = j - level;
    float weight = i == 0 ? smoothstep(0.0, 1.0, t) : 1.0 - smoothstep(1.0, 2.0, t);
    vec2 q = p / exp2(j) + float(i) * 13.7;
    vec2 roll = vec2(gnoise(q * 0.5 - uDriftB.zw, vec2(TILE * 0.5)), gnoise(q * 0.5 - uDriftB.zw + 7.3, vec2(TILE * 0.5)));
    haze += weight * fbm(q - uDriftB.xy + roll * 1.3, vec2(TILE), uDetail > 0.5 ? 3 : 2, px * 3.0 / exp2(j));
  }
  return clamp(0.5 + haze * 2.0, 0.0, 1.0);
}

vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + uDetail;
  float fill = 0.25 + uDensity * 0.65;
  float len = mix(0.3, 0.8, uSpeed);
  float alpha = 0.0;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 9.0, count, 2.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 13.0);
    if (h.w >= fill) continue;
    vec2 life = lifeOf(4000.0 + floor(h.z * 3000.0), h.y);
    float l = len * (0.7 + 0.3 * h.x);
    vec2 at = bornAt(cell, j, life.y, 0.46 - l * 0.5);
    vec2 line = streak(q - cell, at, uWind, l, max(pxq * 0.5, 0.005), pxq);
    alpha += line.x * line.y * sin(PI * life.x) * layer.x * 0.4 * (1.0 - alpha);
  }
  vec4 grains = vec4(vec3(0.93, 0.82, 0.62) * alpha, alpha);
  float cloud = dust(p, px);
  float haze = 0.03 + (0.12 + 0.4 * uDensity) * smoothstep(0.3, 0.85, cloud);
  vec3 tone = mix(vec3(0.66, 0.5, 0.3), vec3(0.86, 0.74, 0.54), smoothstep(0.45, 0.95, cloud));
  return over(grains, vec4(tone * haze, haze));
}
`;
