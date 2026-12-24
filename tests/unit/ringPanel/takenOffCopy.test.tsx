// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openEditTokenModal } from '../../../src/app/pixi/token-renderer/EditTokenModal';
import { openMapRingPanel } from '../../../src/app/ringPanel/MapRingPanel';
import { previewLookPatch } from '../../../src/app/ringPanel/creatorLook';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import { ownRing } from '../../helpers/lookFixtures';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { getHistoryStore } from '../../../src/app/stores/history';
import { releasePortalHosts } from '../../../src/app/host/portalHost';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { installLookSource, lookSource } from '../../../src/app/tokenLooks/lookSource';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import type { ShownLook } from '../../../src/app/tokenLooks/shownLook';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const ART = 'atlas-vtt/assets/orc.webp';
const WHOLE = 'atlas-vtt/assets/orc-whole.webp';
/** A library token that sets every field the panel shows: copies take each one off and get it back. */
const LIBRARY_LOOK: TokenLook = {
  ring: 'atlas:oak', colour: '#e93147', background: { gradient: ['#6f5a86', '#2b2338'] }, over: 'top',
  art: { picture: WHOLE, scale: 1.2, x: 0, y: 0 },
};

let app: ReturnType<typeof createInMemoryApp>['app'];
let library: TokenAsset;
let restore: () => void;

beforeEach(async () => {
  ({ app } = createInMemoryApp({ files: { [ART]: 'ORC', [WHOLE]: 'WHOLE' } }));
  AssetService.resetInstance();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.createCollection('fen');
  library = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'fen', tags: [], look: LIBRARY_LOOK }) as TokenAsset;
  const none = (): (() => void) => () => undefined;
  restore = installLookSource(new TokenLookResolver({
    libraryTokens: () => assets.loadedTokenAssets(),
    onLibraryChange: (listener) => assets.onIndexChanged(listener),
    ring: shownBuiltInRing,
    onRingsChange: none,
    defaultRing: () => 'atlas:iron',
    onDefaultRingChange: none,
    vaultUrl: () => null,
  }));
});

afterEach(() => {
  const cancel = screen.queryByRole('button', { name: 'Cancel' });
  if (cancel) act(() => { cancel.click(); });
  // A map's ring panel closes on a press outside it; left open, it follows the next test's looks.
  act(() => { fireEvent.pointerDown(document.body); });
  cleanup();
  releasePortalHosts();
  document.body.replaceChildren();
  restore();
});

function placed(fields: Partial<Token> = {}): { store: ViewAtlasStore; own: () => Token; shown: () => ShownLook; steps: () => number } {
  const store = createViewAtlasStore(app, `taken-off-${Math.random()}`);
  const token: Token = { id: 't', kind: 'token', imagePath: ART, assetId: library.id, x: 0, y: 0, ...fields };
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { t: token } } });
  const own = (): Token => store.getState().objects.tokens.t as Token;
  return { store, own, shown: () => lookSource.shownLook(own()), steps: () => getHistoryStore(store)!.getState().pastStates.length };
}

const press = (name: string): void => act(() => { fireEvent.click(screen.getByRole('button', { name })); });
/** A control of the open ring panel. */
const inPanel = (role: 'button' | 'radio', name: string): void => act(() => { fireEvent.click(within(document.querySelector<HTMLElement>('.atlas-ring-panel')!).getByRole(role, { name })); });
const openPanel = (store: ViewAtlasStore): void => act(() => { openMapRingPanel(app, store, ['t'], { x: 10, y: 10 }); });

