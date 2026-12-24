// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { PanelChange } from '../../../src/app/ringPanel/ringPanelModel';
import { RingSidebar } from '../../../src/app/ringPanel/RingSidebar';
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';
import type { TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Every card's art is read as a figure on nothing: the opening shows what lies behind it.
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  readArtSurface: async () => ({ surface: 'see-through', copy: new Blob(), masks: { size: { width: 1, height: 1 }, alpha: { width: 1, height: 1, alpha: new Uint8Array([0]) }, cut: null } }),
}));

const libraries: RingLibrary[] = [];
afterEach(() => {
  cleanup();
  for (const library of libraries.splice(0)) library.destroy();
});

const card = (id: string, fields: Partial<TokenPreview>): TokenPreview => ({
  id, name: id, tags: [], showRing: true, file: new File(['art'], `${id}.png`), previewUrl: `blob:${id}`,
  imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: false, ...fields,
});

/** The sidebar with `previews` selected, and what it asked to change. */
function sidebar(app: App, previews: readonly TokenPreview[], first = previews[0]): PanelChange[] {
  const asked: PanelChange[] = [];
  render(<TooltipProvider><RingSidebar app={app} previews={previews} first={first} isEditing={false} inert={false} focus={0} onChange={(change) => asked.push(change)} /></TooltipProvider>);
  return asked;
}

it('stays without a selection, greyed out: it says to select a token first and changes nothing', async () => {
  const { app } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  const asked = sidebar(app, [], card('Imp', { isSelected: false }));
  const rings = screen.getByRole('radiogroup', { name: 'Rings' });
  expect(rings.getAttribute('aria-disabled')).toBe('true');
  for (const ring of screen.getAllByRole('radio')) fireEvent.click(ring);
  for (const swatch of ['Default', 'Red', 'None', 'Plum vellum', 'Picture…']) fireEvent.click(screen.getByRole('button', { name: swatch }));
  expect(asked).toEqual([]);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(document.body);
  act(() => { screen.getByRole('radio', { name: 'Iron' }).focus(); });
  expect((await screen.findByRole('tooltip')).textContent).toContain('Select a token first');
  cleanup();
  // With one selected the same clicks count
  const changes = sidebar(app, [card('Imp', {})]);
  fireEvent.click(screen.getByRole('radio', { name: 'Oak' }));
  fireEvent.click(screen.getByRole('button', { name: 'Red' }));
  expect(changes).toEqual([{ ring: 'atlas:oak' }, { colour: '#e93147' }]);
});

it('tells each card\'s background by that card\'s own art, also while another card\'s small copy is still being made', async () => {
  const { app } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  // The first card is still being converted and chose None; the second shows the vellum that comes by itself.
  const previews = [card('Ghost', { previewUrl: '', isOptimizing: true, look: { background: null } }), card('Imp', {})];
  sidebar(app, previews);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(screen.getByRole('button', { name: 'None' }).getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('button', { name: 'Vellum in the art\'s colour' }).getAttribute('aria-pressed')).toBe('false');
});

it('marks the vellum that comes by itself once the cards\' art is read as showing it', async () => {
  const { app } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  sidebar(app, [card('Imp', {}), card('Wisp', {})]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(screen.getByRole('button', { name: 'Vellum in the art\'s colour' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'None' }).getAttribute('aria-pressed')).toBe('false');
});
