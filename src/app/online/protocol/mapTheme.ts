import { isRecord } from './shape.ts';

const COLOUR = /^#[0-9a-f]{6}$/;
const COLOURS = ['face', 'ink', 'mono', 'accent'] as const;

/**
 * What the GM's Atlas draws the map's own UI in (names, bars, badges, labels): its theme's surface, text, end of
 * greys and accent, whether it is dark, and whether its corners are square. The page draws the map's UI in the
 * same, whatever its own look: a token looks the same to everyone at the table.
 */
export interface SharedMapTheme {
  readonly dark: boolean;
  readonly square: boolean;
  readonly face: string;
  readonly ink: string;
  readonly mono: string;
  readonly accent: string;
}

/** The theme a message names, or null where any part of it is none. */
export function parseMapTheme(value: unknown): SharedMapTheme | null {
  if (!isRecord(value)) return null;
  const { dark, square, face, ink, mono, accent } = value;
  if (typeof dark !== 'boolean' || typeof square !== 'boolean' || !COLOURS.every((name) => typeof value[name] === 'string' && COLOUR.test(value[name]))) return null;
  return { dark, square, face, ink, mono, accent } as SharedMapTheme;
}
