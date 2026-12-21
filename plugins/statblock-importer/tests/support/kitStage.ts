import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import atlasKit from '../fixtures/atlasKit.css?raw';
import { screenPixels } from './screenPixels';
// The importer's stylesheet before the kit's, as its build orders them: `main.ts` loads it before any component.
import '../../styles/importer.scss';
import '../../src/ui/common/primitives';

/**
 * Atlas's parts and the kit's, side by side in one page under Obsidian's default theme: Atlas's drawn by the rules Atlas
 * builds (`fixtures/atlasKit.css`), the kit's by the importer's own stylesheets in the order its build loads them.
 */

export type Theme = 'dark' | 'light';

const TYPE = '--font-ui-smaller: 12px; --font-ui-small: 13px; --font-ui-medium: 15px; --font-ui-large: 20px; --font-normal: 400; --font-medium: 500; --font-semibold: 600; --input-height: 30px; --input-radius: 5px; --button-radius: var(--input-radius); --input-font-weight: var(--font-normal); --line-height-normal: 1.5; --line-height-tight: 1.3; --corner-shape: round; --radius-m: 8px; --radius-l: 12px; --size-4-1: 4px; --size-4-3: 12px; --font-interface: sans-serif; --text-on-accent: white; --accent-h: 258; --accent-s: 88%; --accent-l: 66%; --interactive-accent: hsl(var(--accent-h), var(--accent-s), var(--accent-l)); --background-modifier-hover: color-mix(in oklch, var(--mono-100) 6.7%, transparent); --background-modifier-active-hover: color-mix(in oklch, var(--interactive-accent) 10%, transparent); font-family: var(--font-interface); font-size: 13px;';

/** Obsidian 1.15's default themes, as far as the kit's parts read them: its colours resolved, its control sizes and shadows. */
export const OBSIDIAN: Readonly<Record<Theme, string>> = {
  dark: `${TYPE} --mono-0: black; --mono-100: white; --mono-rgb-100: 255, 255, 255; --background-primary: #1c1c1c; --background-secondary: #282828; --background-secondary-alt: #333333; --background-modifier-border: #333333; --background-modifier-border-hover: #3f3f3f; --background-modifier-border-focus: #555555; --background-modifier-error: #fb464c; --background-modifier-error-hover: #fb464c; --background-modifier-form-field: #2e2e2e; --background-modifier-cover: rgba(10, 10, 10, .4); --text-normal: #dadada; --text-muted: #b3b3b3; --text-faint: #666666; --text-error: #fb464c; --interactive-normal: #333333; --interactive-hover: #3f3f3f; --interactive-accent-hover: hsl(calc(var(--accent-h) - 3), calc(var(--accent-s) * 1.02), calc(var(--accent-l) * 1.15)); --input-shadow: inset 0 .5px .5px .5px rgba(255, 255, 255, .09), 0 2px 4px 0 rgba(0, 0, 0, .15), 0 1px 1.5px 0 rgba(0, 0, 0, .1), 0 1px 2px 0 rgba(0, 0, 0, .2), 0 0 0 0 transparent; --input-shadow-hover: inset 0 .5px 1px .5px rgba(255, 255, 255, .16), 0 2px 3px 0 rgba(0, 0, 0, .3), 0 1px 1.5px 0 rgba(0, 0, 0, .2), 0 1px 2px 0 rgba(0, 0, 0, .4), 0 0 0 0 transparent; --shadow-s: 0px 1px 2px rgba(0, 0, 0, .121), 0px 3.4px 6.7px rgba(0, 0, 0, .179), 0px 15px 30px rgba(0, 0, 0, .3); --shadow-l: 0px 1.8px 7.3px rgba(0, 0, 0, .071), 0px 6.3px 24.7px rgba(0, 0, 0, .112), 0px 30px 90px rgba(0, 0, 0, .2); color-scheme: dark; background: #1c1c1c;`,
  light: `${TYPE} --mono-0: white; --mono-100: black; --mono-rgb-100: 0, 0, 0; --background-primary: #ffffff; --background-secondary: #f6f6f6; --background-secondary-alt: #fcfcfc; --background-modifier-border: #e4e4e4; --background-modifier-border-hover: #dadada; --background-modifier-border-focus: #bdbdbd; --background-modifier-error: #e93147; --background-modifier-error-hover: #e93147; --background-modifier-form-field: #ffffff; --background-modifier-cover: rgba(220, 220, 220, .4); --text-normal: #222222; --text-muted: #5c5c5c; --text-faint: #ababab; --text-error: #e93147; --interactive-normal: #ffffff; --interactive-hover: #fafafa; --interactive-accent-hover: hsl(calc(var(--accent-h) - 3), calc(var(--accent-s) * 1.02), calc(var(--accent-l) * 1.15)); --input-shadow: inset 0 0 0 1px rgba(0, 0, 0, .12), 0 1px 2px 0 rgba(0, 0, 0, .065), 0 0 0 0 transparent; --input-shadow-hover: inset 0 0 0 1px rgba(0, 0, 0, .17), 0 1px 2px 0 rgba(0, 0, 0, .1), 0 0 0 0 transparent; --shadow-s: 0px 1px 2px rgba(0, 0, 0, .028), 0px 3.4px 6.7px rgba(0, 0, 0, .042), 0px 15px 30px rgba(0, 0, 0, .07); --shadow-l: 0px 1.8px 7.3px rgba(0, 0, 0, .071), 0px 6.3px 24.7px rgba(0, 0, 0, .112), 0px 15px 30px rgba(0, 0, 0, .1); color-scheme: light; background: #ffffff;`,
};

