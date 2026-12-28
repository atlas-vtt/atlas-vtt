const EXPLORED_VOGEL = Array.from({ length: 12 }, (_, i) => {
  const t = Math.sqrt((i + 0.5) / 12);
  const a = i * 2.39996323;
  const k = Math.exp(-2 * t * t);
  return { dx: Math.cos(a) * t, dy: Math.sin(a) * t, k };
});
const EXPLORED_TAPS_GLSL = EXPLORED_VOGEL.map(({ dx, dy, k }) => `vec3(${dx.toFixed(7)}, ${dy.toFixed(7)}, ${k.toFixed(7)})`).join(', ');
const EXPLORED_WEIGHT_SUM = (1 + EXPLORED_VOGEL.reduce((sum, { k }) => sum + k, 0)).toFixed(7);

/**
 * Explored memory read for the traced picture: blurred over a disc of two memory texels, shrunk
 * to the pixel's clearance from the walls that stop sight, so memory never smears across one: 12
 * Vogel taps, Gaussian in distance. A read takes in the memory texels around it, a diagonal of one
 * at most, so no tap comes nearer than that to a wall. On a large map that is wider than a wall:
 * there a wall's face remembers the floor in front of it, and where walls leave no room for that
 * (on a wall's centre line, in the corner of a junction), the one memory texel the pixel lies in,
 * or nothing where a wall lies between the pixel and that texel's middle.
 */
export const EXPLORED_TRACED_GLSL = `
const vec3 EXPLORED_TAPS[12] = vec3[12](${EXPLORED_TAPS_GLSL});
const float EXPLORED_WEIGHTS = ${EXPLORED_WEIGHT_SUM};
float exploredAt(vec2 w) {
  // The memory's scale is set by the map's longer side, whose texel count rounds least.
  vec2 size = vec2(textureSize(uExplored, 0));
  float texel = size.x >= size.y ? uMapSize.x / size.x : uMapSize.y / size.y;
  float footprint = 1.4143 * texel;
  float sd = uSightFieldDistance(w);
  if (footprint > uSightFieldParams.y && sd < footprint) {
    w = climbFromWallSight(w, footprint);
    sd = uSightFieldDistance(w);
    if (sd < footprint) {
      // A texel whose middle lies behind a wall was recorded from there, and one whose middle can be
      // reached lies whole on this side of every wall (a wall is as thick as the texel is wide).
      vec2 cell = clamp(floor(w / uMapSize * size), vec2(0.0), size - 1.0);
      return sightReaches(w, (cell + 0.5) / size * uMapSize) ? texelFetch(uExplored, ivec2(cell), 0).r : 0.0;
    }
  }
  float r = min(2.0 * texel, sd - max(uSightFieldParams.y, footprint));
  vec2 invMap = 1.0 / uMapSize;
  float sum = textureLod(uExplored, clamp(w * invMap, 0.0, 1.0), 0.0).r;
  if (r < 0.25 * texel) return sum;
  for (int i = 0; i < 12; i++) {
    vec3 tap = EXPLORED_TAPS[i];
    sum += tap.z * textureLod(uExplored, clamp((w + tap.xy * r) * invMap, 0.0, 1.0), 0.0).r;
  }
  return sum / EXPLORED_WEIGHTS;
}`;

/** Polygon picture read: no wall field, one bilinear read of the stamped memory. */
export const EXPLORED_POLYGONS_GLSL = `
float exploredAt(vec2 w) {
  return textureLod(uExplored, clamp(w / uMapSize, 0.0, 1.0), 0.0).r;
}`;
