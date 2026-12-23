import { screenPixels, type Rgb } from './screenPixels';

/** Contrast as WCAG 2 measures it, from the pixels on screen. */

function luminance([red, green, blue]: Rgb): number {
  const channel = (value: number): number => {
    const share = value / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

/** The contrast ratio of two colours, from 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((one, other) => other - one);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Seen {
  /** The colour most of the box has: what its text or mark stands on. */
  readonly ground: Rgb;
  /** The pixel of the box that stands off its ground most: the colour its text or mark reaches. */
  readonly ink: Rgb;
  readonly ratio: number;
}

export type Screen = (x: number, y: number) => Rgb;

/** The screen as it is now, to read boxes from. */
export const screenNow = (): Promise<Screen> => screenPixels();

/** What stands in `box` on `screen`: its ground, and the ink of what is drawn on it with the contrast between them. */
export function seenIn(screen: Screen, box: Box): Seen {
  const counts = new Map<string, { colour: Rgb; count: number }>();
  const pixels: Rgb[] = [];
  for (let y = Math.ceil(box.top); y < Math.floor(box.bottom); y++) {
    for (let x = Math.ceil(box.left); x < Math.floor(box.right); x++) {
      const colour = screen(x, y);
      pixels.push(colour);
      const key = colour.join(',');
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { colour, count: 1 });
    }
  }
  const ground = [...counts.values()].sort((a, b) => b.count - a.count)[0]?.colour ?? [0, 0, 0];
  let ink = ground;
  let ratio = 1;
  for (const colour of pixels) {
    const here = contrast(colour, ground);
    if (here > ratio) [ink, ratio] = [colour, here];
  }
  return { ground, ink, ratio };
}

/** The box of an element's own text, without the room around it. */
export function textBox(element: Element): Box {
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  const { left, top, right, bottom } = range.getBoundingClientRect();
  return { left, top, right, bottom };
}
