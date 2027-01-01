// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TokenCreator } from '../../../src/app/packages/components/asset-manager/TokenCreator';
import { buildAssetContextMenuEntries, type AssetContextMenuDeps } from '../../../src/app/packages/components/asset-manager/contextMenus/assetContextMenu';
import { forgetUnsettledPreviews, keepUnsettledPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import type { EditTokenInput, TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import type { TokenAsset } from '../../../src/app/packages/components/asset-manager/types';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubLayout } from '../../mocks/jsdomLayout';

const fake = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/useAssetCatalog', () => ({ useAssetCatalog: () => ({ assetService: {}, collections: [{ id: 'default', name: 'Default' }] }) }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/useAssetTags', () => ({ useAssetTags: () => ({ tags: [], createTag: vi.fn(), isCreatingTag: false }) }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews', () => ({ saveTokenPreviews: fake.save }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: async () => ({ image: new Blob(['art']), thumbnail: null, preview: null, sourcePreview: null }) }));
stubLayout({ width: 800, height: 600 });

/** Pictures the creator asked for, which load when a test says so. */
let loading: HTMLImageElement[] = [];
beforeEach(() => {
  loading = [];
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  vi.stubGlobal('Image', class { naturalWidth = 400; naturalHeight = 200; src = ''; onload: (() => void) | null = null; onerror: (() => void) | null = null; constructor() { loading.push(this as unknown as HTMLImageElement); } });
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  fake.save.mockReset();
  fake.save.mockImplementation(async ({ previews }: { previews: TokenPreview[] }) => previews.length);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const whole = { picture: 'atlas-vtt/assets/pack-whole.webp', scale: 1.4, x: 0.1, y: 0 };
const token = (id: string, name: string): EditTokenInput => ({
  id, name, imageUrl: `${id}.webp`, imagePath: `atlas-vtt/assets/${id}.webp`, tags: [], showRing: true, look: { ring: 'atlas:iron', art: whole }, wholeArtUrl: 'app://pack-whole.webp',
});

function editPack(tokens = [token('orc', 'Orc'), token('ogre', 'Ogre'), token('imp', 'Imp')]) {
  const { app } = createInMemoryApp();
  app.workspace = { trigger: vi.fn() };
  return render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} editTokens={tokens} /></AtlasUIContext.Provider>);
}
const saved = async (): Promise<TokenPreview[]> => {
  act(() => { for (const image of loading.splice(0)) image.onload?.(new Event('load')); });
  fireEvent.click(screen.getByRole('button', { name: /Update/ }));
  await waitFor(() => expect(fake.save).toHaveBeenCalled());
  return fake.save.mock.lastCall![0].previews;
};

it('opens every selected token from the menu of one of them', () => {
  const pack = ['orc', 'ogre'].map((id): TokenAsset => ({ id, name: id, type: 'tokens', imageUrl: `${id}.webp`, folderId: null, modifiedAt: 0 }));
  const { app } = createInMemoryApp();
  app.workspace = { onLayoutReady: vi.fn() };
  const deps = { app, folders: [], transferTargets: [], selectedAssetIds: ['orc', 'ogre'], assets: pack, setEditingTokens: vi.fn(), setIsTokenCreatorOpen: vi.fn() } as unknown as AssetContextMenuDeps;
  const labelled = (selected: TokenAsset[], label: string) => buildAssetContextMenuEntries(pack[0]!, selected, deps).find((entry) => entry.type === 'item' && entry.label === label);
  const edit = labelled(pack, 'Edit 2 tokens');
  if (edit?.type === 'item') void edit.onClick?.();
  expect(deps.setEditingTokens).toHaveBeenCalledWith(pack);
  expect(deps.setIsTokenCreatorOpen).toHaveBeenCalledWith(true);
  expect(labelled([pack[0]!], 'Edit token')).toBeTruthy();
});

it('gives a ring to the selected tokens and leaves the others as they were', async () => {
  editPack();
  expect(screen.getByRole('heading', { name: 'Edit tokens' })).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Ogre' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Oak' }));
  expect((await saved()).map((card) => [card.id, card.look?.ring])).toEqual([['orc', 'atlas:oak'], ['ogre', 'atlas:iron'], ['imp', 'atlas:oak']]);
});

