/**
 * Embers, seen from above: sparks lifted towards the eye and carried on the wind. The air's eddies
 * bend the paths of a place together, and each spark curls on its own within that and is drawn
 * out along the way it is going, a bright head with a tail, the longer the faster it flies. Most
 * are faint specks and a few are large and bright. A spark glows unevenly, flares where a gust
 * fans it, and cools from a yellow-white core through orange to a dull red before it dies; it
 * grows a little as it rises. They come in drifts that sweep with the wind, with lulls between.
 * Their colour runs beyond their alpha, so they shine.
 */
export const EMBERS_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + uDetail;
  float most = 0.05 + uDensity * 0.5;
  vec4 colour = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= count) break;
    vec2 q;
    float j;
    float pxq;
    vec2 layer = ladderLayer(p, px, 24.0, count, 4.0, i, q, j, pxq);
    if (layer.x <= 0.0) continue;
    vec3 turns = eddyTurns(q, j);
    q = staggered(q + eddy(turns) * 0.7, j);
    vec2 cell = floor(q);
    float drifts = lull(cell + 0.5, j);
    vec4 h = layerHash(cell, j, 23.0);
    if (h.w >= most * mix(0.45, 1.4, drifts)) continue;
    float lives = 600.0 + floor(h.z * 900.0);
    vec2 life = lifeOf(lives, h.y);
    vec4 g = lifeHash(h, life.y);
    float near = layer.y * layer.y;
    float size = g.z * g.z * g.z;
    // A spark's core on screen: a pixel far off, under three near by, a few up to three times that, growing as it rises.
    float r = clamp(mix(1.0, 2.6, near) * (0.7 + 2.0 * size) * (1.0 + 0.5 * life.x) * pxq, pxq * 0.6, 0.1);
    float room = 0.5 - r;
    // Its own path: a heading for this life and two turns of unlike pace, and what it moves at along them.
    float slow = 700.0 + floor(h.x * 800.0);
    float quick = 1900.0 + floor(g.w * 1700.0);
    float a = cycles(slow) + g.w;
    float b = cycles(quick) + h.x;
    vec2 heading = (vec2(fract(g.z * 7.13), fract(g.w * 5.71)) - 0.5) * room * 0.7;
    float wide = room * 0.15;
    vec2 at = 0.5 + (g.xy - 0.5) * room * 0.64
      + heading * (life.x - 0.5)
      + wide * vec2(wave(a) + 0.4 * wave(b), 0.8 * wave(a + h.y) + 0.4 * wave(b + 0.25));
    vec2 f = q - cell;
    vec2 back = f - at;
    float d = length(back);
    float reach = r * 5.0 + pxq * 2.5;
    // Its tail is never longer than a fifth of the room it has; beyond that and its glow there is none of it.
    if (d > reach * 1.3 + room * 0.2) continue;
    // What it moves at over the map: its layer's drift, the eddy carrying it, and its own path.
    vec2 flying = layerFlow(mod(j, 4.0)) - eddyPace(turns) * 0.7
      + heading * (lives / LOOP)
      + wide / LOOP * vec2(slow * waveSlope(a) + 0.4 * quick * waveSlope(b), 0.8 * slow * waveSlope(a + h.y) + 0.4 * quick * waveSlope(b + 0.25));
    float pace = length(flying);
    vec2 dir = pace > 1e-5 ? flying / pace : vec2(0.0, 1.0);
    // Drawn out over a twenty-fourth of a second of its flight: a head as wide as the spark, a tail that thins and dims.
    float len = min(pace / 24.0, room * 0.2);
    float along = clamp(1.0 + dot(back, dir) / max(len, 1e-5), 0.0, 1.0);
    float off = length(back + dir * len * (1.0 - along));
    float width = r * mix(0.2, 1.0, along);
    float body = (1.0 - smoothstep(width - pxq * 0.7, width + pxq * 0.7, off)) * along * along;
    // Hottest in the middle of its head.
    float middle = exp(-1.5 * d * d / (r * r));
    float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    float glow = exp(-3.0 * d * d / (reach * reach)) * smoothstep(0.0, 0.12, edge);
    float heat = (1.0 - life.x) * mix(0.8, 1.0, size);
    float flare = 0.62 + 0.24 * wave(cycles(5000.0 + floor(h.x * 3000.0)) + g.w) + 0.14 * wave(cycles(11000.0 + floor(g.z * 5000.0)) + h.y);
    float fanned = flare * mix(0.8, 1.25, drifts) * mix(0.8, 1.3, size);
    float alive = smoothstep(0.0, 0.05, life.x) * (1.0 - smoothstep(0.6, 1.0, life.x)) * fanned * layer.x;
    vec3 hot = mix(vec3(1.0, 0.32, 0.04), vec3(1.0, 0.9, 0.62), heat * mix(0.55, 1.0, middle));
    vec3 warm = mix(vec3(0.5, 0.05, 0.01), vec3(1.0, 0.42, 0.06), heat);
    vec4 spark = vec4(hot * body * 1.6 + warm * glow * 0.8, body * 0.9 + glow * 0.2) * alive;
    colour = over(spark, colour);
  }
  return colour;
}
`;
