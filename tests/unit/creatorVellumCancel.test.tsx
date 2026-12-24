// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProcessedImage } from '../../src/app/imageProcessing/imageProcessing';
import { discardCreatorDrafts } from '../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import type { EditTokenInput } from '../../src/app/packages/components/asset-manager/token-creator/types';
import { TokenCreator } from '../../src/app/packages/components/asset-manager/TokenCreator';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { disposeVellumPictures } from '../../src/app/ringPanel/vellum/disposeVellum';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubLayout } from '../mocks/jsdomLayout';

const convert = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: convert }));
const catalog = vi.hoisted(() => ({ assetService: { updateAsset: vi.fn(), addAssets: vi.fn() } }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/useAssetCatalog', () => ({
  useAssetCatalog: () => ({ assetService: catalog.assetService, collections: [{ id: 'default', name: 'Default' }] }),
}));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/useAssetTags', () => ({ useAssetTags: () => ({ tags: [], createTag: vi.fn(), isCreatingTag: false }) }));
// The image workers read every art as a figure on nothing and paint its vellum, each job waiting until the test ends:
// what a card that went still waited for shows in its signal.
const work = vi.hoisted(() => ({ signals: [] as { job: string; signal?: AbortSignal }[] }));
vi.mock('../../src/app/imageProcessing/imageProcessing', async (importOriginal) => {
  const hold = (job: string) => (_source: Blob, _size: unknown, ...rest: unknown[]) => {
    const options = rest.find((option): option is { signal?: AbortSignal } => typeof option === 'object' && option !== null && 'background' in option);
    work.signals.push({ job, signal: options?.signal });
    if (job === 'paint') return new Promise(() => undefined);
    const mask = { width: 1, height: 1, alpha: new Uint8Array([0]) };
    return Promise.resolve({ surface: 'see-through', copy: new Blob(), masks: { size: { width: 1, height: 1 }, alpha: mask, cut: null } });
  };
  return { ...await importOriginal<typeof import('../../src/app/imageProcessing/imageProcessing')>(), readArtSurface: hold('read'), renderVellumImage: hold('paint') };
});
stubLayout({ width: 800, height: 600 });

const converted = (): ProcessedImage => ({ image: new Blob(['token']), thumbnail: null, preview: null, sourcePreview: new Blob(['card']) });
const art = (name: string): File => new File(['art'], `${name}.png`, { type: 'image/png' });

beforeEach(() => {
  work.signals = [];
  convert.mockReset();
  convert.mockResolvedValue(converted());
  catalog.assetService.updateAsset.mockReset();
  catalog.assetService.addAssets.mockReset();
  let url = 0;
  URL.createObjectURL = vi.fn(() => `blob:${url++}`);
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  // Pictures load at once, so cards know their art's size and draw their look.
  vi.stubGlobal('Image', class {
    naturalWidth = 400;
    naturalHeight = 400;
    onload: (() => void) | null = null;
    set src(_url: string) { setTimeout(() => this.onload?.(), 0); }
  });
});
afterEach(() => {
  cleanup();
  discardCreatorDrafts();
  disposeVellumPictures();
  vi.unstubAllGlobals();
});

function setup() {
  const vault = createInMemoryApp({ files: { 'atlas-vtt/assets/imp.webp': 'imp' } });
  const writes = vi.spyOn(vault.app.vault, 'createBinary');
  function Creator({ editToken }: { editToken?: EditTokenInput }): React.JSX.Element {
    const [open, setOpen] = useState(true);
    return (
      <AtlasUIContext.Provider value={{ app: vault.app, view: null, pixiApp: null, renderer: null }}>
        <TokenCreator isOpen={open} onClose={() => setOpen(false)} selectedCollection="default" {...(editToken && { editToken })} />
      </AtlasUIContext.Provider>
    );
  }
  return { app: vault.app, writes, Creator };
}

const settle = (ms = 30): Promise<void> => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const stillWanted = (job: string): number => work.signals.filter((each) => each.job === job && each.signal?.aborted === false).length;

describe('Cancel in the creator', () => {
  it('drops the vellum its new cards were still making, and writes nothing', async () => {
    const { writes, Creator } = setup();
    const view = render(<Creator />);
    fireEvent.change(view.container.querySelector('input[type=file]')!, { target: { files: [art('Wolf'), art('Owl')] } });
    await waitFor(() => expect(stillWanted('paint')).toBe(2), { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await settle();
    expect(stillWanted('paint')).toBe(0);
    expect(writes).not.toHaveBeenCalled();
    expect(catalog.assetService.addAssets).not.toHaveBeenCalled();
  });

  it('leaves an edited token as it was after a vellum was chosen for it, and stops its painting', async () => {
    const { writes, Creator } = setup();
    const editToken: EditTokenInput = { id: 'imp', name: 'Imp', imageUrl: 'app://imp.webp', imagePath: 'atlas-vtt/assets/imp.webp', tags: [], showRing: true, look: { ring: 'atlas:iron' } };
    render(<Creator editToken={editToken} />);
    await waitFor(() => expect(document.querySelector('.atlas-token-card__look')).not.toBeNull(), { timeout: 3000 });
    // Only opened, it wears the ring it had and gets no vellum by itself.
    expect(work.signals).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /Ring of Imp/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Plum vellum' }));
    await waitFor(() => expect(stillWanted('paint')).toBeGreaterThan(0), { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(stillWanted('paint')).toBe(0);
    expect(writes).not.toHaveBeenCalled();
    expect(catalog.assetService.updateAsset).not.toHaveBeenCalled();
  });
});
