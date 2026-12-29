import { MAX_LAMPS } from './lamps';
import { SHADE_PAD, SHADE_WIDTHS } from './shadeMaps';

/**
 * How light shapes what a token is made of: its art by the bend of its body and by its own light and dark, the edges and
 * walls of its ring by the way they face. Uses the uniforms and the helpers of `depthShader.ts`.
 */
export const SHAPE_GLSL = `
/** How much stronger than daylight a lamp shapes what it falls on. */
const float LAMP = 2.0;

/** The light and dark of the art, blurred by \`soft\` steps of its smaller copies, and never finer than the screen shows it. */
float toneAt(vec2 uv, float soft) { return dot(textureLod(uArt, uv, uLod.x + max(soft, log2(pixel * 128.0))), vec4(0.24, 0.40, 0.11, 0.25)); }

/** A picture's coverage blurred by a Gaussian \`wide\` radii wide, from its shade maps (\`shadeMaps.ts\`): as smooth however wide. */
float mapped(sampler2D maps, vec4 box, vec2 p, float wide) {
  float side = max(box.z, box.w);
  vec2 uv = (p - box.xy - 0.5 * box.zw) / (side * ${(1 + 2 * SHADE_PAD).toFixed(4)}) + 0.5;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return 0.0;
  vec2 e = smoothstep(0.0, 0.04, uv) * smoothstep(0.0, 0.04, 1.0 - uv);
  vec4 blurs = textureLod(maps, uv, 0.0);
  float level = clamp(log(wide / side * ${(1 / SHADE_WIDTHS.least).toFixed(4)}) * ${(1 / Math.log(SHADE_WIDTHS.step)).toFixed(4)}, 0.0, 3.0);
  return e.x * e.y * (level < 1.0 ? mix(blurs.r, blurs.g, level) : level < 2.0 ? mix(blurs.g, blurs.b, level - 1.0) : mix(blurs.b, blurs.a, level - 2.0));
}
/** The same of a picture without maps, one that moves: a few reads of itself. */
float sampled(sampler2D picture, vec4 box, vec2 p, float lod, float wide) {
  float level = lod + log2(max(wide * 128.0, 1.0));
  float sum = 1.4 * softAlpha(picture, box, p, level);
  for (int i = 0; i < 4; i++) sum += softAlpha(picture, box, p + AROUND[i] * 1.6 * wide, level);
  return sum / 5.4;
}
/** Wide reads of art that moves would show as four figures. */
float artAlpha(vec2 p, float wide) { return uMapped.x > 0.5 ? mapped(uArtShade, uArtBox, p, wide) : sampled(uArt, uArtBox, p, uLod.x, min(wide, 0.02)); }
float ringAlpha(vec2 p, float wide) { return uMapped.y > 0.5 ? mapped(uRingShade, uRingBox, p, wide) : sampled(uRing, uRingBox, p, uLod.y, wide); }

/** The light and dark of the art about FORMS radii wide, as smooth. */
const float FORMS = 0.05;
float formAt(vec2 uv) {
  float wide = min(FORMS, uLod.z);
  float level = uLod.x + log2(max(wide * 128.0, 1.0));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) sum += textureLod(uArt, uv + AROUND[i] * wide / uArtBox.zw, level);
  return 0.25 * dot(sum, vec4(0.24, 0.40, 0.11, 0.25));
}

/** The way a lamp's light falls on p along the token, the shorter the more it falls from above. */
vec2 fallOf(vec3 lamp, vec2 p) { vec2 away = p - lamp.xy; return away / length(vec3(away, lamp.z)); }

/**
 * How much lighter or darker light falling along \`fall\` makes the art at p: by the bend of its body, read over more than
 * a cell of its heights or their grid would show, and finely by its own light and dark, as ink and paint catch it.
 */
float shapeAt(vec2 p, vec2 uv, vec2 fall, float strength) {
  float reach = 0.03 * max(uArtBox.z, uArtBox.w);
  float bend = (bodyAt(p + fall * reach) - bodyAt(p - fall * reach)) * BODY * (HIGH - LOW) / (2.0 * reach);
  vec2 lit = fall * 0.012 / uArtBox.zw;
  float grain = toneAt(uv + lit, 1.0) - toneAt(uv - lit, 1.0);
  return clamp(bend * 0.45 * strength, -0.12 * strength, 0.14 * strength) + clamp(grain * 0.55 * strength, -0.10 * strength, 0.16 * strength);
}

/**
 * The art's colour at p in the light of a lamp: shaped as by daylight and stronger, and by what daylight leaves out, the
 * forms painted between outline and ink and the side of the whole figure that is nearer to it. The outline toward the
 * lamp glows in the art's own colour and the light's, ink least. The scene's light colours the token as a whole already.
 */
vec3 inLamp(vec4 art, vec2 p, vec2 uv, vec3 lamp, vec3 hue) {
  vec2 fall = fallOf(lamp, p);
  vec2 lit = fall * 0.04 / uArtBox.zw;
  float forms = clamp((formAt(uv + lit) - formAt(uv - lit)) * 0.6, -0.13, 0.17);
  // From right above it lights the figure evenly.
  float side = -0.34 * dot(fall, p) * smoothstep(0.1, 0.9, length(lamp.xy));
  float shape = shapeAt(p, uv, fall, LAMP) + forms + side;
  // Bright places near white rather than clip.
  vec3 gain = shape > 0.0 ? shape / (1.0 + 0.6 * shape) * mix(vec3(1.0), hue, 0.35) : vec3(max(shape, -0.6));
  vec3 own = art.rgb / max(art.a, 1e-3);
  float ink = smoothstep(0.03, 0.25, dot(own, vec3(0.2126, 0.7152, 0.0722)));
  float edge = (1.0 - artAlpha(p - fall * 0.03, 0.014)) * length(fall);
  return art.rgb * gain + art.a * mix(own, hue, 0.5) * (0.07 + 0.17 * ink) * smoothstep(0.15, 0.85, edge);
}

/** What a lamp adds to a ring's edge or wall that faces \`facing\`, a unit vector. */
vec3 catches(vec2 facing, vec2 p, vec3 lamp, vec3 hue) { return max(0.0, -dot(facing, fallOf(lamp, p))) * mix(vec3(1.0), hue * 1.5, 0.75); }
vec3 lampsOn(vec2 facing, vec2 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) if (vLamps[i].w > 0.0) sum += catches(facing, p, vLamps[i].xyz, uHues[i].rgb) * vLamps[i].w;
  return sum;
}
`;
