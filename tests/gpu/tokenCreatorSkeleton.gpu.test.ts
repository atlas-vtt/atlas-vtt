import '../setup/obsidianDom';
import '../../styles/main.scss';
import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PreviewGrid, PreviewGridSkeleton } from '../../src/app/packages/components/asset-manager/token-creator/PreviewGrid';
import type { CreatorMode, TokenPreview } from '../../src/app/packages/components/asset-manager/token-creator/types';

/** The Obsidian variables the creator's sizes come from, at their default values. */
const OBSIDIAN = `
  body { margin: 0; --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; --font-ui-medium: 15px; --font-medium: 500;
    --radius-s: 4px; --radius-m: 8px; --radius-l: 12px; --radius-xl: 16px; --font-interface: sans-serif; --line-height-tight: 1.3;
    --background-primary: #1e1e1e; --background-secondary: #262626; --text-normal: #dadada; --text-muted: #b3b3b3; --text-faint: #666; }
`;
/** A 2 × 2 px image, so the card's art loads without the network. */
const PIXEL = 'data:image/gif;base64,R0lGODlhAgACAIAAAP///wAAACH5BAAAAAAALAAAAAACAAIAAAIChFEAOw==';
/** Layout rounds to fractions of a pixel. */
const SLACK = 0.5;
const noop = (): void => undefined;

const wolf: TokenPreview = {
  id: 'wolf', name: 'Wolf', file: null, previewUrl: PIXEL, imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: false, isOptimizing: false, showRing: true,
};

function Previews({ mode }: { mode: CreatorMode }): React.JSX.Element {
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  return React.createElement('div', { ref: setPane, className: 'atlas-token-creator__previews' },
    React.createElement(PreviewGrid, { previews: [wolf], mode, scrollElement: pane, onChange: noop, onToggleSelected: noop, onRemove: noop }));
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
    flushSync(() => root.render(React.createElement('div', { className: 'atlas-token-creator__previews' }, React.createElement(PreviewGridSkeleton, { mode }))));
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

  it('fills the pane with rows of placeholders, and at least one', async () => {
    flushSync(() => root.render(React.createElement('div', { className: 'atlas-token-creator__previews' }, React.createElement(PreviewGridSkeleton, { mode: 'token' }))));
    await expect.poll(() => host.querySelectorAll('.atlas-token-creator__grid-skeleton .atlas-token-card').length).toBeGreaterThan(0);
    await nextFrame();
    const pane = host.querySelector<HTMLElement>('.atlas-token-creator__previews')!;
    const cards = Array.from(pane.querySelectorAll<HTMLElement>('.atlas-token-card'));
    // The grid stands inside the pane's padding.
    const bottom = pane.getBoundingClientRect().bottom - parseFloat(getComputedStyle(pane).paddingBottom);
    const tops = [...new Set(cards.map((card) => Math.round(card.getBoundingClientRect().top)))];

    expect(Math.max(...cards.map((card) => card.getBoundingClientRect().bottom))).toBeGreaterThanOrEqual(bottom);
    expect(Math.max(...tops)).toBeLessThan(bottom);
  });
});
