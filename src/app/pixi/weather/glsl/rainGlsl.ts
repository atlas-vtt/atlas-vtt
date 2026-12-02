/**
 * Rain: thin streaks along the wind, longer the harder it blows, in layers of depth that each
 * live a fraction of a second, thickening and thinning in sheets that sweep with the wind, over a
 * grey veil that darkens the ground as the sky does, and small rings where drops strike, which
 * hold on to the ground while the streaks fly past.
 */
export const RAIN_GLSL = `
/** Rings where drops strike: cells about 20 screen pixels wide, two levels blended, still on the ground. */
float splashes(vec2 p, float px) {
  float level = log2(px * 20.0);
  float cover = 0.0;
  for (int i = 0; i < 2; i++) {
    float j = floor(level) + 1.0 + float(i);
    float t = j - level;
    float weight = i == 0 ? smoothstep(0.0, 1.0, t) : 1.0 - smoothstep(1.0, 2.0, t);
    float g = exp2(j);
    vec2 q = p / g;
    float pxq = px / g;
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 41.0);
    if (h.w >= uDensity * 0.35) continue;
    vec2 life = lifeOf(8000.0 + floor(h.z * 4000.0), h.y);
    vec2 at = bornAt(cell, j, life.y, 0.2);
    // Out to four pixels or so, a ring a pixel wide.
    float radius = (0.5 + 3.5 * sqrt(life.x)) * pxq;
    float ring = 1.0 - smoothstep(pxq * 0.5, pxq * 1.5, abs(length(q - cell - at) - radius));
    cover = max(cover, ring * (1.0 - life.x) * weight);
  }
  return cover;
}

vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + uDetail;
  float sheets = gust(p, px, 520.0);
  float fill = (0.2 + uDensity * 0.75) * mix(0.7, 1.2, sheets);
  float len = mix(0.25, 0.68, uSpeed);
  float alpha = 0.0;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 12.0, count, 4.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 7.0);
    if (h.w >= fill) continue;
    vec2 life = lifeOf(9000.0 + floor(h.z * 4000.0), h.y);
    float l = len * (0.8 + 0.35 * h.x);
    vec2 at = bornAt(cell, j, life.y, 0.46 - l * 0.5);
    vec2 line = streak(q - cell, at, uWind, l, max(pxq * 0.45, 0.004), pxq);
    float fade = sin(PI * life.x);
    alpha += line.x * mix(0.25, 1.0, line.y) * fade * layer.x * mix(0.55, 0.32, layer.y) * (1.0 - alpha);
  }
  vec4 streaks = vec4(vec3(0.78, 0.84, 0.93) * alpha, alpha);
  float ring = splashes(p, px) * 0.5;
  vec4 rings = vec4(vec3(0.8, 0.86, 0.95) * ring, ring);
  float veil = (0.06 + 0.1 * uDensity) * mix(0.8, 1.15, sheets);
  return over(streaks, over(rings, vec4(vec3(0.03, 0.045, 0.07) * veil, veil)));
}
`;
