import type { Bend } from '../network/kernels';

/**
 * The network's operations as fragment shaders. A picture of numbers is one texture: four channels to a texel, and the
 * layers of four channels beside each other as tiles, `z` of them in a row. Nothing blends or filters, so half-float
 * textures are all it needs; the sums themselves are made in full precision.
 */

export const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp isampler2D;
uniform ivec3 size; out vec4 result;
vec4 cell(sampler2D x, ivec3 at, ivec2 pixel, int layer) { return texelFetch(x, ivec2(layer % at.z, layer / at.z) * at.xy + pixel, 0); }
void place(out ivec2 pixel, out int layer) { ivec2 texel = ivec2(gl_FragCoord.xy); ivec2 tile = texel / size.xy; pixel = texel % size.xy; layer = tile.y * size.z + tile.x; }`;

/** The error function is Abramowitz and Stegun 7.1.26, as in `simdKernels.ts`. */
const BENDS: Record<Bend, string> = {
  none: 'vec4 bend(vec4 x) { return x; }',
  relu: 'vec4 bend(vec4 x) { return max(x, 0.); }',
  gelu: `vec4 bend(vec4 x) {
  vec4 z = min(abs(x) * .70710678, 9.); vec4 t = 1. / (1. + .3275911 * z);
  vec4 tail = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - .284496736) * t + .254829592) * t * exp(-z * z);
  return x * .5 * (1. + sign(x) * (1. - tail));
}`,
};

/** `weights`: a column for each input, a row for each four outputs. `lift`: the outputs' scales, then their biases. */
const LAYER = `
uniform isampler2D weights; uniform sampler2D lift;
vec4 weighted(vec4 numbers, int column, int layer) {
  return vec4(texelFetch(weights, ivec2(column, layer), 0)) * numbers.x + vec4(texelFetch(weights, ivec2(column + 1, layer), 0)) * numbers.y
    + vec4(texelFetch(weights, ivec2(column + 2, layer), 0)) * numbers.z + vec4(texelFetch(weights, ivec2(column + 3, layer), 0)) * numbers.w;
}
vec4 lifted(vec4 sum, int layer) { return bend(sum * texelFetch(lift, ivec2(layer, 0), 0) + texelFetch(lift, ivec2(layer, 1), 0)); }`;

const PROJECT = `
uniform sampler2D x; uniform ivec3 xSize; uniform int layers;
void main() {
  ivec2 pixel; int layer; place(pixel, layer);
  vec4 sum = vec4(0.); ivec2 at = pixel; int row = xSize.x * xSize.z;
  for (int i = 0; i < layers; i++) {
    sum += weighted(texelFetch(x, at, 0), i * 4, layer);
    at.x += xSize.x; if (at.x >= row) at = ivec2(pixel.x, at.y + xSize.y);
  }
  result = lifted(sum, layer);
}`;

const CONVOLVE = `
uniform sampler2D x; uniform ivec3 xSize; uniform int layers; uniform int stride;
void main() {
  ivec2 pixel; int layer; place(pixel, layer);
  vec4 sum = vec4(0.);
  for (int k = 0; k < 9; k++) {
    ivec2 near = pixel * stride + ivec2(k % 3, k / 3) - 1;
    if (any(lessThan(near, ivec2(0))) || any(greaterThanEqual(near, xSize.xy))) continue;
    for (int i = 0; i < layers; i++) sum += weighted(cell(x, xSize, near, i), (k * layers + i) * 4, layer);
  }
  result = lifted(sum, layer);
}`;

const FILTER = `
uniform sampler2D x; uniform ivec3 xSize; uniform int stride;
void main() {
  ivec2 pixel; int layer; place(pixel, layer);
  vec4 sum = vec4(0.);
  for (int k = 0; k < 9; k++) {
    ivec2 near = pixel * stride + ivec2(k % 3, k / 3) - 1;
    if (any(lessThan(near, ivec2(0))) || any(greaterThanEqual(near, xSize.xy))) continue;
    sum += vec4(texelFetch(weights, ivec2(k, layer), 0)) * cell(x, xSize, near, layer);
  }
  result = lifted(sum, layer);
}`;

const NORMALISE = `
uniform sampler2D x; uniform ivec3 xSize; uniform int layers; uniform sampler2D stretch; uniform sampler2D shift;
void main() {
  ivec2 pixel; int layer; place(pixel, layer);
  vec4 base = texelFetch(shift, ivec2(layer, 0), 0);
  if (any(greaterThanEqual(pixel, xSize.xy))) { result = bend(base); return; }
  float mean = 0.; float variance = 0.; float count = float(layers * 4);
  for (int i = 0; i < layers; i++) mean += dot(cell(x, xSize, pixel, i), vec4(1.));
  mean /= count;
  for (int i = 0; i < layers; i++) { vec4 off = cell(x, xSize, pixel, i) - mean; variance += dot(off, off); }
  result = bend((cell(x, xSize, pixel, layer) - mean) * inversesqrt(variance / count + 1e-6) * texelFetch(stretch, ivec2(layer, 0), 0) + base);
}`;

const SUM = `
uniform sampler2D x; uniform sampler2D y;
void main() { ivec2 at = ivec2(gl_FragCoord.xy); result = bend(texelFetch(x, at, 0) + texelFetch(y, at, 0)); }`;

const UNFOLD = `
uniform sampler2D x; uniform ivec3 xSize; uniform int layers;
void main() { ivec2 pixel; int layer; place(pixel, layer); result = bend(cell(x, xSize, pixel / 2, layer + layers / 4 * ((pixel.y & 1) * 2 + (pixel.x & 1)))); }`;

/** What a score is where there is no key: past the smallest a half float holds, exp of it is nothing. */
const UNWANTED = '-60000.';

/** `keyAt` says where the key numbered `j` lies; in windows, in the window of the pixel that asks. */
const KEYS = { windows: 'ivec2 keyAt(int j) { return pixel / window * window + ivec2(j % window, j / window); }', all: 'ivec2 keyAt(int j) { return ivec2(j % keySize.x, j / keySize.x); }' };
const ASKING = `
uniform sampler2D keys; uniform ivec3 keySize; uniform int count; uniform int depth; uniform int window;
ivec2 pixel; int layer;`;

const SCORES = (kind: keyof typeof KEYS): string => `${ASKING}
uniform sampler2D queries; uniform ivec3 querySize; uniform sampler2D raise;
${KEYS[kind]}
void main() {
  place(pixel, layer);
  int groups = (count + 3) / 4; int head = layer / groups; int first = layer % groups * 4;
  vec4 scores = vec4(0.);
  for (int i = 0; i < depth; i++) {
    vec4 query = cell(queries, querySize, pixel, ${kind === 'windows' ? 'head * depth * 3 + i' : 'head * depth + i'});
    for (int lane = 0; lane < 4; lane++) if (first + lane < count) scores[lane] += dot(query, cell(keys, keySize, keyAt(first + lane), ${kind === 'windows' ? '(head * 3 + 1) * depth + i' : 'head * depth + i'}));
  }
  scores *= inversesqrt(float(depth * 4));
  for (int lane = 0; lane < 4; lane++) {
    if (first + lane >= count) scores[lane] = ${UNWANTED};
    ${kind === 'windows' ? 'else { ivec2 apart = abs(keyAt(first + lane) - pixel); scores[lane] += texelFetch(raise, ivec2(apart.y * window + apart.x, head), 0).x; }' : ''}
  }
  result = scores;
}`;

const MIX = (kind: keyof typeof KEYS): string => `${ASKING}
uniform sampler2D scores; uniform ivec3 scoreSize;
${KEYS[kind]}
void main() {
  place(pixel, layer);
  int groups = (count + 3) / 4; int head = layer / depth; int from = ${kind === 'windows' ? '(head * 3 + 2) * depth + layer % depth' : 'layer'};
  float top = ${UNWANTED};
  for (int g = 0; g < groups; g++) { vec4 s = cell(scores, scoreSize, pixel, head * groups + g); top = max(top, max(max(s.x, s.y), max(s.z, s.w))); }
  float total = 0.; vec4 sum = vec4(0.);
  for (int g = 0; g < groups; g++) {
    vec4 share = exp(cell(scores, scoreSize, pixel, head * groups + g) - top);
    total += dot(share, vec4(1.));
    for (int lane = 0; lane < 4; lane++) if (g * 4 + lane < count) sum += share[lane] * cell(keys, keySize, keyAt(g * 4 + lane), from);
  }
  result = sum / total;
}`;

/**
 * `MIX` for few queries and many keys: a card is fast at much at once, not at one long sum. Each row of keys is mixed by
 * itself first, `part` 0 its highest score, 1 its shares' total, 2 its mixed values; the pixel's `y` is the row. Shares are
 * relative to the row's highest score, so none is too large for a half float.
 */
const MIX_ROWS = `${ASKING}
uniform sampler2D scores; uniform ivec3 scoreSize; uniform int part;
vec4 scoresAt(int head, int g) { return cell(scores, scoreSize, ivec2(pixel.x, 0), head * (count / 4) + pixel.y * (keySize.x / 4) + g); }
void main() {
  place(pixel, layer);
  int groups = keySize.x / 4; vec4 found = vec4(0.);
  for (int lane = 0; lane < (part == 2 ? 1 : 4); lane++) {
    int head = part == 2 ? layer / depth : layer * 4 + lane;
    float top = ${UNWANTED}; float total = 0.;
    for (int g = 0; g < groups; g++) { vec4 s = scoresAt(head, g); top = max(top, max(max(s.x, s.y), max(s.z, s.w))); }
    if (part == 0) { found[lane] = top; continue; }
    for (int g = 0; g < groups; g++) {
      vec4 share = exp(scoresAt(head, g) - top);
      total += dot(share, vec4(1.));
      if (part == 2) for (int i = 0; i < 4; i++) found += share[i] * cell(keys, keySize, ivec2(g * 4 + i, pixel.y), layer);
    }
    if (part == 1) found[lane] = total;
  }
  result = found;
}`;

const GATHER = `
uniform sampler2D tops; uniform sampler2D totals; uniform ivec3 headSize; uniform sampler2D x; uniform ivec3 xSize; uniform int depth;
void main() {
  ivec2 pixel; int layer; place(pixel, layer);
  int head = layer / depth; float top = ${UNWANTED}; float total = 0.; result = vec4(0.);
  for (int y = 0; y < xSize.y; y++) top = max(top, cell(tops, headSize, ivec2(pixel.x, y), head / 4)[head % 4]);
  for (int y = 0; y < xSize.y; y++) {
    float share = exp(cell(tops, headSize, ivec2(pixel.x, y), head / 4)[head % 4] - top);
    total += share * cell(totals, headSize, ivec2(pixel.x, y), head / 4)[head % 4];
    result += share * cell(x, xSize, ivec2(pixel.x, y), layer);
  }
  result /= total;
}`;

const MATCH = `
uniform sampler2D x; uniform ivec3 xSize; uniform int layers; uniform ivec4 rows; uniform ivec3 lookSize;
uniform sampler2D look0; uniform sampler2D look1; uniform sampler2D look2; uniform sampler2D look3;
float matched(sampler2D look, int row, vec4 numbers, int i) { return row < 0 ? 0. : dot(numbers, cell(look, lookSize, ivec2(row, 0), i)); }
void main() {
  ivec2 pixel; int layer; place(pixel, layer);
  result = vec4(0.);
  for (int i = 0; i < layers; i++) {
    vec4 numbers = cell(x, xSize, pixel, i);
    result += vec4(matched(look0, rows.x, numbers, i), matched(look1, rows.y, numbers, i), matched(look2, rows.z, numbers, i), matched(look3, rows.w, numbers, i));
  }
}`;

const BODIES = {
  project: LAYER + PROJECT,
  convolve: LAYER + CONVOLVE,
  filter: LAYER + FILTER,
  normalise: NORMALISE,
  sum: SUM,
  unfold: UNFOLD,
  windowScores: SCORES('windows'),
  windowMix: MIX('windows'),
  scores: SCORES('all'),
  mix: MIX('all'),
  mixRows: MIX_ROWS,
  gather: GATHER,
  match: MATCH,
} as const;

export type ShaderName = keyof typeof BODIES;

export const fragmentShader = (name: ShaderName, bend: Bend): string => `${HEAD}\n${BENDS[bend]}\n${BODIES[name]}`;
