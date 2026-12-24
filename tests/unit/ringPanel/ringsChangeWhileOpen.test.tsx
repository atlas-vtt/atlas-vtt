// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { SettingsService } from '../../../src/app/services/SettingsService';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { installLookSource } from '../../../src/app/tokenLooks/lookSource';
import { openMapRingPanel } from '../../../src/app/ringPanel/MapRingPanel';
import { RingPanel } from '../../../src/app/ringPanel/RingPanel';
import { RingSidebar } from '../../../src/app/ringPanel/RingSidebar';
import { previewLookPatch } from '../../../src/app/ringPanel/creatorLook';
import { TokenRingRow } from '../../../src/app/appearance/TokenRingRow';
import { TokenPreviewCard } from '../../../src/app/packages/components/asset-manager/token-creator/TokenPreviewCard';
import { previewFromEdit } from '../../../src/app/packages/components/asset-manager/token-creator/previewItems';
import type { TokenPreview, TokenPreviewPatch } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import { releasePortalHosts } from '../../../src/app/host/portalHost';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { portraitPictureUrl } from '../../../src/app/tokenLooks/portraitLook';
import type { Token } from '../../../src/app/types';

const FOLDER = 'atlas-vtt/rings';
const BRASS = JSON.stringify({ format: 1, id: 'ring_brass', name: 'Brass', picture: 'ring_brass.webp', opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2, colouring: 'recolour' });

let app: ReturnType<typeof createInMemoryApp>['app'];
let library: RingLibrary;
let settings: SettingsService;
let restore: () => void;

beforeEach(async () => {
  ({ app } = createInMemoryApp({ files: { [`${FOLDER}/ring_brass.json`]: BRASS, [`${FOLDER}/ring_brass.webp`]: 'b', 'tokens/t.png': 'T' } }));
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  settings = new SettingsService(app);
  library = RingLibrary.forApp(app);
  await library.load();
  restore = installLookSource(new TokenLookResolver({
    libraryTokens: () => [], onLibraryChange: () => () => undefined,
    ring: (id) => library.get(id)?.shown ?? null, onRingsChange: (listener) => library.onChange(listener),
    defaultRing: () => settings.get('tokenRing'), onDefaultRingChange: (listener) => settings.onChange(listener),
    vaultUrl: () => null,
  }));
});
afterEach(() => {
  act(() => { fireEvent.pointerDown(document.body); });
  cleanup();
  releasePortalHosts();
  restore();
  library.destroy();
});

const tile = (name: string): HTMLElement => within(screen.getByRole('radiogroup', { name: 'Rings' })).getByRole('radio', { name });
const remove = (): Promise<void> => act(async () => { await library.remove('ring_brass'); });

describe('the map\'s ring panel', () => {
  function openFor(token: Partial<Token>): ReturnType<typeof createViewAtlasStore> {
    const store = createViewAtlasStore(app, `rings-change-${Math.random()}`);
    store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { t: { id: 't', kind: 'token', imagePath: 'tokens/t.png', x: 0, y: 0, ...token } } } });
    act(() => { openMapRingPanel(app, store, ['t'], { x: 10, y: 10 }); });
    return store;
  }

  it('marks the ring a token shows once the one it wore is deleted', async () => {
    openFor({ look: { ring: 'ring_brass' } });
    expect(tile('Brass').getAttribute('aria-checked')).toBe('true');
    await remove();
    expect(tile('Iron').getAttribute('aria-checked')).toBe('true');
  });

  it('closes when its token goes', () => {
    const store = openFor({});
    act(() => { store.setState({ objects: { ...store.getState().objects, tokens: {} } }); });
    expect(screen.queryByRole('radiogroup', { name: 'Rings' })).toBeNull();
    // Its own React root goes too, not only what it showed
    expect(document.querySelector('.atlas-ring-panel-root')).toBeNull();
  });
});

describe('the default ring in Appearance', () => {
  it('names the ring as it is renamed, and the one tokens show once it is deleted', async () => {
    settings.set('tokenRing', 'ring_brass');
    render(<TokenRingRow app={app} />);
    expect(screen.getByRole('button', { name: 'Default ring: Brass' })).toBeTruthy();
    await act(async () => {
      library.update('ring_brass', { name: 'Gold' });
      await library.flush();
    });
    expect(screen.getByRole('button', { name: 'Default ring: Gold' })).toBeTruthy();
    await remove();
    expect(screen.getByRole('button', { name: 'Default ring: Iron' })).toBeTruthy();
  });
});

describe('the ring panel', () => {
  const look = { shown: resolveShownLook({}, null, 'atlas:iron', shownBuiltInRing), pictureUrl: portraitPictureUrl };
  const panel = (): void => { render(<RingPanel app={app} values={[{ ring: undefined, colour: null, background: undefined, over: false }]} look={look} art={null} onChange={() => undefined} />); };

  it('lets a name typed for a ring that was deleted meanwhile go without an error', async () => {
    panel();
    fireEvent.contextMenu(tile('Brass'));
    act(() => { fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' })); });
    const field = screen.getByRole('textbox', { name: 'Rename' });
    fireEvent.change(field, { target: { value: 'Gold' } });
    await remove();
    expect(() => fireEvent.keyDown(field, { key: 'Enter' })).not.toThrow();
    expect(screen.queryByRole('textbox', { name: 'Rename' })).toBeNull();
  });

  it('lets an opening adjusted for a ring that was deleted meanwhile go without an error', async () => {
    panel();
    fireEvent.contextMenu(tile('Brass'));
    act(() => { fireEvent.click(screen.getByRole('menuitem', { name: 'Adjust opening' })); });
    await remove();
    expect(() => fireEvent.click(screen.getByRole('button', { name: 'Save' }))).not.toThrow();
    expect(screen.getByRole('radiogroup', { name: 'Rings' })).toBeTruthy();
  });
});

it('offers an edited token\'s art over the ring only while its card still draws its whole art', () => {
  URL.createObjectURL = vi.fn(() => 'blob:card');
  const edited = previewFromEdit({
    id: 'orc', name: 'Orc', imageUrl: 'app://orc', imagePath: 'tokens/t.png', tags: [], showRing: true,
    look: { ring: 'atlas:oak', art: { picture: 'tokens/t-whole.png', scale: 1, x: 0, y: 0 } }, wholeArtUrl: 'app://orc-whole',
  }, () => true);
  function Card(): React.JSX.Element {
    const [preview, setPreview] = useState<TokenPreview>(edited);
    const change = (patch: TokenPreviewPatch): void => setPreview((current) => ({ ...current, ...patch }));
    return (
      <>
        <TokenPreviewCard preview={preview} mode="token" onChange={(_id, patch) => change(patch)} onToggleSelected={() => undefined} onRemove={() => undefined} onShowRing={() => undefined} />
        <RingSidebar app={app} previews={[preview]} first={preview} isEditing inert={false} focus={0} onChange={(asked) => change(previewLookPatch(preview, asked))} />
      </>
    );
  }
  render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><Card /></AtlasUIContext.Provider>);
  fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Over the ring' }));
  expect(screen.getByRole('radio', { name: 'Over the ring' }).getAttribute('aria-checked')).toBe('false');
});
