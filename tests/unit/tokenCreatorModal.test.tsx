// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { TokenCreatorModal } from '../../src/app/packages/components/asset-manager/token-creator/TokenCreatorModal';
import { discardCreatorDrafts } from '../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubLayout } from '../mocks/jsdomLayout';

const fake = vi.hoisted(() => ({ save: vi.fn(async () => 0) }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews', () => ({ saveTokenPreviews: fake.save }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: async () => ({ image: new Blob(['art']), thumbnail: null, preview: null, sourcePreview: null }) }));
stubLayout({ width: 800, height: 600 });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  AssetService.resetInstance();
});
afterEach(() => {
  cleanup();
  discardCreatorDrafts();
});

it('leaves Escape to the open tags and Ctrl+Enter to the creator, and closes on Escape once the tags are away', async () => {
  const { app } = createInMemoryApp();
  app.workspace = { trigger: vi.fn(), onLayoutReady: vi.fn() };
  const modal = new TokenCreatorModal(app as unknown as App);
  const close = vi.spyOn(modal, 'close');
  modal.modalEl.append(modal.contentEl);
  document.body.append(modal.modalEl);
  act(() => modal.onOpen());
  // Obsidian's keymap asks the modal's scope before any listener of the page.
  const escape = (): unknown => (modal.scope as unknown as { handleKey: (event: KeyboardEvent) => unknown }).handleKey(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

  fireEvent.click(await screen.findByRole('button', { name: 'Back to previews' }));
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [new File(['art'], 'Wolf.png', { type: 'image/png' })] } });
  await screen.findByDisplayValue('Wolf');
  const field = screen.getByRole('button', { name: 'Add tags' });
  await waitFor(() => expect(field.hasAttribute('disabled')).toBe(false));
  const openTags = async (): Promise<HTMLElement> => {
    fireEvent.keyDown(field, { key: 'Enter' });
    return screen.findByRole('combobox', { name: 'Search or create tags' });
  };
  const tagsGone = (): Promise<void> => waitFor(() => expect(screen.queryByRole('combobox', { name: 'Search or create tags' })).toBeNull());

  const search = await openTags();
  escape();
  expect(close).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: 'Escape' });
  await tagsGone();

  // Ctrl+Enter creates with the tags open too, though they stand outside the creator's window.
  fireEvent.keyDown(await openTags(), { key: 'Enter', ctrlKey: true });
  await waitFor(() => expect(fake.save).toHaveBeenCalledTimes(1));
  await tagsGone();

  escape();
  expect(close).toHaveBeenCalledTimes(1);
  act(() => modal.onClose());
  modal.modalEl.remove();
});
