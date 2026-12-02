/**
 * Snow, seen from above: flakes in layers of depth, each born near the eye and falling away from
 * it, so it shrinks and sharpens until it lands and fades, and the next is born elsewhere in its
 * cell. No two fall alike. The air's eddies carry the flakes of a place together along bent paths,
 * and each has its own heading and pace within that, a slow sway and a quicker flutter. Most are
 * small and a few are large clumps; a flake is a plate that tumbles, so it narrows, widens and
 * glints as it turns. Far layers are small, sharp and slow, near ones larger, softer and faster,
 * drawn out along a strong wind. Gusts thicken and thin the fall in bands that sweep with the
 * wind, and heavy snow lays a pale veil over the ground.
 */
export const SNOW_GLSL = `
vec4 weather(vec2 p, float px) {
  if (uDensity <= 0.0) return vec4(0.0);
  float count = 2.0 + uDetail;
  float gusts = gust(p, px, 420.0);
  float fill = (0.12 + uDensity * 0.83) * mix(0.7, 1.2, gusts);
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
    q = staggered(q + eddy(eddyTurns(q, j)) * 0.5, j);
    vec2 cell = floor(q);
    vec4 h = layerHash(cell, j, 0.0);
    if (h.w >= fill) continue;
    vec2 life = lifeOf(700.0 + floor(h.z * 500.0), h.y);
    vec4 g = lifeHash(h, life.y);
    float near = layer.y * layer.y;
    // A flake's size on screen: most about a pixel far off and four near by, a few clumps up to three times that.
    float clump = g.z * g.z * g.z;
    float wide = mix(1.2, 4.2, near) * (0.6 + 2.2 * clump) * mix(1.25, 0.8, life.x);
    // Small flakes are sharp points, large ones soft all the way through.
    float softness = mix(0.5, 1.7, smoothstep(1.5, 6.0, wide)) * mix(1.2, 0.85, life.x);
    // How far a flake reaches for its radius: its widest lobe, half its soft edge and, near by, the wind's blur.
    float blur = mix(1.0, stretch, near);
    float lobed = 1.3 * (1.0 + softness * 0.5);
    float r = max(min(wide * pxq, 0.3 / (lobed * blur)), pxq * 0.8);
    float soft = max(pxq * 1.2, r * softness);
    float widest = 1.3 * (r + soft * 0.5);
    // What is left of the cell around the flake: its whole path stays inside, so the cell's edge never cuts it.
    float room = max(0.5 - widest * blur, 0.0);
    // Its sway and its flutter, in turns.
    float sway = cycles(900.0 + floor(h.x * 900.0)) + g.w;
    float flutter = cycles(2600.0 + floor(g.w * 2200.0)) + h.x;
    vec2 heading = uWind * (fract(g.z * 7.13) - 0.5) + side * (fract(g.w * 5.71) - 0.5);
    vec2 at = 0.5 + (g.xy - 0.5) * room * 1.1
      + heading * room * 0.3 * (life.x * 2.0 - 1.0)
      + (side * wave(sway) + uWind * 0.45 * wave(sway * 2.0 + h.x)) * room * 0.12 * (0.4 + clump)
      + side * wave(flutter) * room * 0.05;
    vec2 off = q - cell - at;
    vec2 blurred = vec2(dot(off, uWind) / blur, dot(off, side));
    float d = length(blurred);
    if (d > widest) continue;
    // No flake is round: a clump with two and three lobes of its own, turning with its sway and tipping with its flutter.
    vec2 n = blurred / max(d, 1e-6);
    float turn = h.x * TAU + wave(sway) * 1.3;
    float tip = 0.5 + 0.5 * wave(flutter + g.z);
    float two = (n.x * n.x - n.y * n.y) * cos(2.0 * turn) + 2.0 * n.x * n.y * sin(2.0 * turn);
    float three = n.x * (4.0 * n.x * n.x - 3.0) * cos(3.0 * turn + g.z * TAU) + n.y * (3.0 - 4.0 * n.y * n.y) * sin(3.0 * turn + g.z * TAU);
    d /= 1.0 + mix(0.06, 0.2, tip) * two + 0.09 * three;
    float flake = 1.0 - smoothstep(r - soft * 0.5, r + soft * 0.5, d);
    float fade = smoothstep(0.0, 0.12, life.x) * (1.0 - smoothstep(0.7, 1.0, life.x));
    float lit = mix(0.95, 0.5, near) * mix(0.78, 1.0, tip) * mix(1.0, 0.7, clump * near);
    alpha += flake * fade * layer.x * lit * (1.0 - alpha);
  }
  vec4 flakes = vec4(vec3(0.95, 0.97, 1.0) * alpha, alpha);
  float veil = (0.03 + 0.2 * uDensity * uDensity) * mix(0.6, 1.3, gusts);
  return over(flakes, vec4(vec3(0.9, 0.93, 0.98) * veil, veil));
}
`;
