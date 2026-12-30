/**
 * Attention fragment shaders for WebGL2: single-pass online-softmax windowed attention (`windowAttend`) and
 * full cross/self-attention (`scores`, `mix`, `mixRows`, `gather`) over `TEXTURE_2D_ARRAY` sheets.
 */

/** What a score is where there is no key: past the smallest a half float holds, exp of it is nothing. */
const UNWANTED = '-60000.';

const unroll = (depth: number, line: (i: number) => string): string => Array.from({ length: depth }, (_, i) => line(i)).join('\n');

/** Single-pass windowed attention with online softmax over 4-slice Q/K/V groups: zero intermediate scores sheet. */
export const windowAttendShader = (depth: number): string => `
uniform sampler2DArray keys; uniform ivec4 keySize; uniform sampler2D raise; uniform int window;
ivec2 tileOf(int g) { return ivec2(g % keySize.z, g / keySize.z) * keySize.xy; }
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int head = (group * ${depth}) / 8; int sub = (group * ${depth}) - head * 8;
  int qG0 = head * 6; int kG0 = qG0 + 2; int vG = qG0 + 4 + (sub >> 2);
  ivec2 qT0 = tileOf(qG0) + pixel; ivec2 qT1 = tileOf(qG0 + 1) + pixel;
  ivec2 kOff0 = tileOf(kG0); ivec2 kOff1 = tileOf(kG0 + 1); ivec2 vOff = tileOf(vG);
  vec4 q0 = texelFetch(keys, ivec3(qT0, 0), 0); vec4 q1 = texelFetch(keys, ivec3(qT0, 1), 0);
  vec4 q2 = texelFetch(keys, ivec3(qT0, 2), 0); vec4 q3 = texelFetch(keys, ivec3(qT0, 3), 0);
  vec4 q4 = texelFetch(keys, ivec3(qT1, 0), 0); vec4 q5 = texelFetch(keys, ivec3(qT1, 1), 0);
  vec4 q6 = texelFetch(keys, ivec3(qT1, 2), 0); vec4 q7 = texelFetch(keys, ivec3(qT1, 3), 0);
  ivec2 origin = pixel / window * window;
  float top = ${UNWANTED}; float total = 0.;
  ${unroll(depth, (i) => `vec4 o${i} = vec4(0.);`)}
  for (int ky = 0; ky < window; ky++) {
    int py = origin.y + ky; int dy = abs(py - pixel.y) * window;
    for (int kx = 0; kx < window; kx++) {
      ivec2 kp = ivec2(origin.x + kx, py);
      ivec2 k0 = kOff0 + kp; ivec2 k1 = kOff1 + kp; ivec2 vp = vOff + kp;
      float sc = dot(q0, texelFetch(keys, ivec3(k0, 0), 0)) + dot(q1, texelFetch(keys, ivec3(k0, 1), 0))
        + dot(q2, texelFetch(keys, ivec3(k0, 2), 0)) + dot(q3, texelFetch(keys, ivec3(k0, 3), 0))
        + dot(q4, texelFetch(keys, ivec3(k1, 0), 0)) + dot(q5, texelFetch(keys, ivec3(k1, 1), 0))
        + dot(q6, texelFetch(keys, ivec3(k1, 2), 0)) + dot(q7, texelFetch(keys, ivec3(k1, 3), 0));
      sc = sc * 0.1767766953 + texelFetch(raise, ivec2(dy + abs(kp.x - pixel.x), head), 0).x;
      float nextTop = max(top, sc);
      float prev = exp(top - nextTop);
      float w = exp(sc - nextTop);
      total = total * prev + w;
      ${unroll(depth, (i) => `o${i} = o${i} * prev + w * texelFetch(keys, ivec3(vp, ${i}), 0);`)}
      top = nextTop;
    }
  }
  float inv = 1. / total;
  ${unroll(depth, (i) => `r${i} = o${i} * inv;`)}
}`;

const ASKING = `
uniform sampler2DArray keys; uniform ivec4 keySize; uniform int count; uniform int depth;
ivec2 keyAt(int j) { return ivec2(j % keySize.x, j / keySize.x); }`;

