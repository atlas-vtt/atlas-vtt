// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { TokenCreator } from '../../src/app/packages/components/asset-manager/TokenCreator';
import { discardCreatorDrafts, hasUnsettledPreviews, keepUnsettledPreviews, settleCreatorDraft } from '../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import { standingsOf } from '../../src/app/packages/components/asset-manager/token-creator/draftStanding';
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

const UNCERTAIN = /Could not verify whether the token was saved/;

/**
 * A vault whose index cannot be written, nor read back once a write of it failed, while `refusing` holds;
 * Bear's art cannot be written. With `listed: false` Obsidian has not listed the vault yet, so the first
 * vault check, which reads the library's record files, waits for `listVault`. While `unreadable` holds,
 * asking whether a token's record file is in the vault fails.
 */
function vault({ listed = true } = {}) {
  const { app } = createInMemoryApp();
  const waitingForList: (() => void)[] = [];
  app.workspace = {
    ...app.workspace,
    trigger: vi.fn(),
    layoutReady: listed,
    onLayoutReady: vi.fn((ready: () => void) => { if (listed) ready(); else waitingForList.push(ready); }),
  };
  const state = { refusing: false, refused: false, unreadable: false };
  const { write, read, exists } = app.vault.adapter;
  app.vault.adapter.exists = vi.fn(async (path: string) => {
    if (state.unreadable && /\/tokens\/[^/]+\.json$/.test(path)) throw new Error('I/O error');
    return exists(path);
  });
  app.vault.adapter.write = vi.fn(async (path: string, data: string) => {
    if (!state.refusing || !path.includes('assets-metadata.json')) return write(path, data);
    state.refused = true;
    throw new Error('Disk full');
  });
  app.vault.adapter.read = vi.fn(async (path: string) => {
    if (state.refusing && state.refused && path.includes('assets-metadata.json')) throw new Error('Storage unavailable');
    return read(path);
  });
  const createBinary = app.vault.createBinary.bind(app.vault);
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => {
    if (path.includes('Bear')) throw new Error('Disk full');
    return createBinary(path, data);
  });
  const onClose = vi.fn();
  const open = (selectedCollection?: string): ReturnType<typeof render> => render(
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={onClose} {...(selectedCollection && { selectedCollection })} /></AtlasUIContext.Provider>,
  );
  return { app, state, open, onClose, listVault: () => waitingForList.splice(0).forEach(ready => ready()) };
}

const createButton = (): HTMLButtonElement => screen.getByRole('button', { name: /Create.*↵/ });
const footer = (view: ReturnType<typeof render>): string => view.container.querySelector('.atlas-token-creator__footer')!.textContent ?? '';
const loading = (view: ReturnType<typeof render>): boolean => view.container.querySelector('.atlas-token-creator__previews .atlas-skeleton') !== null;
const cardOf = (name: string): HTMLElement => screen.getByDisplayValue(name).closest<HTMLElement>('.atlas-token-card')!;

/** Wolf and Bear in a creator whose save Wolf's registration leaves uncertain; Bear's art is never written. */
async function saveUncertainly(setup: ReturnType<typeof vault>, names = ['Wolf', 'Bear']): Promise<ReturnType<typeof render>> {
  const view = setup.open();
  fireEvent.change(view.container.querySelector('input[type=file]')!, { target: { files: names.map(name => new File(['art'], `${name}.png`, { type: 'image/png' })) } });
  await screen.findByDisplayValue(names.at(-1)!);
  await waitFor(() => expect(createButton().disabled).toBe(false));
  setup.state.refusing = true;
  fireEvent.click(createButton());
  await waitFor(() => expect(screen.queryByText('Creating…')).toBeNull());
  return view;
}

/** What a creator shows once nothing of it is loading any more. */
async function settled(view: ReturnType<typeof render>) {
  await waitFor(() => expect(loading(view)).toBe(false));
  await new Promise(resolve => setTimeout(resolve, 50));
  return {
    listed: ['Wolf', 'Bear'].filter(name => screen.queryByDisplayValue(name)),
    createOff: createButton().disabled,
    saysWhy: UNCERTAIN.test(footer(view)),
  };
}

