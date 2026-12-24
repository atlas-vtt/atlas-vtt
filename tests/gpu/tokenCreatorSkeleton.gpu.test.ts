import '../setup/obsidianDom';
import '../../styles/main.scss';
import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CreatorPreviewPane } from '../../src/app/packages/components/asset-manager/token-creator/CreatorPreviewPane';
import { PreviewGrid } from '../../src/app/packages/components/asset-manager/token-creator/PreviewGrid';
import { useTokenPreviews } from '../../src/app/packages/components/asset-manager/token-creator/useTokenPreviews';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import type { CreatorMode, TokenPreview } from '../../src/app/packages/components/asset-manager/token-creator/types';

/** The Obsidian variables the creator's sizes come from, at their default values, and Obsidian's height of every button. */
const OBSIDIAN = `
  body { margin: 0; --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; --font-ui-medium: 15px; --font-medium: 500;
    --radius-s: 4px; --radius-m: 8px; --radius-l: 12px; --radius-xl: 16px; --font-interface: sans-serif; --line-height-tight: 1.3;
    --background-primary: #1e1e1e; --background-secondary: #262626; --text-normal: #dadada; --text-muted: #b3b3b3; --text-faint: #666; }
  button { height: var(--input-height); }
`;
/** A 2 × 2 px image, so the card's art loads without the network. */
const PIXEL = 'data:image/gif;base64,R0lGODlhAgACAIAAAP///wAAACH5BAAAAAAALAAAAAACAAIAAAIChFEAOw==';
/** Layout rounds to fractions of a pixel. */
const SLACK = 0.5;
const noop = (): void => undefined;

const wolf: TokenPreview = {
  id: 'wolf', name: 'Wolf', file: null, previewUrl: PIXEL, imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: false, isOptimizing: false, showRing: true,
};

/** Room for the creator's window with the rail beside the previews, its pane as tall as the window lets it be. */
const WINDOW_ROOM = 'position: relative; width: 960px; height: 1000px';

/** The creator's window with its previews pane alone, which takes the window's height as in the creator. */
function inWindow(pane: React.ReactElement): React.ReactElement {
  return React.createElement('div', { className: 'atlas-token-creator__window' }, pane);
}

/** A creator's previews pane while its draft settles, mounted as the creator mounts it. */
function SettlingPane({ mode }: { mode: CreatorMode }): React.JSX.Element {
  return React.createElement(CreatorPreviewPane, { mode, previews: useTokenPreviews(mode), inert: false, settling: true });
}

function Previews({ mode }: { mode: CreatorMode }): React.JSX.Element {
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  // In a vault, as the creator stands in one: a token's card has its ring button only there.
  const [{ app }] = useState(() => createInMemoryApp());
  return React.createElement(AtlasUIContext.Provider, { value: { app, view: null, pixiApp: null, renderer: null } },
    React.createElement('div', { ref: setPane, className: 'atlas-token-creator__previews' },
      React.createElement(PreviewGrid, { previews: [wolf], mode, scrollElement: pane, onChange: noop, onToggleSelected: noop, onRemove: noop, onShowRing: noop })));
}

