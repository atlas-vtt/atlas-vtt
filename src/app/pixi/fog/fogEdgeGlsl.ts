import { GLSL_VERSION } from '../lighting/engine/glsl';

/** How far the noise pushes the edge in or out, at most, in alpha. */
const CRACKLE_AMOUNT = 0.9;
/**
 * Within this much alpha of solid fog or open ground the noise's push fades to none, so the cut
 * meets both without a seam: stopped where the blur's 8 bits end, it cut holes right beside solid
 * fog, along a contour that moved with every pan on the screen.
 */
const CRACKLE_TAPER = 0.1;
/** The weights of the noise's three octaves: broad cracks, then grit. */
const CRACKLE_WEIGHTS = [0.5, 0.3, 0.2] as const;

/**
 * How far past open ground and solid fog (0.5 either side of the edge) the cut's antialiasing reads
 * the edge. The noise pushes a pixel further past them, no nearer an edge; read as far as it lies, it
 * widened the cut of a neighbour until solid fog beside it was softened and open ground fogged, which
 * let a fog holding more cover show more of the map. Read at most a quarter past them, two neighbours
 * widen the cut over 0.75 of the way from open ground to solid fog at most, which leaves both as they are.
 */
const CUT_READS = 0.75;

/** The cut at `side`, antialiased over a pixel and a half of the screen at any zoom (`CUT_READS`). */
const cutOf = (side: string): string => `clamp(0.5 + ${side} / max(1.5 * fwidth(clamp(${side}, -${CUT_READS.toFixed(2)}, ${CUT_READS.toFixed(2)})), 1e-5), 0.0, 1.0)`;

/**
 * Every fog edge, soft or crackled, is this one shader over the fog canvas, which holds the fog
 * blurred at a part of the map's resolution, which a blur loses nothing to. A soft edge is that blur
 * as it is. A crackled one (`uCrackle`) is the blur cut against fractal noise for every pixel it is
 * drawn at, so the cracks stay sharp however far the map is zoomed in, and the noise lies on the map
 * (world pixels), the same in every picture of it.
 *
 * It reads the fog canvas itself (`uFog`) and applies the sprite's opacity (the GM's see-through fog)
 * after the cut: fog already made translucent in 8 bits moved the cut by pixels at half opacity.
 *
 * The fog's colour is the canvas's, or with `uArtOn` the picture `uArt`, laid on the map in world
 * pixels (`uArtRect`: where one picture begins and how large it is), so it moves with the map at any
 * pan and zoom. The picture is premultiplied and drawn over the canvas's colour, so where it is
 * transparent the fog is as dark as without it. Only the colour changes: how much the fog covers, and
 * so how much of the map shows through it, is the same with and without a picture.
 */
const FRAGMENT_HEAD = `${GLSL_VERSION}
precision highp float;
in vec2 vUv;
out vec4 finalColor;
uniform sampler2D uFog;
uniform sampler2D uArt;
uniform vec4 uSpriteRect;
uniform vec4 uArtRect;
uniform vec3 uCells;
uniform float uOpacity;
uniform float uCrackle;
uniform float uArtOn;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

/** The fog's colour at a place of the map: the canvas's own, or the picture over it. */
vec3 inkAt(vec4 fog, vec4 art) {
  vec3 own = fog.rgb / max(fog.a, 1e-4);
  return uArtOn > 0.5 ? art.rgb + own * (1.0 - art.a) : own;
}
`;

/**
 * The pixel's place on the map, and the picture there. Read outside any branch: the picture's
 * level of detail comes from its derivatives, which a branch leaves undefined.
 */
const PLACE = `
  vec2 world = uSpriteRect.xy + uv * uSpriteRect.zw;
  vec4 art = texture(uArt, (world - uArtRect.xy) / uArtRect.zw);`;

/** The noise at the pixel's place on the map, into `grain`. */
const GRAIN = `
    grain = (noise(world / uCells.x) - 0.5) * ${CRACKLE_WEIGHTS[0].toFixed(3)}
      + (noise(world / uCells.y + 17.0) - 0.5) * ${CRACKLE_WEIGHTS[1].toFixed(3)}
      + (noise(world / uCells.z + 41.0) - 0.5) * ${CRACKLE_WEIGHTS[2].toFixed(3)};`;
