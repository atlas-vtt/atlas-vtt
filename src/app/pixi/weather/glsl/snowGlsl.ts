/**
 * Snow: soft flakes in layers of depth, each drifting with the wind, swaying across it and
 * settling: a flake fades in, drifts for a few seconds and fades where it lands, and the next is
 * born elsewhere in its cell. Far layers are small, sharp and slow, near ones larger, softer and
 * faster, drawn out along a strong wind. Gusts thicken and thin the fall in bands that sweep with
 * the wind, and heavy snow lays a pale veil over the ground.
 */
export const SNOW_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + uDetail;
  float gusts = gust(p, px, 420.0);
  float fill = (0.12 + uDensity * 0.83) * mix(0.75, 1.15, gusts);
  vec2 side = acrossWind();
  float stretch = 1.0 + uSpeed * uSpeed;
  float alpha = 0.0;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 10.0, count, 4.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 0.0);
    if (h.w >= fill) continue;
    vec2 life = lifeOf(700.0 + floor(h.z * 500.0), h.y);
    vec2 at = bornAt(cell, j, life.y, 0.16) + side * 0.08 * sin(TAU * (cycles(1100.0 + floor(h.x * 700.0)) + h.z));
    float near = layer.y * layer.y;
    // A flake's size on screen: a pixel and a half far off, up to six near by.
    float r = max(mix(1.5, 6.0, near) * mix(0.8, 1.2, h.x) * pxq, pxq * 0.9);
    float soft = max(pxq * 1.2, r * mix(0.4, 1.4, near));
    vec2 off = q - cell - at;
    float d = length(vec2(dot(off, uWind) / mix(1.0, stretch, near), dot(off, side)));
    float flake = 1.0 - smoothstep(r - soft * 0.5, r + soft * 0.5, d);
    float fade = smoothstep(0.0, 0.15, life.x) * (1.0 - smoothstep(0.65, 1.0, life.x));
    alpha += flake * fade * layer.x * mix(0.95, 0.55, near) * (1.0 - alpha);
  }
  vec4 flakes = vec4(vec3(0.95, 0.97, 1.0) * alpha, alpha);
  float veil = (0.03 + 0.2 * uDensity * uDensity) * mix(0.6, 1.3, gusts);
  return over(flakes, vec4(vec3(0.9, 0.93, 0.98) * veil, veil));
}
`;