/** The rows of placeholders in the pane, by the top of each, and whether they fill its content: reach its foot, and none starts below it. */
async function placeholderRows(host: HTMLElement): Promise<{ rows: number; filled: boolean }> {
  await expect.poll(() => host.querySelectorAll('.atlas-token-creator__grid-skeleton .atlas-token-card').length).toBeGreaterThan(0);
  await nextFrame();
  const pane = host.querySelector<HTMLElement>('.atlas-token-creator__previews')!;
  const cards = Array.from(pane.querySelectorAll<HTMLElement>('.atlas-token-card'));
  // The grid stands inside the pane's padding.
  const bottom = pane.getBoundingClientRect().bottom - parseFloat(getComputedStyle(pane).paddingBottom);
  const tops = new Set(cards.map((card) => Math.round(card.getBoundingClientRect().top)));
  return {
    rows: tops.size,
    filled: Math.max(...cards.map((card) => card.getBoundingClientRect().bottom)) >= bottom && Math.max(...tops) < bottom,
  };
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function boxOf(host: HTMLElement, selector: string): { width: number; height: number } | null {
  const element = host.querySelector(selector);
  if (!element) return null;
  const { width, height } = element.getBoundingClientRect();
  return { width, height };
}

describe('the token creator while its previews are not known yet', () => {
  const style = document.createElement('style');
  style.textContent = OBSIDIAN;
  let host: HTMLElement;
  let root: Root;

  beforeEach(() => {
    document.head.append(style);
    host = document.createElement('div');
    host.className = 'atlas-vtt-plugin atlas-token-creator';
    host.style.cssText = 'position: relative; width: 640px; height: 600px; display: flex; flex-direction: column';
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    root.unmount();
    host.remove();
    style.remove();
    delete document.body.dataset.atlasPointer;
  });

  it.each<[CreatorMode, string]>([['token', 'fine'], ['map', 'fine'], ['token', 'coarse'], ['map', 'coarse']])('gives a %s placeholder the size of its card under a %s pointer', async (mode, pointer) => {
    if (pointer === 'coarse') document.body.dataset.atlasPointer = 'coarse';
    flushSync(() => root.render(React.createElement(SettlingPane, { mode })));
    await expect.poll(() => boxOf(host, '.atlas-token-creator__grid-skeleton .atlas-token-card')).not.toBeNull();
    await nextFrame();
    const placeholder = boxOf(host, '.atlas-token-creator__grid-skeleton .atlas-token-card')!;

    flushSync(() => root.render(React.createElement(Previews, { mode })));
    await expect.poll(() => boxOf(host, '.atlas-token-creator__grid-row .atlas-token-card')).not.toBeNull();
    // A new card grows into its place.
    await Promise.all(host.querySelector('.atlas-token-creator__grid-row .atlas-token-card')!.getAnimations().map((animation) => animation.finished));
    await nextFrame();
    const card = boxOf(host, '.atlas-token-creator__grid-row .atlas-token-card')!;

    expect(Math.abs(card.width - placeholder.width), `width ${card.width} was ${placeholder.width}`).toBeLessThanOrEqual(SLACK);
    expect(Math.abs(card.height - placeholder.height), `height ${card.height} was ${placeholder.height}`).toBeLessThanOrEqual(SLACK);
  });

  it('draws the bar of a token placeholder\'s zoom row as wide as the bars above it, and gives a reader no button', async () => {
    flushSync(() => root.render(React.createElement(SettlingPane, { mode: 'token' })));
    await expect.poll(() => boxOf(host, '.atlas-token-creator__grid-skeleton .atlas-token-card__zoom-skeleton')).not.toBeNull();
    await nextFrame();
    const zoom = boxOf(host, '.atlas-token-creator__grid-skeleton .atlas-token-card__zoom-skeleton')!;
    const ring = boxOf(host, '.atlas-token-creator__grid-skeleton .atlas-token-card__ring-skeleton')!;

    expect(Math.abs(ring.width - zoom.width), `zoom bar ${zoom.width} against ${ring.width}`).toBeLessThanOrEqual(SLACK);
    expect(host.querySelector('.atlas-token-creator__grid-skeleton button:not([aria-hidden="true"])')).toBeNull();
  });

  it('fills a tall pane with rows of placeholders', async () => {
    host.style.cssText = WINDOW_ROOM;
    flushSync(() => root.render(inWindow(React.createElement(SettlingPane, { mode: 'token' }))));
    const { rows, filled } = await placeholderRows(host);
    expect(rows).toBeGreaterThan(1);
    expect(filled).toBe(true);
  });

  it('shows a row of placeholders in a pane shorter than a card', async () => {
    host.style.cssText = `${WINDOW_ROOM}; height: 300px`;
    flushSync(() => root.render(inWindow(React.createElement(SettlingPane, { mode: 'token' }))));
    expect(await placeholderRows(host)).toEqual({ rows: 1, filled: true });
  });
});