const TAPER = CRACKLE_TAPER.toFixed(3);
const PUSH = (CRACKLE_AMOUNT * 2).toFixed(3);

export const CRACKLE_FRAGMENT = `${FRAGMENT_HEAD}
void main() {
  vec2 uv = vUv;${PLACE}
  vec4 fog = textureLod(uFog, clamp(uv, 0.0, 1.0), 0.0);
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float alpha = fog.a * inside;
  // The noise moves the edge less towards solid fog and open ground and not at all on them
  // (CRACKLE_TAPER), so the cut meets both without a seam, and is worked out only where it can
  float reach = smoothstep(0.0, ${TAPER}, min(alpha, 1.0 - alpha));
  float grain = 0.0;
  if (reach > 0.0 && uCrackle > 0.5) {${GRAIN}
  }
  // Where the edge lies: past it on the fog's side, the fog stays, antialiased as cutOf says. Its
  // derivative is taken outside any branch: within one, a neighbour that left it gives it garbage
  float side = alpha + grain * reach * ${PUSH} - 0.5;
  float cut = ${cutOf('side')};
  finalColor = vec4(inkAt(fog, art), 1.0) * mix(alpha, cut, uCrackle) * uOpacity;
}`;

/**
 * The same over two pictures of the fog while one fades into the other: the fog as it was
 * (`uBefore`) and as it is (`uFog`), each with its edge, and `uMix` of the way from the one to the
 * other. Only their difference moves: where both hold the same, it is exactly nothing, so fog
 * neither picture changed is drawn as it is without the fade, at any opacity. The picture before
 * is kept only where the fog changed (`uBeforeRect`, in the sprite's own coordinates): around it,
 * and in its outermost ring of pixels, which the pixels beyond would have a share in, the fog was
 * what it is. It may itself be a mix of two pictures (a change during a fade), whose edge cannot
 * be cut again (`uBeforeCrackle` 0): half-faded fog would break into cracks all over.
 */
export const FADE_FRAGMENT = `${FRAGMENT_HEAD}
uniform sampler2D uBefore;
uniform vec4 uBeforeRect;
uniform float uMix;
uniform float uBeforeCrackle;

void main() {
  vec2 uv = vUv;${PLACE}
  vec2 at = clamp(uv, 0.0, 1.0);
  vec4 fog = textureLod(uFog, at, 0.0);
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float alpha = fog.a * inside;
  vec2 size = vec2(textureSize(uBefore, 0));
  vec2 place = (at - uBeforeRect.xy) / uBeforeRect.zw;
  vec2 pixel = place * size;
  float kept = step(1.0, pixel.x) * step(pixel.x, size.x - 1.0) * step(1.0, pixel.y) * step(pixel.y, size.y - 1.0);
  vec4 was = textureLod(uBefore, clamp(place, 0.0, 1.0), 0.0) * kept;
  float before = mix(alpha, was.a * inside, kept);
  float reach = smoothstep(0.0, ${TAPER}, min(alpha, 1.0 - alpha));
  float reachBefore = smoothstep(0.0, ${TAPER}, min(before, 1.0 - before));
  float grain = 0.0;
  if (max(reach, reachBefore) > 0.0 && uCrackle > 0.5) {${GRAIN}
  }
  float side = alpha + grain * reach * ${PUSH} - 0.5;
  float sideBefore = before + grain * reachBefore * ${PUSH} - 0.5;
  float cut = ${cutOf('side')};
  float cutBefore = ${cutOf('sideBefore')};
  float now = mix(alpha, cut, uCrackle);
  float then = mix(before, cutBefore, uBeforeCrackle);
  float shown = then + (now - then) * uMix;
  // Both pictures are the fog's one colour, premultiplied: whichever holds any gives it
  vec4 own = vec4(fog.rgb + was.rgb, fog.a + was.a);
  finalColor = vec4(inkAt(own, art), 1.0) * shown * uOpacity;
}`;

export const CRACKLE_VERTEX = `${GLSL_VERSION}
in vec2 aPosition;
out vec2 vUv;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uSpriteRect;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(uSpriteRect.xy + aPosition * uSpriteRect.zw, 1.0)).xy, 0.0, 1.0);
  vUv = aPosition;
}`;