/** What Obsidian's own stylesheet gives every button, Atlas's and the kit's alike. */
const OBSIDIAN_BUTTON = `
button { display: inline-flex; align-items: center; justify-content: center; color: var(--text-normal); font-family: inherit; font-size: var(--font-ui-small); border-radius: var(--button-radius); border: 0; padding: var(--size-4-1) var(--size-4-3); height: var(--input-height); font-weight: var(--input-font-weight); }
button:not(.clickable-icon) { background-color: var(--interactive-normal); box-shadow: var(--input-shadow); }
@media (hover: hover) { button:hover { background-color: var(--interactive-hover); box-shadow: var(--input-shadow-hover); } }
button:focus-visible { box-shadow: 0 0 0 3px var(--background-modifier-border-focus); }
button[disabled] { cursor: not-allowed; opacity: .7; }
`;

/** What Obsidian's own stylesheet gives every notice and the container they stack in, Atlas's and the kit's alike. */
const OBSIDIAN_NOTICE = `
.notice-container { z-index: 60; position: fixed; top: 22px; inset-inline-end: 0; padding: 10px; overflow: hidden; pointer-events: none; }
.notice { display: flex; flex-direction: column; gap: 8px; background-color: var(--background-secondary); border-radius: var(--radius-m); color: #fafafa; font-size: var(--font-ui-small); font-weight: var(--font-normal); font-variant: tabular-nums; line-height: var(--line-height-tight); padding: 8px 12px; border: none; max-width: 300px; margin-bottom: 14px; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; pointer-events: auto; }
`;

export type ForcedState = 'hover' | 'active' | 'focus';
const PSEUDO: Readonly<Record<ForcedState, RegExp>> = { hover: /:hover/g, active: /:active/g, focus: /:focus-visible/g };

/** Every rule for a state also holds for an element marked with it (`data-force-hover`), so a state can be set at will. */
function forceableStates(rules: CSSRuleList, into: CSSGroupingRule | CSSStyleSheet): void {
  for (const rule of [...rules]) {
    if (rule instanceof CSSStyleRule && /:hover|:active|:focus-visible/.test(rule.selectorText)) {
      const selector = Object.entries(PSEUDO).reduce((text, [state, pseudo]) => text.replace(pseudo, `[data-force-${state}]`), rule.selectorText);
      // A pseudo-element (a scrollbar's thumb) takes no attribute after it; no compared part has one.
      try {
        into.insertRule(rule.cssText.replace(rule.selectorText, selector), into.cssRules.length);
      } catch {
        continue;
      }
    } else if (rule instanceof CSSGroupingRule) {
      forceableStates(rule.cssRules, rule);
    }
  }
}

let staged = false;
/** Atlas's rules beside the importer's on the page, each state of every rule there settable at will (`force`). */
export function stageStyles(): void {
  if (staged) return;
  staged = true;
  for (const css of [OBSIDIAN_BUTTON, OBSIDIAN_NOTICE, atlasKit]) document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
  for (const sheet of [...document.styleSheets]) forceableStates(sheet.cssRules, sheet);
}

/** Marks `element` as in `state` only, or in none. */
export function force(element: Element, state: ForcedState | null): void {
  for (const each of Object.keys(PSEUDO)) element.removeAttribute(`data-force-${each}`);
  if (state) element.setAttribute(`data-force-${state}`, '');
}