describe('a save that could not tell whether it registered its drafts', () => {
  it('ends as a save that stored them all once every draft turns out stored: the library is refreshed and the creator closes', async () => {
    const setup = vault();
    await AssetService.getInstance(setup.app).initialize();
    await saveUncertainly(setup, ['Wolf']);
    await waitFor(() => expect(setup.onClose).toHaveBeenCalled());
    expect(setup.app.workspace.trigger).toHaveBeenCalledWith('atlas-vtt:refresh-assets');
  });

  it('stays open with the drafts not stored, and refreshes the library for those that turn out stored', async () => {
    const setup = vault();
    await AssetService.getInstance(setup.app).initialize();
    const view = await saveUncertainly(setup);
    expect(await settled(view)).toEqual({ listed: ['Bear'], createOff: false, saysWhy: false });
    expect(setup.app.workspace.trigger).toHaveBeenCalledWith('atlas-vtt:refresh-assets');
    expect(setup.onClose).not.toHaveBeenCalled();
  });

  it('says nothing of a part saved once the GM removed the draft that was still in doubt', async () => {
    const setup = vault();
    const assets = AssetService.getInstance(setup.app);
    await assets.initialize();
    const { exists } = setup.app.vault.adapter;
    setup.app.vault.adapter.exists = vi.fn(async (path: string) => {
      const fox = (await assets.getTokenAssets()).find(token => token.name === 'Fox');
      if (fox && path.endsWith(`/tokens/${fox.id}.json`)) throw new Error('I/O error');
      return exists(path);
    });
    const view = await saveUncertainly(setup, ['Wolf', 'Fox']);
    await waitFor(() => expect(footer(view)).toMatch(UNCERTAIN));
    expect(screen.queryByDisplayValue('Wolf')).toBeNull();

    fireEvent.click(cardOf('Fox').querySelector('.atlas-token-card__remove')!);

    await waitFor(() => expect(footer(view)).not.toMatch(UNCERTAIN));
    expect(footer(view)).not.toMatch(/Saved 1 of 2/);
  });
});

