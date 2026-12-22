import { EXPOSURE, FADE_POWER, LIGHT_CEILING, LIGHT_LEVELS, lightFade, TINT_TO_WHITE } from '../../../lighting/lightingConstants';
import { linearToSrgb, srgbToLinear } from '../../../lighting/srgb';
import type { LightReach } from '../../../vision/sight';
import type { Point } from '../../../types/visionTypes';
import type { GroundLight } from './litGround.ts';

/** The longest side the picture of a map's lights is drawn at: light is soft, and the page stretches it over the map. */
const MAX_SIDE = 1_024;
/** The steps a light's fade is drawn in, from its middle to its rim. */
const FADE_STEPS = 12;

/** The lights of a map as players are sent them: a PNG over the rectangle from the world's origin `width` and `height` wide and high. */
export interface LightPicture {
  readonly png: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

/** Draws a map's lights; null where there is nothing of them on the map or nothing to draw them on. */
export type LightDrawer = (lights: readonly GroundLight[]) => Promise<LightPicture | null>;

function trace(context: OffscreenCanvasRenderingContext2D, polygon: readonly Point[]): void {
  const [first, ...rest] = polygon;
  if (first === undefined || rest.length < 2) return;
  context.moveTo(first.x, first.y);
  for (const point of rest) context.lineTo(point.x, point.y);
  context.closePath();
}

/** `#rrggbb` mixed towards white as the table mixes a light's colour, each channel in linear light. */
function tinted(colour: string): readonly [number, number, number] {
  const value = Number.parseInt(colour.slice(1), 16);
  const channel = (shift: number): number => srgbToLinear((255 + (((value >> shift) & 0xff) - 255) * TINT_TO_WHITE) / 255);
  return [channel(16), channel(8), channel(0)];
}

/** How bright `light`, a share of light, looks: what a picture of eight bits holds without steps in the dark. The page turns it back. */
const seen = (light: number): number => Math.min(1, Math.max(0, light)) ** (1 / FADE_POWER);

/** The light `distance` from a light, a share of full light: its two ranges with the table's knee between them, and its fade. */
function lightAt({ intensity, reach: { bright, dim } }: GroundLight, distance: number): number {
  const knee = bright > 0 ? 1 / (1 + (distance / bright) ** 4) : 0;
  return intensity * EXPOSURE * (LIGHT_LEVELS.dim + (LIGHT_LEVELS.bright - LIGHT_LEVELS.dim) * knee) * lightFade(bright, dim, distance);
}

/** How strongly a light shines over its reach, as alpha (`seen`): nothing at its dim radius. */
function shineOf(context: OffscreenCanvasRenderingContext2D, light: GroundLight): CanvasGradient | string {
  // A light that glows from an area lights that area; its shine around it is left out, which is darker than the table, never brighter.
  if (light.reach.parts !== undefined) return `rgb(255 255 255 / ${seen(light.intensity * EXPOSURE * LIGHT_LEVELS.bright)})`;
  const { origin: { x, y }, dim } = light.reach;
  const gradient = context.createRadialGradient(x, y, 0, x, y, dim);
  for (let step = 0; step <= FADE_STEPS; step += 1) gradient.addColorStop(step / FADE_STEPS, `rgb(255 255 255 / ${seen(lightAt(light, (step / FADE_STEPS) * dim))})`);
  return gradient;
}

const farthest = ({ polygon }: LightReach, axis: 'x' | 'y'): number => polygon.reduce((far, point) => Math.max(far, point[axis]), 0);
const nearest = ({ polygon }: LightReach, axis: 'x' | 'y'): number => polygon.reduce((near, point) => Math.min(near, point[axis]), Infinity);

/** The light all lights give together at each pixel: its colour in linear light, how much of it there is, and what the strongest of them gives. */
class LightSum {
  private readonly colour: Float32Array;
  private readonly all: Float32Array;
  private readonly strongest: Float32Array;

  constructor(private readonly width: number, height: number) {
    this.colour = new Float32Array(width * height * 3);
    this.all = new Float32Array(width * height);
    this.strongest = new Float32Array(width * height);
  }

  /** Adds a light of a colour by its shine (alpha, `seen`), whose corner lies at (`left`, `top`). */
  add({ data, width, height }: ImageData, left: number, top: number, [red, green, blue]: readonly [number, number, number]): void {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const light = LIGHT_OF[data[(y * width + x) * 4 + 3]!]!;
        if (light === 0) continue;
        const at = (top + y) * this.width + left + x;
        this.colour[at * 3]! += red * light;
        this.colour[at * 3 + 1]! += green * light;
        this.colour[at * 3 + 2]! += blue * light;
        this.all[at]! += light;
        if (light > this.strongest[at]!) this.strongest[at] = light;
      }
    }
  }

  /** The sum as the page reads it: the colour, and as alpha how bright it looks; together no brighter than the table lets lights be (`LIGHT_CEILING`). */
  draw(context: OffscreenCanvasRenderingContext2D): void {
    const image = context.createImageData(this.width, this.all.length / this.width);
    for (let at = 0; at < this.all.length; at += 1) {
      const [all, strongest] = [this.all[at]!, this.strongest[at]!];
      if (all === 0) continue;
      const rest = all - strongest;
      const share = (strongest + rest / (1 + rest / (LIGHT_CEILING.reach * strongest))) / all;
      const most = Math.max(this.colour[at * 3]!, this.colour[at * 3 + 1]!, this.colour[at * 3 + 2]!);
      for (let channel = 0; channel < 3; channel += 1) image.data[at * 4 + channel] = Math.round(linearToSrgb(this.colour[at * 3 + channel]! / most) * 255);
      image.data[at * 4 + 3] = Math.round(seen(most * share) * 255);
    }
    context.putImageData(image, 0, 0);
  }
}

/** The share of light each alpha of `seen` stands for. */
const LIGHT_OF = Float32Array.from({ length: 256 }, (_, alpha) => (alpha / 255) ** FADE_POWER);

/**
 * The lights of a map drawn as far as walls let each (`LightReach`): its colour, falling from its bright
 * radius to nothing at its dim one, inside what it reaches, and added up as light where they meet. What
 * lies past the world's origin is on no map.
 */
export const drawLights: LightDrawer = async (lights) => {
  const width = Math.max(...lights.map(({ reach }) => farthest(reach, 'x')), 0);
  const height = Math.max(...lights.map(({ reach }) => farthest(reach, 'y')), 0);
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) return null;
  const [across, down] = [canvas.width / width, canvas.height / height];
  const sum = new LightSum(canvas.width, canvas.height);
  for (const light of lights) {
    const { reach } = light;
    const [left, top] = [Math.max(0, Math.floor(nearest(reach, 'x') * across)), Math.max(0, Math.floor(nearest(reach, 'y') * down))];
    const [right, bottom] = [Math.min(canvas.width, Math.ceil(farthest(reach, 'x') * across)), Math.min(canvas.height, Math.ceil(farthest(reach, 'y') * down))];
    if (right <= left || bottom <= top) continue;
    context.clearRect(0, 0, width, height);
    context.setTransform(across, 0, 0, down, 0, 0);
    context.beginPath();
    trace(context, reach.polygon);
    context.fillStyle = shineOf(context, light);
    context.fill();
    context.setTransform(1, 0, 0, 1, 0, 0);
    sum.add(context.getImageData(left, top, right - left, bottom - top), left, top, tinted(light.colour));
  }
  sum.draw(context);
  const png = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  return { png, width, height };
};
