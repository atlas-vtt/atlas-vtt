// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { holdPicture, isHeld, releaseHeld } from '../../../src/app/ringPanel/heldPictures';
import { creatorDraft, discardCreatorDraft, discardCreatorDrafts } from '../../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import { useTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/useTokenPreviews';
import { useCreatorPlugins } from '../../../src/app/packages/components/asset-manager/token-creator/useCreatorPlugins';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: async () => ({ image: new Blob(['art']), thumbnail: null, preview: null, sourcePreview: null }) }));

let addresses = 0;
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => `blob:held-${++addresses}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  discardCreatorDrafts();
});

const picture = (): File => new File(['bg'], 'bg.png', { type: 'image/png' });
const settle = (): Promise<void> => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

it('lets go of a picture chosen in a ring panel once nothing that owns a look names it', () => {
  const address = holdPicture(picture());
  expect(isHeld(address)).toBe(true);
  releaseHeld();
  expect(isHeld(address)).toBe(false);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(address);
});

it('keeps a background a card of Create tokens holds while its draft is kept, and lets it go with the draft', async () => {
  const { app } = createInMemoryApp();
  const view = renderHook(() => {
    const previews = useTokenPreviews('token', true);
    useCreatorPlugins({ app, mode: 'token', previews, editToken: null, createTag: async (name) => name, takesCards: false, onCollection: () => undefined });
    return previews;
  });
  act(() => view.result.current.addFiles([new File(['art'], 'Imp.png', { type: 'image/png' })]));
  const background = holdPicture(picture());
  act(() => view.result.current.changeSelectedLooks({ background: { picture: background } }));
  // Another background the GM picked and then replaced: no card names it any more
  const replaced = holdPicture(picture());
  view.unmount();
  await settle();
  expect(creatorDraft('token')?.previews).toHaveLength(1);
  expect(isHeld(background)).toBe(true);
  expect(isHeld(replaced)).toBe(false);
  // Another owner that goes (an Edit token dialog) leaves the draft's picture alone
  releaseHeld();
  expect(isHeld(background)).toBe(true);
  discardCreatorDraft('token');
  expect(isHeld(background)).toBe(false);
});