describe('a draft of a save that could not tell whether it registered it', () => {
  it('leaves, in the creator that saved it and in one opened after it, once its record file is in the vault', async () => {
    const setup = vault();
    const assets = AssetService.getInstance(setup.app);
    await assets.initialize();

    const first = await saveUncertainly(setup);
    expect(await settled(first)).toEqual({ listed: ['Bear'], createOff: false, saysWhy: false });
    first.unmount();

    expect(await settled(setup.open())).toEqual({ listed: ['Bear'], createOff: false, saysWhy: false });

    setup.state.refusing = false;
    Reflect.set(AssetService, 'instance', null);
    const restarted = AssetService.getInstance(setup.app);
    await restarted.initialize();
    expect((await restarted.getTokenAssets()).map(token => token.name)).toEqual(['Wolf']);
  });

  it('stays listed with Create off, saying why, while only memory holds its record, and leaves once a save stored it', async () => {
    const setup = vault({ listed: false });
    const assets = AssetService.getInstance(setup.app);
    await assets.initialize();

    const first = await saveUncertainly(setup);
    expect(await settled(first)).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });
    first.rerender(<AtlasUIContext.Provider value={{ app: setup.app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} selectedCollection="Dungeons" /></AtlasUIContext.Provider>);
    expect(await settled(first)).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });
    first.unmount();

    const again = setup.open();
    expect(await settled(again)).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });
    again.unmount();

    setup.state.refusing = false;
    setup.listVault();
    await assets.vaultChecked();
    expect(await settled(setup.open())).toEqual({ listed: ['Bear'], createOff: false, saysWhy: false });
  });

  it('is a draft like any other once no record names its art', async () => {
    const setup = vault({ listed: false });
    await AssetService.getInstance(setup.app).initialize();
    (await saveUncertainly(setup)).unmount();

    // The library is read again from the vault, where nothing of Wolf's record landed.
    setup.state.refusing = false;
    Reflect.set(AssetService, 'instance', null);
    expect(await settled(setup.open())).toEqual({ listed: ['Wolf', 'Bear'], createOff: false, saysWhy: false });
  });

  it.each<[string, () => void]>([
    ['its card', () => fireEvent.click(cardOf('Wolf').querySelector('.atlas-token-card__remove')!)],
    ['the rail', () => {
      for (const name of ['Wolf', 'Bear']) {
        const check = cardOf(name).querySelector('[role=checkbox]')!;
        if ((check.getAttribute('aria-checked') === 'true') !== (name === 'Wolf')) fireEvent.click(check);
      }
      fireEvent.click(document.querySelector('.atlas-token-creator__danger')!);
    }],
  ])('holds Create back no more once the GM removed it by %s', async (_way, removeWolf) => {
    const setup = vault({ listed: false });
    await AssetService.getInstance(setup.app).initialize();
    const first = await saveUncertainly(setup);
    expect(await settled(first)).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });

    removeWolf();
    expect(await settled(first)).toEqual({ listed: ['Bear'], createOff: false, saysWhy: false });
    first.unmount();

    expect(await settled(setup.open())).toEqual({ listed: ['Bear'], createOff: false, saysWhy: false });
  });

  it('stays listed with Create off, saying why, while the library\'s folder is away', async () => {
    const setup = vault({ listed: false });
    const assets = AssetService.getInstance(setup.app);
    await assets.initialize();
    (await saveUncertainly(setup)).unmount();

    // A sync tool took the library's folder; the index lets go of what it held.
    setup.state.refusing = false;
    await setup.app.vault.adapter.rmdir('atlas-vtt/collections', true);
    await assets.refreshMetadata();
    expect(await settled(setup.open())).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });
  });

  it('stays listed with Create off, saying why, while a record file names it that the index does not', async () => {
    const setup = vault({ listed: false });
    const assets = AssetService.getInstance(setup.app);
    await assets.initialize();
    (await saveUncertainly(setup)).unmount();
    // The vault check writes Wolf's record file as it ends; the index it saves then is refused.
    setup.listVault();
    await assets.vaultChecked();

    // Atlas starts again before Obsidian lists the vault, with an index that never named Wolf.
    setup.state.refusing = false;
    Reflect.set(AssetService, 'instance', null);
    expect(await settled(setup.open())).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });
  });

  it('stays listed with Create off, saying why, when asking whether its record file is there fails', async () => {
    const setup = vault({ listed: false });
    await AssetService.getInstance(setup.app).initialize();
    (await saveUncertainly(setup)).unmount();

    setup.state.unreadable = true;
    expect(await settled(setup.open())).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });
  });

  it('keeps Create off, saying why, in the creator that saved it when asking whether its record file is there fails', async () => {
    const setup = vault({ listed: false });
    await AssetService.getInstance(setup.app).initialize();
    setup.state.unreadable = true;
    expect(await settled(await saveUncertainly(setup))).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });
  });

  it('stays listed with Create off, saying why, when the library cannot be read', async () => {
    const setup = vault({ listed: false });
    await AssetService.getInstance(setup.app).initialize();
    (await saveUncertainly(setup)).unmount();

    // Atlas starts its library anew, and can neither read its index nor write one.
    Reflect.set(AssetService, 'instance', null);
    expect(await settled(setup.open())).toEqual({ listed: ['Wolf', 'Bear'], createOff: true, saysWhy: true });
  });
});

it('leaves a preview not known yet while the cache on disk names its art and the index in memory does not', async () => {
  const setup = vault();
  const stale = AssetService.getInstance(setup.app);
  await stale.initialize();
  // Another Atlas on this vault saves its index after this one read it.
  Reflect.set(AssetService, 'instance', null);
  const other = AssetService.getInstance(setup.app);
  await other.initialize();
  await other.addAssets([{ type: 'token', name: 'Wolf', imagePath: 'atlas-vtt/assets/Wolf.webp', collection: AssetService.defaultCollectionId(), tags: [] }]);

  const wolf = { id: 'wolf', art: 'atlas-vtt/assets/Wolf.webp' };
  expect(await standingsOf(setup.app, stale, [wolf])).toEqual(new Map([[wolf, 'unknown']]));
});

it('keeps unsettled a preview that a save added while the library was asked about the others', async () => {
  keepUnsettledPreviews('token', [{ id: 'wolf', art: 'atlas-vtt/assets/Wolf.webp' }]);
  let answer = (): void => undefined;
  const settling = settleCreatorDraft('token', (waiting) => new Promise(resolve => { answer = () => resolve(new Map(waiting.map(preview => [preview, 'unregistered']))); }), vi.fn());
  keepUnsettledPreviews('token', [{ id: 'bear', art: 'atlas-vtt/assets/Bear.webp' }]);
  answer();
  await settling;
  expect(hasUnsettledPreviews('token')).toBe(true);
});
