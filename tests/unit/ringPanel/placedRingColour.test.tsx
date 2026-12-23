// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ContextMenuEntry } from '../../../src/app/react/components/context-menu/AtlasContextMenu';
import { ringActions } from '../../../src/app/ringPanel/ringActions';
import { openMapRingPanel } from '../../../src/app/ringPanel/MapRingPanel';
import type { TokenActionHost } from '../../../src/app/selection/tokenActionList';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { installLookSource, lookSource } from '../../../src/app/tokenLooks/lookSource';
import { releasePortalHosts } from '../../../src/app/host/portalHost';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const ART = 'atlas-vtt/assets/orc.webp';
const RED = '#e93147';

let app: ReturnType<typeof createInMemoryApp>['app'];
let library: TokenAsset;
let restore: () => void;

beforeEach(async () => {
  ({ app } = createInMemoryApp({ files: { [ART]: 'ORC' } }));
  AssetService.resetInstance();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.createCollection('fen');
  library = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'fen', tags: [], look: { ring: 'atlas:oak', colour: RED } }) as TokenAsset;
  const none = (): (() => void) => () => undefined;
  restore = installLookSource(new TokenLookResolver({
    libraryTokens: () => assets.loadedTokenAssets(), onLibraryChange: (listener) => assets.onIndexChanged(listener),
    ring: shownBuiltInRing, onRingsChange: none, defaultRing: () => 'atlas:iron', onDefaultRingChange: none, vaultUrl: () => null,
  }));
});
afterEach(() => {
  act(() => { fireEvent.pointerDown(document.body); });
  cleanup();
  releasePortalHosts();
  restore();
});

/** A copy of the red orc on the map. */
function placedOrc(): { store: ViewAtlasStore; own: () => Token; menu: () => ContextMenuEntry[] } {
  const store = createViewAtlasStore(app, `placed-colour-${Math.random()}`);
  const token: Token = { id: 'p1', kind: 'token', imagePath: ART, assetId: library.id, x: 0, y: 0 };
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { p1: token } } });
  const own = (): Token => store.getState().objects.tokens.p1 as Token;
  const host = { store, app, isPlayerView: false, ringPanel: () => undefined } as unknown as TokenActionHost;
  const menu = (): ContextMenuEntry[] => {
    const ring = ringActions(host, own(), ['p1'], { x: 0, y: 0 }).find((action) => action.id === 'ring');
    return ring?.kind === 'choices' ? [...ring.choices] : [];
  };
  return { store, own, menu };
}

const item = (entries: ContextMenuEntry[], label: string): Extract<ContextMenuEntry, { type: 'item' }> => {
  const found = entries.find((entry) => entry.type === 'item' && entry.label === label);
  if (found?.type !== 'item') throw new Error(`no "${label}"`);
  return found;
};

it('ticks the colour a copy shows, its library token\'s included, and takes it off with Default', () => {
  const { own, menu } = placedOrc();
  expect(item(menu(), 'Default').checked).toBe(false);
  expect(item(menu(), 'Red').checked).toBe(true);
  act(() => { void item(menu(), 'Default').onClick(); });
  expect(lookSource.shownLook(own()).colour).toBeNull();
  expect(item(menu(), 'Default').checked).toBe(true);
  // A colour of its own replaces the stored none
  act(() => { void item(menu(), 'Blue').onClick(); });
  expect(lookSource.shownLook(own()).colour).toBe('#086ddd');
  expect(item(menu(), 'Blue').checked).toBe(true);
});

it('shows and sets the colour as the map\'s ring panel does', () => {
  const { store, own, menu } = placedOrc();
  act(() => { openMapRingPanel(app, store, ['p1'], { x: 10, y: 10 }); });
  const panel = within(document.querySelector<HTMLElement>('.atlas-ring-panel')!);
  act(() => { fireEvent.click(panel.getByRole('button', { name: 'Default' })); });
  const byPanel = own();
  act(() => { void item(menu(), 'Blue').onClick(); });
  act(() => { void item(menu(), 'Default').onClick(); });
  expect({ look: own().look, ringColor: own().ringColor }).toEqual({ look: byPanel.look, ringColor: byPanel.ringColor });
  expect(screen.getByRole('radiogroup', { name: 'Rings' })).toBeTruthy();
});
