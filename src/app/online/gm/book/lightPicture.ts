import { FADE_POWER, lightFade, TINT_TO_WHITE } from '../../../lighting/lightingConstants';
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

/** `#rrggbb` mixed towards white as the table mixes a light's colour. */
function tinted(colour: string): readonly [number, number, number] {
  const value = Number.parseInt(colour.slice(1), 16);
  const channel = (shift: number): number => Math.round(255 + (((value >> shift) & 0xff) - 255) * TINT_TO_WHITE);
  return [channel(16), channel(8), channel(0)];
}

const strengthOf = ({ intensity }: GroundLight): number => Math.min(1, Math.max(0, intensity));

/** A light's fade out to its dim radius, in its colour: as strong as the light where it is bright, nothing at the rim. */
function fadeOf(context: OffscreenCanvasRenderingContext2D, light: GroundLight): CanvasGradient {
  const { reach } = light;
  const { x, y } = reach.origin;
  const gradient = context.createRadialGradient(x, y, 0, x, y, reach.dim);
  const rgb = tinted(light.colour).join(' ');
  const strength = strengthOf(light);
  for (let step = 0; step <= FADE_STEPS; step += 1) {
    // The table fades light in linear light; the canvas and the picture hold how bright it looks.
    const left = lightFade(reach.bright, reach.dim, (step / FADE_STEPS) * reach.dim) ** (1 / FADE_POWER);
    gradient.addColorStop(step / FADE_STEPS, `rgb(${rgb} / ${strength * left})`);
  }
  return gradient;
}

const farthest = ({ polygon }: LightReach, axis: 'x' | 'y'): number => polygon.reduce((far, point) => Math.max(far, point[axis]), 0);

/**
 * The lights of a map drawn as far as walls let each (`LightReach`): its colour, fading from its bright
 * radius to its dim one, inside what it reaches, together where they meet. What lies past the world's
 * origin is on no map.
 */
export const drawLights: LightDrawer = async (lights) => {
  const width = Math.max(...lights.map(({ reach }) => farthest(reach, 'x')), 0);
  const height = Math.max(...lights.map(({ reach }) => farthest(reach, 'y')), 0);
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  context.globalCompositeOperation = 'lighter';
  for (const light of lights) {
    const { reach } = light;
    context.beginPath();
    trace(context, reach.polygon);
    // A light that glows from an area lights that area; its shine around it is left out, which is darker than the table, never brighter.
    context.fillStyle = reach.parts === undefined ? fadeOf(context, light) : `rgb(${tinted(light.colour).join(' ')} / ${strengthOf(light)})`;
    context.fill();
  }
  const png = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  return { png, width, height };
};
