import { TILE_SMOOTH } from '../../../lighting/lightingConstants';
import { GLSL_VERSION } from './glsl';
import { TILE_CLEARANCE_GLSL } from './tileShader';

/** Texel offsets within `TILE_SMOOTH` of a texel (without itself), with their Gaussian weights (sigma = half the radius). */
function smoothTaps(): string {
  const sigma = TILE_SMOOTH / 2;
  const taps: string[] = [];
  for (let j = -TILE_SMOOTH; j <= TILE_SMOOTH; j++) {
    for (let i = -TILE_SMOOTH; i <= TILE_SMOOTH; i++) {
      const q = i * i + j * j;
      if (q === 0 || q >= TILE_SMOOTH * TILE_SMOOTH) continue;
      taps.push(`  tap(ivec2(${i}, ${j}), ${q.toFixed(1)}, ${Math.exp(-q / (2 * sigma * sigma)).toFixed(6)});`);
    }
  }
  return taps.join('\n');
}

/**
 * `smoothedAt(texel)`: the raw tile (`uRaw`, same texel grid, the tile's `uTexels` in its corner)
 * as a Gaussian-weighted average of the texels closer than the texel's clearance (and than
 * `TILE_SMOOTH` texels): that disc holds no wall, so every texel read lies in the same free
 * region as this one and light spreads within free space, never across a wall. Near walls the
 * disc shrinks, keeping contact shadows crisp; texels without clearance read no neighbours and
 * stay exactly 0, as the trace left them. The composite lights the capsule's edge (`wallPushGlsl`).
 */
export const TILE_SMOOTH_GLSL = `
uniform vec4 uTileRect;
uniform float uTexel;
uniform vec2 uTexels;
uniform sampler2D uRaw;
${TILE_CLEARANCE_GLSL}

ivec2 here;
ivec2 last;
float reach2;
float sum;
float weights;

void tap(ivec2 offset, float q, float weight) {
  if (q >= reach2) return;
  sum += weight * texelFetch(uRaw, clamp(here + offset, ivec2(0), last), 0).r;
  weights += weight;
}

float smoothedAt(ivec2 texel) {
  last = ivec2(uTexels) - 1;
  here = clamp(texel, ivec2(0), last);
  float c = clearance(uTileRect.xy + (vec2(here) + 0.5) * uTexel);
  float reach = c / uTexel;
  reach2 = reach * max(reach, 0.0);
  sum = texelFetch(uRaw, here, 0).r;
  if (reach2 <= 1.0) return sum;
  weights = 1.0;
${smoothTaps()}
  return sum / weights;
}`;

/** Smooths a raw tile. */
export const tileSmoothFragment = `${GLSL_VERSION}
in vec2 vUv;
out vec4 finalColor;
${TILE_SMOOTH_GLSL}
void main() {
  finalColor = vec4(smoothedAt(ivec2(gl_FragCoord.xy)), 0.0, 0.0, 1.0);
}`;
