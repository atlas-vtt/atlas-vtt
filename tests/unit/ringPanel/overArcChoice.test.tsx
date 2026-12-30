// @vitest-environment jsdom
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { RingPanel } from '../../../src/app/ringPanel/RingPanel';
import { previewLookPatch } from '../../../src/app/ringPanel/creatorLook';
import { panelValueOf, type PanelChange } from '../../../src/app/ringPanel/ringPanelModel';
import { TokenPreviewCard } from '../../../src/app/packages/components/asset-manager/token-creator/TokenPreviewCard';
import type { TokenPreview, TokenPreviewPatch } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { portraitPictureUrl } from '../../../src/app/tokenLooks/portraitLook';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import { stubLayout } from '../../mocks/jsdomLayout';

stubLayout({ width: 800, height: 600 });
/** A picture that is there at once, so the card draws its token. */
class LoadedImage {
  naturalWidth = 100;
  naturalHeight = 100;
  onload: (() => void) | null = null;
  set src(_url: string) { queueMicrotask(() => this.onload?.()); }
}
beforeEach(() => { vi.stubGlobal('Image', LoadedImage); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const handle = (name: string): HTMLElement => screen.getByRole('slider', { name });
const wolf: TokenPreview = { id: 'wolf', name: 'Wolf', file: new File(['wolf'], 'Wolf.png'), previewUrl: 'blob:wolf', imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: false, look: { ring: 'atlas:oak' } };

it('brings out a card\'s handles by its own button, shows the token without them once they are set, and keeps the arc through Inside', async () => {
  const { app } = createInMemoryApp();
  let card = wolf;
  let ask = (_change: PanelChange): void => undefined;
  function Card(): React.JSX.Element {
    const [preview, setPreview] = useState(wolf);
    // The grid knows whose handles are out: one card's at a time.
    const [open, setOpen] = useState(false);
    card = preview;
    const change = (patch: TokenPreviewPatch): void => setPreview((now) => ({ ...now, ...patch }));
    ask = (asked) => change(previewLookPatch(card, asked));
    return <TokenPreviewCard preview={preview} mode="token" onChange={(_id, patch) => change(patch)} onToggleSelected={() => undefined} onRemove={() => undefined} stage={open ? 'open' : null} onHandles={(_id, next) => setOpen(next)} />;
  }
  render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TooltipProvider><Card /></TooltipProvider></AtlasUIContext.Provider>);
  await React.act(async () => { await Promise.resolve(); });
  const handles = (): number => screen.queryAllByRole('slider', { name: /the part over the ring/ }).length;
  const ghost = (): Element | null => document.querySelector('.atlas-token-card--arc');
  const press = (name: string): void => { fireEvent.click(screen.getByRole('button', { name })); };
  // Chosen in the sidebar, the art comes over the ring and the token shows as it will be
  React.act(() => ask({ over: true }));
  expect(card.look?.over).toEqual({ at: 0, width: 180 });
  expect(handles()).toBe(0);
  press('Set overflow area');
  expect(handles()).toBe(3);
  expect(ghost()).not.toBeNull();
  // One button brings them out and puts them away: it keeps its name and its picture, and says that it is on
  const pressed = screen.getByRole('button', { name: 'Set overflow area' });
  expect(pressed.getAttribute('aria-pressed')).toBe('true');
  expect(pressed.querySelector('.lucide-orbit')).not.toBeNull();
  fireEvent.keyDown(handle('Turn the part over the ring'), { key: 'ArrowRight' });
  fireEvent.keyDown(handle('End of the part over the ring'), { key: 'ArrowRight' });
  const set = { at: 7.5, width: 185 };
  expect(card.look?.over).toEqual(set);
  press('Set overflow area');
  expect(handles()).toBe(0);
  expect(ghost()).toBeNull();
  expect(card.look?.over).toEqual(set);

  // Inside puts the handles away for good; the card's button lets the art out again where it was
  press('Set overflow area');
  React.act(() => ask({ over: false }));
  expect(card.look).toEqual({ ring: 'atlas:oak' });
  expect(handles()).toBe(0);
  React.act(() => ask({ over: true }));
  expect(handles()).toBe(0);
  React.act(() => ask({ over: false }));
  press('Set overflow area');
  expect(card.look?.over).toEqual(set);
  expect(handles()).toBe(3);
  fireEvent.keyDown(handle('Turn the part over the ring'), { key: 'Escape' });
  expect(handles()).toBe(0);

  // Without a ring there is nothing to come over: the button stays and says why
  React.act(() => ask({ ring: null }));
  const button = screen.getByRole('button', { name: 'No ring selected' });
  expect(button.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button);
  expect(handles()).toBe(0);
});

it('chooses the arc in the panel where no card shows the token: one change on Save, none on Cancel', () => {
  const { app } = createInMemoryApp();
  const asked: PanelChange[] = [];
  const stored = { ring: 'atlas:oak', over: { at: 90, width: 60 } };
  const look = { shown: resolveShownLook({ look: stored }, null, 'atlas:iron', shownBuiltInRing), pictureUrl: portraitPictureUrl };
  const { rerender } = render(<TooltipProvider><RingPanel app={app} values={[panelValueOf(stored, true)]} look={look} art="wolf.webp" onChange={(change) => asked.push(change)} /></TooltipProvider>);
  const adjust = (): HTMLElement => screen.getByRole('button', { name: 'Set overflow area' });
  fireEvent.click(adjust());
  fireEvent.keyDown(handle('Turn the part over the ring'), { key: 'ArrowRight' });
  fireEvent.keyDown(handle('Turn the part over the ring'), { key: 'ArrowRight' });
  expect(asked).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(asked).toEqual([{ arc: { at: 100, width: 60 } }]);
  fireEvent.click(adjust());
  fireEvent.keyDown(handle('Turn the part over the ring'), { key: 'ArrowLeft' });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(asked).toHaveLength(1);
  // Art inside the ring has nothing to choose: the button stays, greyed out
  rerender(<TooltipProvider><RingPanel app={app} values={[panelValueOf({ ring: 'atlas:oak' }, true)]} look={look} art="wolf.webp" onChange={(change) => asked.push(change)} /></TooltipProvider>);
  expect(adjust().hasAttribute('disabled')).toBe(true);
});
