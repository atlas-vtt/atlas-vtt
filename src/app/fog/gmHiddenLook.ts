import { DEFAULT_GM_FOG_OPACITY } from './gmFogOpacity';

/**
 * How the GM sees ground the players cannot see, by manual fog or out of every token's sight: the
 * map there loses most of its colour and some of its light and takes a cool cast, so hidden and
 * clear ground tell apart at a glance while the map under the fog stays readable. Clear ground is
 * left as it is. `strength` is the GM's fog opacity: the darker the GM wants the fog, the darker
 * and cooler hidden ground gets; its colour goes at any strength.
 */
export const GM_HIDDEN_LOOK = {
  /** Share of its colour hidden ground loses. */
  grey: 0.85,
  /** Share of its light hidden ground loses at full strength. */
  darken: 0.76,
  /** The cool cast added at full strength, in display colour. */
  tint: [0.04, 0.06, 0.12],
} as const;

/** The strength dynamic sight's unseen ground is shown at in the GM's view: the GM's fog opacity unless the GM changed it. */
export const GM_UNSEEN_STRENGTH = DEFAULT_GM_FOG_OPACITY;

const glslFloat = (value: number): string => value.toFixed(4);

/**
 * `gmHidden(color, strength)`: the look for a colour as shown (display, not linear light), so the
 * fog's filter, which reads the picture on the screen, and the lighting's composite, which writes
 * it, give one colour the same.
 */
export const GM_HIDDEN_GLSL = `
vec3 gmHidden(vec3 color, float strength) {
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  vec3 cool = vec3(${GM_HIDDEN_LOOK.tint.map(glslFloat).join(', ')});
  return mix(color, vec3(grey), ${glslFloat(GM_HIDDEN_LOOK.grey)}) * (1.0 - strength * ${glslFloat(GM_HIDDEN_LOOK.darken)}) + cool * strength;
}
`;
