import type { Bend } from '../network/kernels';
import { gatherShader, mixRowsShader, mixShader, scoresShader, windowAttendShader } from './attentionShaders';

/**
 * The network's operations as WebGL2 fragment shaders over `TEXTURE_2D_ARRAY` sheets: `depth` slices (1 or 4) hold
 * interleaved 4-channel layers, each slice tiling `groups = layers / depth` 2D tiles. Outputting 4 slices via MRT
 * amortizes input fetches 4x; packing 4x4 int8 weight blocks into single `RGBA32I` texels cuts weight fetches 4x;
 * `normStats`+`normalise` is O(L); `windowAttend` uses single-pass online softmax.
 */

export const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

const outputs = (depth: number): string => Array.from({ length: depth }, (_, i) => `layout(location = ${i}) out vec4 r${i};`).join(' ');

const head = (depth: number): string => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp isampler2D; precision highp sampler2DArray;
uniform ivec4 size; uniform int outGroups; ${outputs(depth)}
vec4 cell(sampler2DArray x, ivec4 at, ivec2 pixel, int layer) {
  int g = layer / at.w; int s = layer - g * at.w;
  return texelFetch(x, ivec3(ivec2(g % at.z, g / at.z) * at.xy + pixel, s), 0);
}
void place(out ivec2 pixel, out int group) {
  ivec2 texel = ivec2(gl_FragCoord.xy); ivec2 tile = texel / size.xy;
  pixel = texel - tile * size.xy; group = tile.y * size.z + tile.x;
}`;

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

/** `weights`: `RGBA32I` holding 4x4 signed int8 steps per texel; `lift` holds `scale` and `bias`. */
const PACKED_LAYER = `
uniform isampler2D weights; uniform sampler2D lift;
vec4 u8x4(int p) { return vec4(ivec4(p << 24, p << 16, p << 8, p) >> 24); }
vec4 packedWeighted(vec4 v, int inLayer, int outLayer) {
  ivec4 w = texelFetch(weights, ivec2(inLayer, outLayer), 0);
  return u8x4(w.x) * v.x + u8x4(w.y) * v.y + u8x4(w.z) * v.z + u8x4(w.w) * v.w;
}
vec4 lifted(vec4 sum, int layer) { return bend(sum * texelFetch(lift, ivec2(layer, 0), 0) + texelFetch(lift, ivec2(layer, 1), 0)); }`;

/** Unpacked `RGBA8I` weights for 3x3 depthwise filters (9 columns, not a multiple of 4). */
const FILTER_LAYER = `
uniform isampler2D weights; uniform sampler2D lift;
vec4 lifted(vec4 sum, int layer) { return bend(sum * texelFetch(lift, ivec2(layer, 0), 0) + texelFetch(lift, ivec2(layer, 1), 0)); }`;

const unroll = (depth: number, line: (i: number) => string): string => Array.from({ length: depth }, (_, i) => line(i)).join('\n');

const project = (depth: number): string => `${PACKED_LAYER}
uniform sampler2DArray x; uniform ivec4 xSize; uniform int inGroups;
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth};
  ${unroll(depth, (i) => `vec4 s${i} = vec4(0.);`)}
  ivec2 at = pixel; int row = xSize.x * xSize.z; int xd = xSize.w;
  if (xd == 4) {
    for (int g = 0; g < inGroups; g++) {
      int l = g * 4;
      vec4 v0 = texelFetch(x, ivec3(at, 0), 0); vec4 v1 = texelFetch(x, ivec3(at, 1), 0);
      vec4 v2 = texelFetch(x, ivec3(at, 2), 0); vec4 v3 = texelFetch(x, ivec3(at, 3), 0);
      ${unroll(depth, (i) => `s${i} += packedWeighted(v0, l, base + ${i}) + packedWeighted(v1, l + 1, base + ${i}) + packedWeighted(v2, l + 2, base + ${i}) + packedWeighted(v3, l + 3, base + ${i});`)}
      at.x += xSize.x; if (at.x >= row) at = ivec2(pixel.x, at.y + xSize.y);
    }
  } else {
    for (int g = 0; g < inGroups; g++) {
      vec4 v = texelFetch(x, ivec3(at, 0), 0);
      ${unroll(depth, (i) => `s${i} += packedWeighted(v, g, base + ${i});`)}
      at.x += xSize.x; if (at.x >= row) at = ivec2(pixel.x, at.y + xSize.y);
    }
  }
  ${unroll(depth, (i) => `r${i} = lifted(s${i}, base + ${i});`)}
}`;

const convolve = (depth: number): string => `${PACKED_LAYER}
uniform sampler2DArray x; uniform ivec4 xSize; uniform int inGroups; uniform int stride;
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth};
  ${unroll(depth, (i) => `vec4 s${i} = vec4(0.);`)}
  int xd = xSize.w; int inLayers = inGroups * xd; int row = xSize.x * xSize.z;
  for (int k = 0; k < 9; k++) {
    ivec2 near = pixel * stride + ivec2(k % 3, k / 3) - 1;
    if (any(lessThan(near, ivec2(0))) || any(greaterThanEqual(near, xSize.xy))) continue;
    ivec2 at = near; int kBase = k * inLayers;
    if (xd == 4) {
      for (int g = 0; g < inGroups; g++) {
        int l = kBase + g * 4;
        vec4 v0 = texelFetch(x, ivec3(at, 0), 0); vec4 v1 = texelFetch(x, ivec3(at, 1), 0);
        vec4 v2 = texelFetch(x, ivec3(at, 2), 0); vec4 v3 = texelFetch(x, ivec3(at, 3), 0);
        ${unroll(depth, (i) => `s${i} += packedWeighted(v0, l, base + ${i}) + packedWeighted(v1, l + 1, base + ${i}) + packedWeighted(v2, l + 2, base + ${i}) + packedWeighted(v3, l + 3, base + ${i});`)}
        at.x += xSize.x; if (at.x >= row) at = ivec2(near.x, at.y + xSize.y);
      }
    } else {
      for (int g = 0; g < inGroups; g++) {
        vec4 v = texelFetch(x, ivec3(at, 0), 0);
        ${unroll(depth, (i) => `s${i} += packedWeighted(v, kBase + g, base + ${i});`)}
        at.x += xSize.x; if (at.x >= row) at = ivec2(near.x, at.y + xSize.y);
      }
    }
  }
  ${unroll(depth, (i) => `r${i} = lifted(s${i}, base + ${i});`)}
}`;

const filter = (depth: number): string => `${FILTER_LAYER}
uniform sampler2DArray x; uniform ivec4 xSize; uniform int stride;
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth};
  ivec2 tile = ivec2(group % xSize.z, group / xSize.z) * xSize.xy;
  ${unroll(depth, (i) => `vec4 s${i} = vec4(0.);`)}
  for (int k = 0; k < 9; k++) {
    ivec2 near = pixel * stride + ivec2(k % 3, k / 3) - 1;
    if (any(lessThan(near, ivec2(0))) || any(greaterThanEqual(near, xSize.xy))) continue;
    ivec2 at = tile + near;
    ${unroll(depth, (i) => `s${i} += vec4(texelFetch(weights, ivec2(k, base + ${i}), 0)) * texelFetch(x, ivec3(at, ${i}), 0);`)}
  }
  ${unroll(depth, (i) => `r${i} = lifted(s${i}, base + ${i});`)}
}`;

const NORM_STATS = `
uniform sampler2DArray x; uniform ivec4 xSize; uniform int inGroups;
void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  int xd = xSize.w; float count = float(inGroups * xd * 4); int row = xSize.x * xSize.z;
  float mean = 0.; ivec2 at = pixel;
  for (int g = 0; g < inGroups; g++) {
    for (int s = 0; s < xd; s++) mean += dot(texelFetch(x, ivec3(at, s), 0), vec4(1.));
    at.x += xSize.x; if (at.x >= row) at = ivec2(pixel.x, at.y + xSize.y);
  }
  mean /= count;
  float variance = 0.; at = pixel;
  for (int g = 0; g < inGroups; g++) {
    for (int s = 0; s < xd; s++) { vec4 off = texelFetch(x, ivec3(at, s), 0) - mean; variance += dot(off, off); }
    at.x += xSize.x; if (at.x >= row) at = ivec2(pixel.x, at.y + xSize.y);
  }
  r0 = vec4(mean, inversesqrt(variance / count + 1e-6), 0., 0.);
}`;

const normalise = (depth: number): string => `
uniform sampler2DArray x; uniform ivec4 xSize; uniform sampler2DArray stats; uniform sampler2D stretch; uniform sampler2D shift;
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth};
  if (any(greaterThanEqual(pixel, xSize.xy))) {
    ${unroll(depth, (i) => `r${i} = bend(texelFetch(shift, ivec2(base + ${i}, 0), 0));`)}
    return;
  }
  vec2 st = texelFetch(stats, ivec3(pixel, 0), 0).xy;
  ivec2 at = ivec2(group % xSize.z, group / xSize.z) * xSize.xy + pixel;
  ${unroll(depth, (i) => `r${i} = bend((texelFetch(x, ivec3(at, ${i}), 0) - st.x) * st.y * texelFetch(stretch, ivec2(base + ${i}, 0), 0) + texelFetch(shift, ivec2(base + ${i}, 0), 0));`)}
}`;

const sum = (depth: number): string => `
uniform sampler2DArray x; uniform sampler2DArray y;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ${unroll(depth, (i) => `r${i} = bend(texelFetch(x, ivec3(at, ${i}), 0) + texelFetch(y, ivec3(at, ${i}), 0));`)}
}`;

const unfold = (depth: number): string => `
uniform sampler2DArray x; uniform ivec4 xSize; uniform int layers;
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth}; int quarter = layers / 4 * ((pixel.y & 1) * 2 + (pixel.x & 1)); ivec2 src = pixel / 2;
  ${unroll(depth, (i) => `r${i} = bend(cell(x, xSize, src, base + ${i} + quarter));`)}
}`;

const MATCH = `
uniform sampler2DArray x; uniform ivec4 xSize; uniform int layers; uniform ivec4 rows; uniform ivec4 lookSize;
uniform sampler2DArray look0; uniform sampler2DArray look1; uniform sampler2DArray look2; uniform sampler2DArray look3;
float matched(sampler2DArray look, int row, vec4 numbers, int i) { return row < 0 ? 0. : dot(numbers, cell(look, lookSize, ivec2(row, 0), i)); }
void main() {
  ivec2 pixel; int group; place(pixel, group);
  vec4 acc = vec4(0.);
  for (int i = 0; i < layers; i++) {
    vec4 numbers = cell(x, xSize, pixel, i);
    acc += vec4(matched(look0, rows.x, numbers, i), matched(look1, rows.y, numbers, i), matched(look2, rows.z, numbers, i), matched(look3, rows.w, numbers, i));
  }
  r0 = acc;
}`;

export type ShaderName =
  | 'project' | 'convolve' | 'filter' | 'normStats' | 'normalise' | 'sum' | 'unfold'
  | 'windowAttend' | 'scores' | 'mix' | 'mixRows' | 'gather' | 'match';

const BUILDERS: Record<ShaderName, (depth: number) => string> = {
  project, convolve, filter, normStats: () => NORM_STATS, normalise, sum, unfold,
  windowAttend: windowAttendShader, scores: scoresShader, mix: mixShader, mixRows: mixRowsShader, gather: gatherShader, match: () => MATCH,
};

export const fragmentShader = (name: ShaderName, bend: Bend, depth: number): string => `${head(depth)}\n${BENDS[bend]}\n${BUILDERS[name](depth)}`;
