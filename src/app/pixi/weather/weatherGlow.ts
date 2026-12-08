import { Color, Filter, GlProgram, UniformGroup, defaultFilterVert } from 'pixi.js';
import type { WeatherKind } from '../../lighting/sceneWeather';
import { DEFAULT_UNEXPLORED_COLOR } from '../../lighting/sceneLightingOptions';
import { GLSL_VERSION } from '../lighting/engine/glsl';
import { HIGHP } from '../lighting/engine/gpu';

/**
 * The kinds that shine by themselves. The others lie under the lighting, which lights them and
 * hides them like the floor: snow in the dark is dark. Embers glow: under the lighting they were
 * gone wherever no light fell, so they stand above it and are shown only where its picture shows
 * the ground (`createGlowMask`).
 */
const GLOWS: Readonly<Record<WeatherKind, boolean>> = { snow: false, rain: false, embers: true, sand: false, clouds: false, mist: false };

export function glowsByItself(kind: WeatherKind): boolean {
  return GLOWS[kind];
}

/**
 * Over a lit scene, what glows is kept to the ground the lighting's picture shows: it reads that
 * picture beneath it (`uBackTexture`), and where the picture is the colour the players' view
 * fills never-seen ground with, the glow is not drawn. So players see it where they see or
 * remember the ground, and never over what they have not seen; the GM, whose picture fills
 * nothing, sees it everywhere but over ground of exactly that colour.
 */
const fragment = `${GLSL_VERSION}
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uBackTexture;
uniform vec3 uUnexplored;

void main() {
  vec3 back = texture(uBackTexture, vTextureCoord).rgb;
  vec3 apart = abs(back - uUnexplored);
  float shown = smoothstep(0.002, 0.006, max(apart.r, max(apart.g, apart.b)));
  finalColor = texture(uTexture, vTextureCoord) * shown;
}`;

export interface GlowMask {
  filter: Filter;
  /** The colour the players' view fills never-seen ground with (`SceneLighting.unexploredColor`); unset, black. */
  setUnexplored(color: string | undefined): void;
}

export function createGlowMask(): GlowMask {
  const group = new UniformGroup({ uUnexplored: { value: new Float32Array(3), type: 'vec3<f32>' } });
  const filter = new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment, name: 'atlas-weather-glow-mask', preferredFragmentPrecision: HIGHP }),
    resources: { glowMask: group },
    blendRequired: true,
    resolution: 'inherit',
  });
  return {
    filter,
    setUnexplored: (color) => {
      const unexplored = new Color(color ?? DEFAULT_UNEXPLORED_COLOR);
      group.uniforms.uUnexplored.set([unexplored.red, unexplored.green, unexplored.blue]);
    },
  };
}