export const scoresShader = (depth: number): string => `${ASKING}
uniform sampler2DArray queries; uniform ivec4 querySize;
vec4 scoreLayer(ivec2 pixel, int layer) {
  int groups = (count + 3) / 4; int head = layer / groups; int first = (layer - head * groups) * 4;
  vec4 sc = vec4(0.);
  for (int i = 0; i < depth; i++) {
    vec4 query = cell(queries, querySize, pixel, head * depth + i);
    for (int lane = 0; lane < 4; lane++) if (first + lane < count) sc[lane] += dot(query, cell(keys, keySize, keyAt(first + lane), head * depth + i));
  }
  sc *= inversesqrt(float(depth * 4));
  for (int lane = 0; lane < 4; lane++) if (first + lane >= count) sc[lane] = ${UNWANTED};
  return sc;
}
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth};
  ${unroll(depth, (i) => `r${i} = scoreLayer(pixel, base + ${i});`)}
}`;

export const mixShader = (depth: number): string => `${ASKING}
uniform sampler2DArray scores; uniform ivec4 scoreSize;
vec4 mixLayer(ivec2 pixel, int layer) {
  int groups = (count + 3) / 4; int head = layer / depth;
  float top = ${UNWANTED};
  for (int g = 0; g < groups; g++) { vec4 s = cell(scores, scoreSize, pixel, head * groups + g); top = max(top, max(max(s.x, s.y), max(s.z, s.w))); }
  float total = 0.; vec4 totalV = vec4(0.);
  for (int g = 0; g < groups; g++) {
    vec4 share = exp(cell(scores, scoreSize, pixel, head * groups + g) - top);
    total += dot(share, vec4(1.));
    for (int lane = 0; lane < 4; lane++) if (g * 4 + lane < count) totalV += share[lane] * cell(keys, keySize, keyAt(g * 4 + lane), layer);
  }
  return totalV / total;
}
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth};
  ${unroll(depth, (i) => `r${i} = mixLayer(pixel, base + ${i});`)}
}`;

/** `mix` for few queries and many keys: each row of keys is reduced independently, then gathered. */
export const mixRowsShader = (depth: number): string => `${ASKING}
uniform sampler2DArray scores; uniform ivec4 scoreSize; uniform int part;
vec4 scoresAt(ivec2 pixel, int head, int g) { return cell(scores, scoreSize, ivec2(pixel.x, 0), head * (count / 4) + pixel.y * (keySize.x / 4) + g); }
vec4 rowLayer(ivec2 pixel, int layer) {
  int groups = keySize.x / 4; vec4 found = vec4(0.);
  for (int lane = 0; lane < (part == 2 ? 1 : 4); lane++) {
    int head = part == 2 ? layer / depth : layer * 4 + lane;
    float top = ${UNWANTED}; float total = 0.;
    for (int g = 0; g < groups; g++) { vec4 s = scoresAt(pixel, head, g); top = max(top, max(max(s.x, s.y), max(s.z, s.w))); }
    if (part == 0) { found[lane] = top; continue; }
    for (int g = 0; g < groups; g++) {
      vec4 share = exp(scoresAt(pixel, head, g) - top);
      total += dot(share, vec4(1.));
      if (part == 2) for (int i = 0; i < 4; i++) found += share[i] * cell(keys, keySize, ivec2(g * 4 + i, pixel.y), layer);
    }
    if (part == 1) found[lane] = total;
  }
  return found;
}
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth};
  ${unroll(depth, (i) => `r${i} = rowLayer(pixel, base + ${i});`)}
}`;

export const gatherShader = (depth: number): string => `
uniform sampler2DArray tops; uniform sampler2DArray totals; uniform ivec4 headSize; uniform sampler2DArray x; uniform ivec4 xSize; uniform int depth;
vec4 gatherLayer(ivec2 pixel, int layer) {
  int head = layer / depth; float top = ${UNWANTED}; float total = 0.; vec4 acc = vec4(0.);
  for (int y = 0; y < xSize.y; y++) top = max(top, cell(tops, headSize, ivec2(pixel.x, y), head / 4)[head % 4]);
  for (int y = 0; y < xSize.y; y++) {
    float share = exp(cell(tops, headSize, ivec2(pixel.x, y), head / 4)[head % 4] - top);
    total += share * cell(totals, headSize, ivec2(pixel.x, y), head / 4)[head % 4];
    acc += share * cell(x, xSize, ivec2(pixel.x, y), layer);
  }
  return acc / total;
}
void main() {
  ivec2 pixel; int group; place(pixel, group);
  if (group >= outGroups) return;
  int base = group * ${depth};
  ${unroll(depth, (i) => `r${i} = gatherLayer(pixel, base + ${i});`)}
}`;
