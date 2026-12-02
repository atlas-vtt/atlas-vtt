/**
 * What every kind of weather shares, after the liquids' patterns (`NOISE_GLSL`). Falling things are
 * drawn as one particle to a cell in a ladder of layers: layer j's cells are 2^j cells of the map
 * wide, and the layers drawn are those whose cells are at least `base` screen pixels wide, so
 * zooming out hands the weather to wider layers and it keeps its size on screen while it holds
 * on to the map. A layer moves by the drift of its class (`uDriftA.xy` … `uDriftB.zw`, in its own
 * cells), so the nearer, wider layers move faster on screen: depth. Each particle stays inside its
 * cell, so a pixel reads one cell per layer.
 */
export const WEATHER_GLSL = `
const float PI = 3.14159265359;

/** The drift of the layers of class \`k\` (0 to 3), in their own cells. */
vec2 layerDrift(float k) {
  if (k < 0.5) return uDriftA.xy;
  if (k < 1.5) return uDriftA.zw;
  if (k < 2.5) return uDriftB.xy;
  return uDriftB.zw;
}

/**
 * Layer \`i\` of a ladder of \`count\` layers (at least 2) whose cells are at least \`base\` screen
 * pixels wide, moving by \`classes\` drifts: \`q\` the place in its cells, \`j\` its level, \`pxq\` how
 * much of a cell a screen pixel covers. Returns how much of it is drawn (x: the first fades in as
 * the last fades out, so every zoom draws as much) and how near it is (y: 0 the finest, 1 the widest).
 */
vec2 ladderLayer(vec2 p, float px, float base, float count, float classes, int i, out vec2 q, out float j, out float pxq) {
  float level = log2(px * base);
  j = floor(level) + 1.0 + float(i);
  float t = j - level;
  float g = exp2(j);
  q = p / g - layerDrift(mod(j, classes));
  pxq = px / g;
  float weight = smoothstep(0.0, 1.0, t) * (1.0 - smoothstep(count - 1.0, count, t));
  return vec2(weight, clamp(t / count, 0.0, 1.0));
}

/** What the layers of class \`k\` move at, in their own cells a second. */
vec2 layerFlow(float k) {
  if (k < 0.5) return uFlowA.xy;
  if (k < 1.5) return uFlowA.zw;
  if (k < 2.5) return uFlowB.xy;
  return uFlowB.zw;
}

/**
 * A sine of \`turns\` whole turns, near enough (within 0.06): what every pixel works out several
 * times a layer is a few multiplications this way.
 */
float wave(float turns) {
  float t = 2.0 * fract(turns) - 1.0;
  return -4.0 * t * (1.0 - abs(t));
}

/** How fast \`wave\` changes, a turn. */
float waveSlope(float turns) {
  return 16.0 * abs(2.0 * fract(turns) - 1.0) - 8.0;
}

/**
 * Eddies: how far the air carries what drifts through a layer, in its cells, within about ±1.
 * Three waves of unlike run, width and pace, each moving the air across its own run (so the air
 * neither gathers nor thins), so neighbours are carried together and no path is straight. Each
 * fits the tile a whole number of times and passes whole cycles a loop. \`eddyTurns\` is how far
 * through its turn each wave is at \`q\` in layer \`j\`.
 */
vec3 eddyTurns(vec2 q, float j) {
  vec2 e = q / TILE;
  return vec3(
    dot(e, vec2(5.0, 2.0)) + cycles(419.0) + j * 0.33,
    dot(e, vec2(-3.0, 6.0)) - cycles(547.0) + j * 0.68,
    dot(e, vec2(7.0, -5.0)) + cycles(733.0) + j * 0.11);
}

vec2 eddy(vec3 turns) {
  return 0.42 * wave(turns.x) * vec2(-0.371, 0.928) + 0.34 * wave(turns.y) * vec2(0.894, 0.447) + 0.24 * wave(turns.z) * vec2(0.581, 0.814);
}

/** How fast \`eddy\` changes where the air stands, cells a second. */
vec2 eddyPace(vec3 turns) {
  return (0.42 * 419.0 * waveSlope(turns.x) * vec2(-0.371, 0.928) - 0.34 * 547.0 * waveSlope(turns.y) * vec2(0.894, 0.447) + 0.24 * 733.0 * waveSlope(turns.z) * vec2(0.581, 0.814)) / LOOP;
}

/**
 * Drifts and lulls, 0 to 1: how thick what layer \`j\` carries comes at \`q\`, two broad waves
 * crossing, carried with the layer. Asked for a cell's middle, so a particle is whole or not there.
 * Saver has none.
 */
float lull(vec2 q, float j) {
  if (uDetail < 0.5) return 0.5;
  vec2 e = q / TILE;
  return 0.5 + 0.25 * (wave(dot(e, vec2(3.0, 1.0)) + cycles(211.0) + j * 0.41) + wave(dot(e, vec2(-1.0, 2.0)) - cycles(157.0) + j * 0.77));
}

/** \`q\` with each row of layer \`j\`'s cells slid along by its own amount, so the cells stand in no columns. */
vec2 staggered(vec2 q, float j) {
  return vec2(q.x + fract(mod(floor(q.y), TILE) * 0.6180340 + j * 0.37), q.y);
}

/** Four numbers of one cell of a layer, its own for each \`salt\`. */
vec4 layerHash(vec2 cell, float j, float salt) {
  return hash42(mod(cell, TILE) + uSeed + vec2(j * 7.31 + salt, j * 3.17 - salt * 0.5));
}

/**
 * A particle's life in its cell when it lives \`k\` whole times a loop: x how far through this life
 * (0 to 1), y which life it is, counted within the loop so the clock's wrap goes on where it was.
 */
vec2 lifeOf(float k, float phase) {
  float turn = uTime * (k / LOOP) + phase;
  return vec2(fract(turn), mod(floor(turn), k));
}

/** Four numbers of life \`life\` of the particle whose cell has the numbers \`h\`: new ones each life, at the cost of a few multiplications. */
vec4 lifeHash(vec4 h, float life) {
  return fract(h.wzyx * vec4(7.31, 5.17, 9.13, 6.71) + life * vec4(0.371, 0.713, 0.529, 0.917));
}

/** Where in its cell a particle is born for life \`life\`: within \`margin\` of the middle, a new place each life. */
vec2 bornAt(vec2 cell, float j, float life, float margin) {
  return 0.5 + (hash22(mod(cell, TILE) + vec2(life * 0.37 + j, life * 0.71 - j)) - 0.5) * 2.0 * margin;
}

/**
 * Gusts, 0 to 1: broad bands about \`base\` screen pixels wide, two levels of noise blended as the
 * ladder's layers are, each carried by its class's drift in its own cells, so they sweep with
 * the wind as the falling things do and keep their size on screen at any zoom. Saver has none.
 */
float gust(vec2 p, float px, float base) {
  if (uDetail < 0.5) return 0.5;
  float level = log2(px * base);
  float g = 0.0;
  for (int i = 0; i < 2; i++) {
    float j = floor(level) + 1.0 + float(i);
    float t = j - level;
    float weight = i == 0 ? smoothstep(0.0, 1.0, t) : 1.0 - smoothstep(1.0, 2.0, t);
    g += weight * gnoise(p / exp2(j) - layerDrift(mod(j, 4.0)) + 5.3, vec2(TILE));
  }
  return clamp(0.5 + g * 1.4, 0.0, 1.0);
}

/** Across the wind, a quarter turn clockwise from it. */
vec2 acrossWind() { return vec2(-uWind.y, uWind.x); }

/** A streak \`len\` long along \`dir\` through \`at\`, \`width\` wide: its cover at \`f\` (x) and how far along it is from tail to head (y). */
vec2 streak(vec2 f, vec2 at, vec2 dir, float len, float width, float pxq) {
  vec2 r = f - at;
  float along = dot(r, dir);
  float side = dot(r, vec2(-dir.y, dir.x));
  float halfLen = len * 0.5;
  float dist = length(vec2(along - clamp(along, -halfLen, halfLen), side));
  return vec2(1.0 - smoothstep(width, width + pxq * 1.2, dist), clamp(along / max(len, 1e-4) + 0.5, 0.0, 1.0));
}

/** \`top\` laid over \`under\`, both premultiplied. */
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
`;
