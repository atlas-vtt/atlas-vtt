import { MAX_LAMPS } from './lamps';

/**
 * How light shapes what a token is made of: its art by the bend of its body and by its own light and dark, the edges and
 * walls of its ring by the way they face. Uses the uniforms and the helpers of `depthShader.ts`.
 */
export const SHAPE_GLSL = `
/** How much stronger than daylight a lamp shapes what it falls on. */
const float LAMP = 2.0;

/** The light and dark of the art, blurred by \`soft\` steps of its smaller copies, and never finer than the screen shows it. */
float toneAt(vec2 uv, float soft) { return dot(textureLod(uArt, uv, uLod.x + max(soft, log2(pixel * 128.0))), vec4(0.24, 0.40, 0.11, 0.25)); }

/** A picture's alpha blurred about \`wide\` radii, by four reads of a smaller copy, whose texels then never show. */
float blurAlpha(sampler2D picture, vec4 box, vec2 p, float lod, float wide) {
  float level = lod + log2(max(wide * 128.0, 1.0));
  vec2 e = vec2(wide * 0.7, -wide * 0.7);
  return 0.25 * (softAlpha(picture, box, p + e.xx, level) + softAlpha(picture, box, p + e.xy, level) + softAlpha(picture, box, p + e.yx, level) + softAlpha(picture, box, p + e.yy, level));
}

/** The light and dark of the art about FORMS radii wide, as smooth. */
const float FORMS = 0.07;
float formAt(vec2 uv) {
  float level = uLod.x + log2(FORMS * 128.0);
  vec2 e = vec2(0.7, -0.7) * FORMS;
  vec4 sum = textureLod(uArt, uv + e.xx / uArtBox.zw, level) + textureLod(uArt, uv + e.xy / uArtBox.zw, level) + textureLod(uArt, uv + e.yx / uArtBox.zw, level) + textureLod(uArt, uv + e.yy / uArtBox.zw, level);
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
 * lamp glows, ink and all. Its light has its hue, its shade none.
 */
vec3 inLamp(vec4 art, vec2 p, vec2 uv, vec3 lamp, vec3 hue) {
  vec2 fall = fallOf(lamp, p);
  vec2 lit = fall * 0.045 / uArtBox.zw;
  float forms = clamp((formAt(uv + lit) - formAt(uv - lit)) * 0.95, -0.22, 0.26);
  float shape = shapeAt(p, uv, fall, LAMP) + forms - 0.34 * dot(fall, p);
  vec3 gain = shape > 0.0 ? shape * mix(vec3(1.0), hue * 1.5, 0.6) : vec3(max(shape, -0.6));
  float edge = 1.0 - blurAlpha(uArt, uArtBox, p - fall * 0.04, uLod.x, 0.03);
  return art.rgb * gain + art.a * hue * 0.26 * smoothstep(0.12, 0.8, edge * length(fall));
}

/** What a lamp adds to a ring's edge or wall that faces \`facing\`, a unit vector. */
vec3 catches(vec2 facing, vec2 p, vec3 lamp, vec3 hue) { return max(0.0, -dot(facing, fallOf(lamp, p))) * mix(vec3(1.0), hue * 1.5, 0.75); }
vec3 lampsOn(vec2 facing, vec2 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) if (vLamps[i].w > 0.0) sum += catches(facing, p, vLamps[i].xyz, uHues[i].rgb) * vLamps[i].w;
  return sum;
}
`;
