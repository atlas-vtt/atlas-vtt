import { MAX_LAMPS } from './lamps';
import { SHADE_WIDTHS } from './shadeMaps';

const INV_LOG2_STEP = (1 / Math.log2(SHADE_WIDTHS.step)).toFixed(5);

/**
 * How light shapes what a token is made of: its art by the bend of its body and by its own light and dark, the edges and
 * walls of its ring by the way they face. Uses the uniforms and the helpers of `depthShader.ts`.
 */
export const SHAPE_GLSL = `
/** How much stronger than daylight a lamp shapes what it falls on. */
const float LAMP = 2.0;

/** The light and dark of the art at a chosen mip level. */
float toneAtLod(vec2 uv, float lod) { return dot(textureLod(uArt, uv, lod), vec4(0.24, 0.40, 0.11, 0.25)); }

float pickBlur(vec4 blurs, float wide, float logScale) {
  float level = clamp(log2(wide * logScale) * ${INV_LOG2_STEP}, 0.0, 3.0);
  return level < 1.0 ? mix(blurs.r, blurs.g, level) : level < 2.0 ? mix(blurs.g, blurs.b, level - 1.0) : mix(blurs.b, blurs.a, level - 2.0);
}
/** A picture's coverage blurred by a Gaussian \`wide\` radii wide, from its shade maps (\`shadeMaps.ts\`): as smooth however wide. */
float mapped(sampler2D maps, vec4 map, vec2 p, float wide) {
  vec2 uv = p * map.z + map.xy;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return 0.0;
  vec2 e = smoothstep(0.0, 0.04, uv) * smoothstep(0.0, 0.04, 1.0 - uv);
  return e.x * e.y * pickBlur(textureLod(maps, uv, 0.0), wide, map.w);
}
/** The same of a picture without maps, one that moves: a few reads of itself. */
float sampled(sampler2D picture, vec4 box, vec2 p, float lod, float wide) {
  float level = lod + log2(max(wide * 128.0, 1.0));
  float sum = 1.4 * softAlpha(picture, box, p, level);
  for (int i = 0; i < 4; i++) sum += softAlpha(picture, box, p + AROUND[i] * 1.6 * wide, level);
  return sum / 5.4;
}
/** Wide reads of art that moves would show as four figures. */
float artAlpha(vec2 p, float wide) { return uMapped.x > 0.5 ? mapped(uArtShade, uArtMap, p, wide) : sampled(uArt, uArtBox, p, uLod.x, min(wide, 0.02)); }
float ringAlpha(vec2 p, float wide) { return uMapped.y > 0.5 ? mapped(uRingShade, uRingMap, p, wide) : sampled(uRing, uRingBox, p, uLod.y, wide); }
/** Two blur widths of the ring at the same point from one shade-map read. */
vec2 ringAlphaPair(vec2 p, float wideA, float wideB) {
  if (uMapped.y <= 0.5) return vec2(sampled(uRing, uRingBox, p, uLod.y, wideA), sampled(uRing, uRingBox, p, uLod.y, wideB));
  vec2 uv = p * uRingMap.z + uRingMap.xy;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return vec2(0.0);
  vec2 e = smoothstep(0.0, 0.04, uv) * smoothstep(0.0, 0.04, 1.0 - uv);
  vec4 blurs = textureLod(uRingShade, uv, 0.0);
  return (e.x * e.y) * vec2(pickBlur(blurs, wideA, uRingMap.w), pickBlur(blurs, wideB, uRingMap.w));
}

/** The light and dark of the art about FORMS radii wide, approximated by a single trilinear mip read. */
const float FORMS = 0.05;

/** The way a lamp's light falls on p along the token, the shorter the more it falls from above. */
vec2 fallOf(vec3 lamp, vec2 p) { vec2 away = p - lamp.xy; return away / length(vec3(away, lamp.z)); }

/**
 * How much lighter or darker light falling along \`fall\` makes the art at p: by the bend of its body, read over more than
 * a cell of its heights or their grid would show, and finely by its own light and dark, as ink and paint catch it.
 */
float shapeFrom(vec2 gradBody, vec2 gradGrain, vec2 fall, float strength) {
  return clamp(dot(gradBody, fall) * 0.45 * strength, -0.12 * strength, 0.14 * strength) + clamp(dot(gradGrain, fall) * 0.55 * strength, -0.10 * strength, 0.16 * strength);
}

/**
 * Shapes the art at p by daylight and all active lamps. Shares body, grain and form gradients across lights instead of
 * resampling textures per lamp.
 */
vec3 shadeArt(vec4 art, vec2 p, vec2 uv) {
  float toneLod = uLod.x + max(1.0, log2(pixel * 128.0));
  float reach = 0.03 * max(uArtBox.z, uArtBox.w);
  if (vLamps[0].w <= 0.0) {
    if (uSunShare <= 0.0) return art.rgb;
    float bend = (bodyAt(p + vSun * reach) - bodyAt(p - vSun * reach)) * (BODY * (HIGH - LOW) / (2.0 * reach));
    vec2 lit = vSun * 0.012 / uArtBox.zw;
    float grain = toneAtLod(uv + lit, toneLod) - toneAtLod(uv - lit, toneLod);
    float s = clamp(bend * 0.45, -0.12, 0.14) + clamp(grain * 0.55, -0.10, 0.16);
    return clamp(art.rgb + art.rgb * s * uSunShare, vec3(0.0), vec3(art.a));
  }
  vec2 gradBody = vec2(bodyAt(p + vec2(reach, 0.0)) - bodyAt(p - vec2(reach, 0.0)), bodyAt(p + vec2(0.0, reach)) - bodyAt(p - vec2(0.0, reach))) * (BODY * (HIGH - LOW) / (2.0 * reach));
  vec2 stepG = 0.012 / uArtBox.zw;
  vec2 gradGrain = vec2(toneAtLod(uv + vec2(stepG.x, 0.0), toneLod) - toneAtLod(uv - vec2(stepG.x, 0.0), toneLod), toneAtLod(uv + vec2(0.0, stepG.y), toneLod) - toneAtLod(uv - vec2(0.0, stepG.y), toneLod));
  float formLod = uLod.x + log2(max(min(FORMS, uLod.z) * 128.0, 1.0)) + 0.5;
  vec2 stepF = 0.04 / uArtBox.zw;
  bool multi = vLamps[1].w > 0.0;
  vec2 gradForm = multi ? vec2(toneAtLod(uv + vec2(stepF.x, 0.0), formLod) - toneAtLod(uv - vec2(stepF.x, 0.0), formLod), toneAtLod(uv + vec2(0.0, stepF.y), formLod) - toneAtLod(uv - vec2(0.0, stepF.y), formLod)) : vec2(0.0);
  vec3 lit = uSunShare > 0.0 ? art.rgb * shapeFrom(gradBody, gradGrain, vSun, 1.0) * uSunShare : vec3(0.0);
  vec3 own = art.rgb / max(art.a, 1e-3);
  float rimScale = art.a * (0.07 + 0.17 * smoothstep(0.03, 0.25, dot(own, vec3(0.2126, 0.7152, 0.0722))));
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    if (vLamps[i].w <= 0.0) break;
    vec3 lamp = vLamps[i].xyz;
    vec3 hue = uHues[i].rgb;
    vec2 fall = fallOf(lamp, p);
    float forms = clamp((multi ? dot(gradForm, fall) : toneAtLod(uv + fall * stepF, formLod) - toneAtLod(uv - fall * stepF, formLod)) * 0.6, -0.13, 0.17);
    // From right above it lights the figure evenly.
    float side = -0.34 * dot(fall, p) * smoothstep(0.1, 0.9, length(lamp.xy));
    float shape = shapeFrom(gradBody, gradGrain, fall, LAMP) + forms + side;
    // Bright places near white rather than clip.
    vec3 gain = shape > 0.0 ? shape / (1.0 + 0.6 * shape) * mix(vec3(1.0), hue, 0.35) : vec3(max(shape, -0.6));
    float edge = (1.0 - artAlpha(p - fall * 0.03, 0.014)) * length(fall);
    lit += (art.rgb * gain + rimScale * mix(own, hue, 0.5) * smoothstep(0.15, 0.85, edge)) * vLamps[i].w;
  }
  return clamp(art.rgb + lit, vec3(0.0), vec3(art.a));
}

/** What a lamp adds to a ring's edge or wall that faces \`facing\`, a unit vector. */
vec3 catches(vec2 facing, vec2 p, vec3 lamp, vec3 hue) { return max(0.0, -dot(facing, fallOf(lamp, p))) * mix(vec3(1.0), hue * 1.5, 0.75); }
vec3 lampsOn(vec2 facing, vec2 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    if (vLamps[i].w <= 0.0) break;
    sum += catches(facing, p, vLamps[i].xyz, uHues[i].rgb) * vLamps[i].w;
  }
  return sum;
}
`;
