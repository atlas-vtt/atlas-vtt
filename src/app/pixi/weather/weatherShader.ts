import { GlProgram, Shader, UniformGroup } from 'pixi.js';
import type { WeatherKind } from '../../lighting/sceneWeather';
import { NOISE_GLSL } from '../liquids/glsl/noiseGlsl';
import { GLSL_VERSION } from '../lighting/engine/glsl';
import { HIGHP } from '../lighting/engine/gpu';
import { CLOUDS_GLSL } from './glsl/cloudsGlsl';
import { EMBERS_GLSL } from './glsl/embersGlsl';
import { MIST_GLSL } from './glsl/mistGlsl';
import { RAIN_GLSL } from './glsl/rainGlsl';
import { SAND_GLSL } from './glsl/sandGlsl';
import { SNOW_GLSL } from './glsl/snowGlsl';
import { WEATHER_GLSL } from './glsl/weatherGlsl';

/** Each kind's look: a GLSL function `vec4 weather(vec2 p, float px)` of the place in cells and the cells a screen pixel covers. */
const LOOKS: Readonly<Record<WeatherKind, string>> = {
  snow: SNOW_GLSL,
  rain: RAIN_GLSL,
  embers: EMBERS_GLSL,
  sand: SAND_GLSL,
  clouds: CLOUDS_GLSL,
  mist: MIST_GLSL,
};

const vertex = `${GLSL_VERSION}
in vec2 aPosition;
out vec2 vPlace;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vPlace = aPosition;
}`;

/**
 * The weather over the map, drawn in one pass from nothing but its uniforms: premultiplied
 * colour, drawn with normal blending. Every pattern is laid out in cells of the map (`vPlace /
 * uCell`), so it holds on to the map as the view pans.
 */
function fragment(kind: WeatherKind): string {
  return `${GLSL_VERSION}
in vec2 vPlace;
out vec4 finalColor;

uniform float uCell;
uniform vec4 uDriftA;
uniform vec4 uDriftB;
uniform vec4 uFlowA;
uniform vec4 uFlowB;
uniform float uTime;
uniform vec2 uWind;
uniform float uSpeed;
uniform float uDensity;
uniform float uDetail;
uniform float uPxOverride;
uniform vec2 uSeed;
// PIXI's own: the mesh's tint and alpha, premultiplied.
uniform vec4 uColor;
${NOISE_GLSL}
${WEATHER_GLSL}
${LOOKS[kind]}
void main() {
  vec2 p = vPlace / uCell;
  float px = uPxOverride > 0.0 ? uPxOverride : max(length(fwidth(p)) * 0.7071, 1e-6);
  finalColor = weather(p, px) * uColor.a;
}`;
}

/** How much of its look the weather draws, by the lighting quality (`liquidDetail`): 2 at high, 1 at balanced, 0 at saver. */
export type WeatherDetail = 0 | 1 | 2;

export interface WeatherUniforms {
  /** World pixels to a cell. */
  uCell: number;
  /** The four drifts the look reads, each a pair in its own units (`weatherVelocities`). */
  uDriftA: Float32Array;
  uDriftB: Float32Array;
  /** What each of the four drifts moves at, a second. */
  uFlowA: Float32Array;
  uFlowB: Float32Array;
  /** Seconds of motion, wrapped (`loopTime`). */
  uTime: number;
  /** Where the wind blows to, a unit vector in the map's frame (y down). */
  uWind: Float32Array;
  uSpeed: number;
  uDensity: number;
  /** `WeatherDetail`. */
  uDetail: number;
  /** Full-resolution cells per screen pixel when rendered into a scaled offscreen cache; 0 uses `fwidth`. */
  uPxOverride: number;
  uSeed: Float32Array;
}

export interface WeatherShader {
  shader: Shader;
  uniforms: WeatherUniforms;
}

/** The shader of one kind of weather. WebGL only; the program is shared through PIXI's cache. */
export function createWeatherShader(kind: WeatherKind): WeatherShader {
  const group = new UniformGroup({
    uCell: { value: 1, type: 'f32' },
    uDriftA: { value: new Float32Array(4), type: 'vec4<f32>' },
    uDriftB: { value: new Float32Array(4), type: 'vec4<f32>' },
    uFlowA: { value: new Float32Array(4), type: 'vec4<f32>' },
    uFlowB: { value: new Float32Array(4), type: 'vec4<f32>' },
    uTime: { value: 0, type: 'f32' },
    uWind: { value: new Float32Array([0, 1]), type: 'vec2<f32>' },
    uSpeed: { value: 0, type: 'f32' },
    uDensity: { value: 0, type: 'f32' },
    uDetail: { value: 2, type: 'f32' },
    uPxOverride: { value: 0, type: 'f32' },
    uSeed: { value: new Float32Array([17, 43]), type: 'vec2<f32>' },
  });
  const glProgram = GlProgram.from({ vertex, fragment: fragment(kind), name: `atlas-weather-${kind}`, preferredFragmentPrecision: HIGHP });
  const shader = new Shader({ glProgram, resources: { weather: group } });
  return { shader, uniforms: group.uniforms };
}
