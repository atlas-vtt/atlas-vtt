/**
 * Embers: sparks carried on the wind, each swirling on its own, flickering, and cooling from a
 * yellow-white core through orange to a dull red before it dies; a small glow around each, and
 * each rising towards the eye as it lives, so it grows a little before it fades. Fewer than
 * snowflakes, and their colour runs beyond their alpha, so they shine.
 */
export const EMBERS_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + uDetail;
  float fill = 0.08 + uDensity * 0.5;
  vec4 colour = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 24.0, count, 4.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 23.0);
    if (h.w >= fill) continue;
    vec2 life = lifeOf(500.0 + floor(h.z * 500.0), h.y);
    vec2 swirl = vec2(sin(TAU * (cycles(900.0 + floor(h.x * 600.0)) + h.y)), cos(TAU * (cycles(700.0 + floor(h.y * 500.0)) + h.x)));
    vec2 at = bornAt(cell, j, life.y, 0.16) + swirl * 0.12;
    float d = length(q - cell - at);
    float near = layer.y * layer.y;
    // A spark's core on screen: a pixel far off, three near by, growing as it rises; its glow four times as wide.
    float r = mix(1.0, 3.0, near) * mix(0.8, 1.2, h.x) * (1.0 + 0.4 * life.x) * pxq;
    float core = 1.0 - smoothstep(r - pxq * 0.7, r + pxq * 0.7, d);
    float reach = r * 4.0 + pxq * 2.0;
    float glow = exp(-3.0 * d * d / (reach * reach)) * (1.0 - smoothstep(0.12, 0.2, d));
    float heat = 1.0 - life.x;
    float flicker = 0.65 + 0.35 * sin(TAU * (cycles(30000.0 + floor(h.x * 9000.0)) + h.w));
    float alive = smoothstep(0.0, 0.06, life.x) * (1.0 - smoothstep(0.55, 1.0, life.x)) * flicker * layer.x;
    vec3 hot = mix(vec3(1.0, 0.32, 0.04), vec3(1.0, 0.86, 0.55), heat * heat);
    vec3 warm = mix(vec3(0.5, 0.05, 0.01), vec3(1.0, 0.42, 0.06), heat);
    vec4 spark = vec4(hot * core * 1.4 + warm * glow * 0.55, core * 0.9 + glow * 0.15) * alive;
    colour = over(spark, colour);
  }
  return colour;
}
`;
