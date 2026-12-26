/**
 * What the map's own UI takes its colours and corners from. Atlas reads it from Obsidian's theme; the online
 * players' page is told the GM's (`tellCanvasTheme`), so that a map looks the same on every screen that shows it.
 */
export interface CanvasTheme {
  readonly dark: boolean;
  /** The GM wants no rounded corners. */
  readonly square: boolean;
  /** The theme's surface, its text, the end of its greys and its accent, as numbers. */
  readonly face: number;
  readonly ink: number;
  readonly mono: number;
  readonly accent: number;
}

let told: CanvasTheme | null = null;

/** The theme this page was told to draw its map in; null where it goes by its own. */
export const toldCanvasTheme = (): CanvasTheme | null => told;

/** Only for `tellCanvasTheme`, which has everything drawn look at it. */
export function keepCanvasTheme(theme: CanvasTheme | null): void {
  told = theme;
}
