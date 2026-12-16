// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { TokenCreator } from '../../src/app/packages/components/asset-manager/TokenCreator';
import { discardCreatorDrafts } from '../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubLayout } from '../mocks/jsdomLayout';

const converted = vi.hoisted(() => ({ image: { arrayBuffer: async () => new Uint8Array([1, 2]).buffer } as Blob, thumbnail: null, preview: null, sourcePreview: null }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: async () => converted, cropTokenImage: async () => converted, optimizeUpload: async () => converted }));
stubLayout({ width: 800, height: 600 });

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  URL.createObjectURL = vi.fn(() => 'blob:art');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  discardCreatorDrafts();
});

/** A vault whose index cannot be written, nor read back once a write of it failed, while `refusing` holds; Bear's art cannot be written. */
function vault() {
  const { app } = createInMemoryApp();
  app.workspace = { ...app.workspace, trigger: vi.fn() };
  const state = { refusing: false, refused: false };
  const { write, read } = app.vault.adapter;
  app.vault.adapter.write = vi.fn(async (path: string, data: string) => {
    if (!state.refusing || !path.endsWith('assets-metadata.json')) return write(path, data);
    state.refused = true;
    throw new Error('Disk full');
  });
  app.vault.adapter.read = vi.fn(async (path: string) => {
    if (state.refusing && state.refused && path.endsWith('assets-metadata.json')) throw new Error('Storage unavailable');
    return read(path);
  });
  const createBinary = app.vault.createBinary.bind(app.vault);
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => {
    if (path.includes('Bear')) throw new Error('Disk full');
    return createBinary(path, data);
  });
  return { app, state };
}

const createButton = (): HTMLButtonElement => screen.getByRole('button', { name: /Create.*↵/ });

it('offers no draft again whose save may have landed, and offers the others once the library tells which landed', async () => {
  const { app, state } = vault();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const open = (): ReturnType<typeof render> => render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} /></AtlasUIContext.Provider>);

  const first = open();
  fireEvent.change(first.container.querySelector('input[type=file]')!, { target: { files: ['Wolf', 'Bear'].map(name => new File(['art'], `${name}.png`, { type: 'image/png' })) } });
  await screen.findByDisplayValue('Bear');
  await waitFor(() => expect(createButton().disabled).toBe(false));
  state.refusing = true;
  fireEvent.click(createButton());
  await screen.findByText(/Could not verify whether the token was saved/);
  expect(createButton().disabled).toBe(true);
  first.unmount();
  state.refusing = false;

  open();
  const offeredAgain: string[] = [];
  await waitFor(() => {
    if (screen.queryByDisplayValue('Wolf') && !createButton().disabled) offeredAgain.push('Wolf');
    expect(screen.queryByDisplayValue('Wolf')).toBeNull();
    expect(screen.getByDisplayValue('Bear')).toBeTruthy();
  });
  expect(offeredAgain).toEqual([]);
  await waitFor(() => expect(createButton().disabled).toBe(false));
  fireEvent.click(createButton());
  await waitFor(() => expect(screen.queryByText('Creating…')).toBeNull());
  expect((await assets.getTokenAssets()).map(token => token.name)).toEqual(['Wolf']);
});