export interface Sides {
  readonly atlas: HTMLElement;
  readonly importer: HTMLElement;
  /** Both, under the theme: what a picture of the comparison shows. */
  readonly stage: HTMLElement;
}

const roots: Root[] = [];
/** Chromium rasters the page in tiles this wide, and an edge drawn across a tile's seam takes other pixels: both sides stand at the same place in their tiles. */
const TILE = 256;
/** The page as large as the test's window shows it unscaled: a larger page comes to the screenshot scaled down, and its pixels are no longer the page's. */
export const VIEWPORT = { width: 1100, height: 700 } as const;

/**
 * Draws Atlas's part and the kit's in two boxes of `width` × `height` side by side, at the same place in their raster
 * tiles. The
 * theme lies on the boxes' parent, as Obsidian's lies on the body, so what each root sets for itself holds over it.
 */
export async function sideBySide(theme: Theme, width: number, height: number, atlas: React.ReactNode, importer: React.ReactNode): Promise<Sides> {
  stageStyles();
  const stage = document.body.appendChild(document.createElement('div'));
  stage.className = 'kit-stage';
  const apart = Math.ceil((width + 8) / TILE) * TILE;
  stage.style.cssText = `${OBSIDIAN[theme]} position: absolute; left: 0; top: 0; width: ${apart + width + 32}px; height: ${height + 32}px;`;
  const box = (cls: string, left: number): HTMLElement => {
    const element = stage.appendChild(document.createElement('div'));
    element.className = cls;
    element.style.cssText = `position: absolute; left: ${left}px; top: 16px; width: ${width}px; height: ${height}px;`;
    return element;
  };
  const sides = { atlas: box('atlas-vtt-plugin', 16), importer: box('asi-importer', 16 + apart), stage };
  await act(async () => {
    for (const [side, node] of [[sides.atlas, atlas], [sides.importer, importer]] as const) {
      const root = createRoot(side);
      roots.push(root);
      root.render(node);
    }
  });
  return sides;
}

export function clearStage(): void {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.querySelectorAll('.kit-stage, .atlas-vtt-plugin, .asi-importer').forEach((element) => element.remove());
}

/** `property: atlas | importer` for every property in which the two elements' computed styles differ. */
export function styleDiff(atlas: Element, importer: Element, properties: readonly string[]): string[] {
  const a = getComputedStyle(atlas);
  const b = getComputedStyle(importer);
  return properties.filter((property) => a.getPropertyValue(property) !== b.getPropertyValue(property)).map((property) => `${property}: ${a.getPropertyValue(property)} | ${b.getPropertyValue(property)}`);
}

/** The pixels of the two elements' boxes that differ on screen by more than `tolerance` in a channel: how many, by how much at most, and the box they lie in; null where none does. */
export async function pixelDiff(atlas: Element, importer: Element, tolerance = 2): Promise<string | null> {
  const a = atlas.getBoundingClientRect();
  const b = importer.getBoundingClientRect();
  if (Math.round(a.width) !== Math.round(b.width) || Math.round(a.height) !== Math.round(b.height)) return `size ${a.width}×${a.height} | ${b.width}×${b.height}`;
  const pixel = await screenPixels();
  let off = 0;
  let most = 0;
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let y = 0; y < Math.round(a.height); y++) {
    for (let x = 0; x < Math.round(a.width); x++) {
      const one = pixel(a.left + x, a.top + y);
      const other = pixel(b.left + x, b.top + y);
      const delta = Math.max(...one.map((channel, at) => Math.abs(channel - (other[at] ?? 0))));
      if (delta <= tolerance) continue;
      off++;
      most = Math.max(most, delta);
      Object.assign(box, { left: Math.min(box.left, x), top: Math.min(box.top, y), right: Math.max(box.right, x), bottom: Math.max(box.bottom, y) });
    }
  }
  return off === 0 ? null : `${off} pixels off by up to ${most}, within x ${box.left}–${box.right}, y ${box.top}–${box.bottom}`;
}

/** The properties every compared part is held to. */
export const LOOK = [
  'display', 'width', 'height', 'min-height', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'gap', 'align-items', 'justify-content',
  'border-top-width', 'border-top-style', 'border-top-color', 'border-left-width', 'border-left-color',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
  'background-color', 'background-image', 'color', 'font-family', 'font-size', 'font-weight', 'line-height', 'white-space', 'text-align',
  'box-shadow', 'opacity', 'transform', 'transition-property', 'transition-duration', 'transition-timing-function', 'cursor', 'outline-style', 'outline-width',
] as const;