it('takes a new picture only while it is clear whose it is, and gives it to that token', async () => {
  const { container } = editPack();
  const replace = screen.getByRole('button', { name: 'Replace image' });
  expect(replace.getAttribute('aria-disabled')).toBe('true');
  const picture = new File(['art'], 'New.png', { type: 'image/png' });
  const drop = (): boolean => fireEvent.drop(container.querySelector('.atlas-token-creator__window')!, { dataTransfer: { types: ['Files'], files: [picture] } });
  drop();
  for (const name of ['Orc', 'Imp']) fireEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));
  expect(replace.getAttribute('aria-disabled')).toBeNull();
  drop();
  expect((await saved()).map((card) => [card.id, card.name, card.file, card.look])).toEqual([
    ['orc', 'Orc', null, { ring: 'atlas:iron', art: whole }], ['ogre', 'Ogre', picture, { ring: 'atlas:iron' }], ['imp', 'Imp', null, { ring: 'atlas:iron', art: whole }],
  ]);
});

it('offers no Remove, which would seem to delete tokens of the library', () => {
  editPack();
  expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
});

it('crops no card before its whole art is there, which a save would drop for the crop', async () => {
  editPack();
  const wholes = loading.filter((image) => image.src === 'app://pack-whole.webp');
  expect(wholes).toHaveLength(3);
  const zoomIn = (): void => { fireEvent.click(screen.getByRole('button', { name: 'Zoom in selected' })); };
  act(() => { wholes[0]!.onload?.(new Event('load')); });
  zoomIn();
  act(() => { for (const image of wholes.slice(1)) image.onload?.(new Event('load')); });
  const cards = await saved();
  expect(cards.map((card) => card.storedArt?.size)).toEqual(Array(3).fill({ width: 400, height: 200 }));
  const [orc, ogre, imp] = cards.map((card) => card.imageScale);
  expect(orc).toBeGreaterThan(ogre!);
  expect(imp).toBe(ogre);
});

it('keeps a token whose picture has no address yet, as a video before its first frame', async () => {
  const video: EditTokenInput = { id: 'fire', name: 'Fire', imageUrl: '', imagePath: 'atlas-vtt/assets/fire.webm', tags: [], showRing: true };
  editPack([token('orc', 'Orc'), video]);
  expect((await saved()).map((card) => card.id)).toEqual(['orc', 'fire']);
});

it('leaves the first frame of a video, which the library shows too, when it closes', () => {
  const { unmount } = editPack([{ ...token('fire', 'Fire'), imageUrl: 'blob:first-frame' }, token('orc', 'Orc')]);
  unmount();
  expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:first-frame');
});

it('takes no new picture while it saves', async () => {
  let end = (_saved: number): void => undefined;
  fake.save.mockImplementation(() => new Promise<number>((resolve) => { end = resolve; }));
  const { container } = editPack();
  for (const name of ['Orc', 'Imp']) fireEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));
  await saved();
  fireEvent.drop(container.querySelector('.atlas-token-creator__window')!, { dataTransfer: { types: ['Files'], files: [new File(['late'], 'late.png', { type: 'image/png' })] } });
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(container.querySelector('.atlas-token-card__pending')).toBeNull();
  await act(async () => { end(0); });
});

it('says how many were saved and keeps the others, whatever an earlier Create tokens left in doubt', async () => {
  keepUnsettledPreviews('token', [{ id: 'new', art: 'atlas-vtt/assets/new.webp' }]);
  fake.save.mockImplementation(async ({ onSaved }: { onSaved: (ids: string[]) => void }) => { onSaved(['orc', 'imp']); return 2; });
  editPack();
  await saved();
  expect(await screen.findByText(/Saved 2 of 3/)).toBeTruthy();
  expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-labelledby') && box.closest('.atlas-token-card')?.querySelector('input')?.value)).toEqual(['Ogre']);
  forgetUnsettledPreviews('token', ['new']);
});

it('waits with Update until every whole art is there, since a ring put on crops it', async () => {
  editPack();
  const update = (): HTMLButtonElement => screen.getByRole('button', { name: /Update/ });
  expect(update().disabled).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: 'Enter', ctrlKey: true });
  await act(async () => { await Promise.resolve(); });
  expect(fake.save).not.toHaveBeenCalled();
  act(() => { for (const image of loading) image.onload?.(new Event('load')); });
  expect(update().disabled).toBe(false);
});