describe('a copy on the map takes off what its library token sets', () => {
  it('shows the library token\'s look until something is changed on it', () => {
    const { shown } = placed();
    expect(shown()).toMatchObject({ ring: { id: 'atlas:oak' }, colour: '#e93147', background: { kind: 'gradient' }, over: { kind: 'arc', arc: { at: 0, width: 180 } } });
  });

  it('keeps the background off, though its library token and its ring would bring one', () => {
    const { store, own, shown } = placed();
    openPanel(store);
    inPanel('button', 'None');
    expect(own().look).toEqual({ background: null });
    expect(shown().background).toBeNull();
  });

  it('keeps the colour off, though its library token has one', () => {
    const { store, own, shown } = placed({ ringColor: '#086ddd' });
    openPanel(store);
    inPanel('button', 'Default');
    expect(own().ringColor).toBeUndefined();
    expect(shown().colour).toBeNull();
    // A colour of its own again replaces the stored none
    inPanel('button', 'Green');
    expect(own()).toMatchObject({ ringColor: '#08b94e' });
    expect(own().look?.colour).toBeUndefined();
    expect(shown().colour).toBe('#08b94e');
  });

  it('keeps its art inside the ring, though its library token\'s rises over it', () => {
    const { store, own, shown } = placed();
    openPanel(store);
    inPanel('radio', 'Inside');
    expect(own().look).toEqual({ over: null });
    expect(shown().over).toBeNull();
    expect(shown().ring?.id).toBe('atlas:oak');
  });

  it('wears no ring, though its library token wears one', () => {
    const { store, own, shown } = placed();
    openPanel(store);
    inPanel('radio', 'No ring');
    expect(own()).toMatchObject({ look: { ring: null }, showRing: false });
    expect(shown().ring).toBeNull();
  });

  it('stores nothing where the panel was opened and closed without a click', () => {
    const { store, own, steps } = placed({ look: { ring: 'atlas:wood' }, ringColor: '#086ddd' });
    const before = own();
    const stepsBefore = steps();
    openPanel(store);
    expect(screen.getByRole('radiogroup', { name: 'Rings' })).toBeTruthy();
    act(() => { fireEvent.pointerDown(document.body); });
    expect(screen.queryByRole('radiogroup', { name: 'Rings' })).toBeNull();
    expect(own()).toBe(before);
    expect(steps()).toBe(stepsBefore);
  });
});

describe('a copy\'s Edit token dialog', () => {
  const open = (fields: Partial<Token>): ReturnType<typeof placed> => {
    const copy = placed(fields);
    act(() => { openEditTokenModal(copy.own(), copy.store, app, []); });
    return copy;
  };
  const save = (): void => press('Save');

  it('takes everything off in the panel and saves it', () => {
    const { own, shown } = open({});
    press('Ring: Oak');
    inPanel('button', 'None');
    inPanel('button', 'Default');
    inPanel('radio', 'Inside');
    save();
    expect(own().look).toEqual({ background: null, colour: '#ffffff', over: null });
    expect(shown()).toMatchObject({ ring: { id: 'atlas:oak' }, colour: null, background: null, over: null });
  });

  it('brings every field the library token sets back with "Library token\'s look"', () => {
    const { own, shown } = open({ look: { ring: null, colour: '#ffffff', background: null, over: null }, showRing: false });
    expect(shown()).toMatchObject({ ring: null, colour: null, background: null, over: null });
    press('Library token\'s look');
    save();
    expect(own().look).toBeUndefined();
    expect(shown()).toMatchObject({ ring: { id: 'atlas:oak' }, colour: '#e93147', background: { kind: 'gradient' }, over: { kind: 'arc', arc: { at: 0, width: 180 } } });
  });

  it('stores nothing where the panel was opened and closed without a click', () => {
    const { own, steps } = open({ look: { ring: 'atlas:wood' } });
    const before = own();
    const stepsBefore = steps();
    press('Ring: Walnut');
    act(() => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }); });
    save();
    expect(own()).toBe(before);
    expect(steps()).toBe(stepsBefore);
  });
});

describe('a token in the creator', () => {
  it('stores "None" as its background, so a ring that brings one shows none', () => {
    const bringing = ownRing('atlas-vtt/rings/leaf.webp', { id: 'leaf', background: { kind: 'vault', path: 'atlas-vtt/rings/leaf-back.webp' } });
    const ringOf = (id: string) => (id === 'leaf' ? bringing : null);
    const card = { look: { ring: 'leaf' }, showRing: true };
    expect(resolveShownLook(card, null, null, ringOf).background).toEqual({ kind: 'picture', picture: bringing.background });
    const patch = previewLookPatch(card, { background: null });
    expect(patch.look).toEqual({ ring: 'leaf', background: null });
    expect(resolveShownLook({ ...card, ...patch }, null, null, ringOf).background).toBeNull();
  });
});
