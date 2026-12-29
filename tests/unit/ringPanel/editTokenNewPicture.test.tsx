// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TokenCreator } from '../../../src/app/packages/components/asset-manager/TokenCreator';
import { discardCreatorDrafts } from '../../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import type { EditTokenInput } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { stubLayout } from '../../mocks/jsdomLayout';

const fake = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/useAssetCatalog', () => ({ useAssetCatalog: () => ({ assetService: {}, collections: [{ id: 'default', name: 'Default' }] }) }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/useAssetTags', () => ({ useAssetTags: () => ({ tags: [], createTag: vi.fn(), isCreatingTag: false }) }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews', () => ({ saveTokenPreviews: fake.save }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: async () => ({ image: new Blob(['art']), thumbnail: null, preview: null, sourcePreview: null }) }));
stubLayout({ width: 800, height: 600 });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  fake.save.mockReset();
  fake.save.mockResolvedValue(1);
});
afterEach(() => {
  cleanup();
  discardCreatorDrafts();
  document.body.replaceChildren();
});

/** An orc in the library that wears oak, red, on a dark background, with its whole art kept. */
const ORC: EditTokenInput = {
  id: 'existing', name: 'Orc', imageUrl: 'orc.webp', imagePath: 'atlas-vtt/assets/orc.webp', tags: [], showRing: true,
  look: { ring: 'atlas:oak', colour: '#e93147', background: { colour: '#222222' }, art: { picture: 'atlas-vtt/assets/orc-whole.webp', scale: 1, x: 0, y: 0 } },
};

function editOrc() {
  const { app } = createInMemoryApp();
  app.workspace = { trigger: vi.fn() };
  const onClose = vi.fn();
  const view = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={onClose} editTokens={[ORC]} /></AtlasUIContext.Provider>);
  return { ...view, onClose };
}

it('keeps the token\'s ring, colour and background, and its card, when Edit token gets a new picture', async () => {
  const { container } = editOrc();
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Oak' }).getAttribute('aria-checked')).toBe('true'));
  const replacement = new File(['art'], 'Replacement.png', { type: 'image/png' });
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [replacement] } });
  await waitFor(() => expect(container.querySelector('.atlas-token-card__pending')).toBeNull());
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Oak' }).getAttribute('aria-checked')).toBe('true'));
  fireEvent.click(screen.getByRole('button', { name: /Update/ }));
  await waitFor(() => expect(fake.save).toHaveBeenCalled());
  // The old whole art goes: the new picture is the art now.
  expect(fake.save.mock.lastCall![0].previews).toEqual([expect.objectContaining({
    id: 'existing', file: replacement, look: { ring: 'atlas:oak', colour: '#e93147', background: { colour: '#222222' } },
  })]);
});

it('leaves Enter typed in the search for rings alone, and lets Escape end the search before it closes the window', async () => {
  const { onClose } = editOrc();
  const search = screen.getByRole('searchbox', { name: 'Search rings' });
  act(() => { search.focus(); });
  fireEvent.keyDown(search, { key: 'Enter' });
  await act(async () => { await Promise.resolve(); });
  expect(fake.save).not.toHaveBeenCalled();
  fireEvent.change(search, { target: { value: 'oak' } });
  expect(screen.queryByRole('radio', { name: 'Stone' })).toBeNull();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(screen.getByRole('radio', { name: 'Stone' })).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('saves nothing over an opening being adjusted, whose keys are its own', async () => {
  const { app } = createInMemoryApp({ files: {
    'atlas-vtt/rings/ring_brass.json': JSON.stringify({ format: 1, id: 'ring_brass', name: 'Brass', picture: 'ring_brass.webp', opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2, colouring: 'recolour' }),
    'atlas-vtt/rings/ring_brass.webp': 'b',
  } });
  app.workspace = { trigger: vi.fn() };
  const library = RingLibrary.forApp(app);
  await library.load();
  const onClose = vi.fn();
  render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={onClose} editTokens={[ORC]} /></AtlasUIContext.Provider>);
  fireEvent.contextMenu(screen.getByRole('radio', { name: 'Brass' }));
  act(() => { fireEvent.click(screen.getByRole('menuitem', { name: 'Adjust opening' })); });
  const size = screen.getByRole('slider', { name: 'Size of the opening' });
  expect(document.activeElement).toBe(size);
  fireEvent.keyDown(size, { key: 'ArrowRight' });
  fireEvent.keyDown(size, { key: 'Enter', ctrlKey: true });
  await act(async () => { await Promise.resolve(); });
  expect(fake.save).not.toHaveBeenCalled();
  fireEvent.keyDown(size, { key: 'Escape' });
  expect(screen.getByRole('radiogroup', { name: 'Rings' })).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  library.destroy();
});

it('keeps the window open while a question a ring asked is answered', async () => {
  const { onClose } = editOrc();
  const question = document.body.appendChild(document.createElement('div'));
  question.className = 'atlas-text-dialog-backdrop';
  const field = question.appendChild(document.createElement('input'));
  field.focus();
  fireEvent.keyDown(field, { key: 'Escape' });
  fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
  await act(async () => { await Promise.resolve(); });
  expect(onClose).not.toHaveBeenCalled();
  expect(fake.save).not.toHaveBeenCalled();
});
