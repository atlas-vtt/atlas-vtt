import { getDomHost } from '../../host/dom';
import { borderOpacity, mixColor } from '../../styles/designTokens';
import { keepCanvasTheme, toldCanvasTheme, type CanvasTheme } from './canvasTheme';
import { cssColorToHexNumber, getObsidianAccentColor, themeColorNumber } from './colorUtils';
import { squareCorners } from './squareCorners';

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
const HOVER_WASH = 0.24;
/** And how far while it is pressed or held. */
const PRESS_WASH = 0.3;

export function isDarkTheme(): boolean {
  const told = toldCanvasTheme();
  if (told) return told.dark;
  return typeof document !== 'undefined' && getDomHost().activeDocument().body.classList.contains('theme-dark');
}

/** Every colour of the map's UI under one state of the theme. */
interface Palette {
  readonly badge: Readonly<CanvasBadgeColors>;
  readonly surface: CanvasSurfaceColors;
  readonly emphasised: CanvasSurfaceColors;
  readonly pressed: CanvasSurfaceColors;
  readonly held: CanvasSurfaceColors;
  readonly groove: number;
  readonly restingGroove: number;
}

/** The palette as last worked out, and the body's class and style it was read under: a map of tokens asks for it thousands of times. */
let known: { readonly classes: string; readonly style: string | null; readonly palette: Palette } | null = null;

function palette(): Palette {
  if (typeof document === 'undefined') return readPalette();
  const { body } = getDomHost().activeDocument();
  const classes = body.className;
  const style = body.getAttribute('style');
  if (known?.classes !== classes || known.style !== style) known = { classes, style, palette: readPalette() };
  return known.palette;
}

/** The theme the map's UI is drawn in now: the one this page was told, else its own. */
export function canvasTheme(): CanvasTheme {
  const told = toldCanvasTheme();
  if (told) return told;
  const dark = isDarkTheme();
  const named = FALLBACK[dark ? 'dark' : 'light'];
  const face = themeColorNumber('--background-primary', named.background);
  return {
    dark, square: squareCorners(), face, ink: themeColorNumber('--text-normal', named.stroke), mono: themeColorNumber('--mono-100', named.mono),
    accent: typeof document === 'undefined' ? face : cssColorToHexNumber(getObsidianAccentColor()),
  };
}

/** Has this page draw its map's UI in `theme`, another's, or with null in its own; what is drawn changes with it. */
export function tellCanvasTheme(theme: CanvasTheme | null): void {
  keepCanvasTheme(theme);
  canvasThemeChanged();
}

function readPalette(): Palette {
  const { dark, face: background, ink: stroke, mono: ink, accent } = canvasTheme();
  return {
    badge: { background, stroke },
    surface: { face: background, border: mixColor(background, ink, borderOpacity.default) },
    emphasised: { face: mixColor(background, ink, HOVER_WASH), border: mixColor(background, ink, borderOpacity.strong) },
    pressed: { face: mixColor(background, ink, PRESS_WASH), border: mixColor(background, ink, 0.45) },
    held: { face: accent, border: mixColor(accent, ink, borderOpacity.strong) },
    groove: mixColor(background, ink, dark ? 0.12 : 0.15),
    restingGroove: mixColor(background, ink, dark ? 0.2 : 0.18),
  };
}

/** Colours of the map's own UI (token UI, pins, labels, handles), as the theme or Atlas look names them for panels. */
export function canvasBadgeColors(): Readonly<CanvasBadgeColors> {
  return palette().badge;
}

/** How a raised part answers the pointer. */
export type SurfaceState = 'rest' | 'over' | 'pressed' | 'held';

/** The colours of `atlas-elevated-surface`: its face and its hairline; under the pointer and under a press both step nearer the ink, and what is held and dragged is lit in the theme's accent, as a toolbar's tool in hand. */
export function canvasSurfaceColors(state: SurfaceState = 'rest'): CanvasSurfaceColors {
  const { surface, emphasised, pressed, held } = palette();
  return { rest: surface, over: emphasised, pressed, held }[state];
}

/** The empty part of a gauge: a step from the theme's face towards its ink, a larger one for a bar over the map (`overMap`), which may lie on a token's dark rim. A fill too near it in lightness gets a mark at its end (`gaugeEndMark`). */
export function canvasGrooveColor(overMap = false): number {
  return overMap ? palette().restingGroove : palette().groove;
}

/** The body's classes that say which theme and Atlas look is on. */
function themeClasses(body: HTMLElement): string {
  return [...body.classList].filter((name) => name.startsWith('theme-') || name.startsWith('atlas-look')).join(' ');
}

const themeStamp = (): string => {
  const { background, stroke } = canvasBadgeColors();
  return `${isDarkTheme()}|${background}|${stroke}|${canvasSurfaceColors().border}|${toldCanvasTheme()?.square}`;
};

const watches = new Set<() => void>();

/** Has everything drawn in the theme's colours look at them again: Obsidian's CSS changed (`registerAccentColorSync`). */
export function canvasThemeChanged(): void {
  known = null;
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
  return { ...canvasBadgeColors(), accent: toldCanvasTheme()?.accent ?? cssColorToHexNumber(getObsidianAccentColor()) };
}
