import { canvasTheme } from '../../pixi/utils/canvasBadgeColors';
import { watchSquareCorners } from '../../pixi/utils/squareCorners';
import type { SharedMapTheme } from '../protocol/index.ts';

const hex = (colour: number): string => `#${(colour & 0xffffff).toString(16).padStart(6, '0')}`;

/** What the GM's map draws its own UI in now, as players' pages are told it; undefined where there is no page to read it from. */
export function sharedMapTheme(): SharedMapTheme | undefined {
  if (typeof document === 'undefined') return undefined;
  const { dark, square, face, ink, mono, accent } = canvasTheme();
  return { dark, square, face: hex(face), ink: hex(ink), mono: hex(mono), accent: hex(accent) };
}

/** Calls `listener` where the map's corners turn square or round, which Obsidian's `css-change` does not tell; returns what stops it. */
export function followMapCorners(listener: () => void): () => void {
  return typeof document === 'undefined' ? () => undefined : watchSquareCorners(activeDocument.body, listener);
}
