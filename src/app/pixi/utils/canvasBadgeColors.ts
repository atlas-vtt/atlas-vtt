import { getDomHost } from '../../host/dom';
import { borderOpacity, mixColor } from '../../styles/designTokens';
import { cssColorToHexNumber, getObsidianAccentColor, themeColorNumber } from './colorUtils';

/** The theme's colours for the map's own UI, those of Atlas' panels and toolbars. */
export interface CanvasBadgeColors {
  /** The face of a badge, button, nameplate or gauge: a toolbar's. */
  background: number;
  /** Text and glyphs, and what translucent rims are drawn in. */
  stroke: number;
}

/** What a raised part of the map's UI (a gauge, a button) is painted in, opaque. */
export interface CanvasSurfaceColors {
  readonly face: number;
  readonly border: number;
}

/** What Obsidian's own themes name, for a page that names no colours. */
const FALLBACK = {
  dark: { background: 0x1e1e1e, stroke: 0xffffff, mono: 0xffffff },
  light: { background: 0xffffff, stroke: 0x000000, mono: 0x000000 },
} as const;

/** How far a face under the pointer moves towards the ink: `--background-modifier-hover`, a little stronger over a map. */
const HOVER_WASH = 0.1;

const fallback = (): (typeof FALLBACK)[keyof typeof FALLBACK] => FALLBACK[isDarkTheme() ? 'dark' : 'light'];

export function isDarkTheme(): boolean {
  return typeof document !== 'undefined' && getDomHost().activeDocument().body.classList.contains('theme-dark');
}

/** Colours of the map's own UI (token UI, pins, labels, handles), as the theme or Atlas look names them for panels. */
export function canvasBadgeColors(): CanvasBadgeColors {
  const { background, stroke } = fallback();
  return { background: themeColorNumber('--background-primary', background), stroke: themeColorNumber('--text-normal', stroke) };
}

/** The colours of `atlas-elevated-surface`: its face and its hairline; under the pointer both a step nearer the ink. */
export function canvasSurfaceColors(emphasised = false): CanvasSurfaceColors {
  const { background } = canvasBadgeColors();
  const ink = themeColorNumber('--mono-100', fallback().mono);
  return {
    face: emphasised ? mixColor(background, ink, HOVER_WASH) : background,
    border: mixColor(background, ink, emphasised ? borderOpacity.strong : borderOpacity.default),
  };
}

/** The dark a gauge's fill lies in: dark in every theme, since resource colours and their white numbers are read against it. */
export function canvasWellColor(): number {
  const { background, stroke } = canvasBadgeColors();
  return isDarkTheme() ? mixColor(background, 0x000000, 0.45) : mixColor(stroke, 0x000000, 0.35);
}

/** The body's classes that say which theme and Atlas look is on. */
function themeClasses(body: HTMLElement): string {
  return [...body.classList].filter((name) => name.startsWith('theme-') || name.startsWith('atlas-look')).join(' ');
}

const themeStamp = (): string => {
  const { background, stroke } = canvasBadgeColors();
  return `${isDarkTheme()}|${background}|${stroke}|${canvasSurfaceColors().border}`;
};

const watches = new Set<() => void>();

/** Has everything drawn in the theme's colours look at them again: Obsidian's CSS changed (`registerAccentColorSync`). */
export function canvasThemeChanged(): void {
  for (const look of [...watches]) look();
}

/**
 * Calls `redraw` whenever the colours of the map's UI change (light or dark, another theme or Atlas
 * look) in `body`'s window; returns what stops it. The body's classes change for much else (focus,
 * panels, Atlas' own), which must neither redraw nor have the theme's colours read.
 */
export function watchCanvasTheme(body: HTMLElement, redraw: () => void): () => void {
  let stamp = themeStamp();
  let classes = themeClasses(body);
  const look = (): void => {
    const now = themeStamp();
    if (now === stamp) return;
    stamp = now;
    redraw();
  };
  const observer = new MutationObserver(() => {
    const now = themeClasses(body);
    if (now === classes) return;
    classes = now;
    look();
  });
  observer.observe(body, { attributes: true, attributeFilter: ['class'] });
  watches.add(look);
  return () => {
    observer.disconnect();
    watches.delete(look);
  };
}

/** The badge colours and the theme's accent: what markers and areas the GM edits on the map are drawn in. */
export interface CanvasBadgeTheme extends CanvasBadgeColors {
  accent: number;
}

export function canvasBadgeTheme(): CanvasBadgeTheme {
  return { ...canvasBadgeColors(), accent: cssColorToHexNumber(getObsidianAccentColor()) };
}
