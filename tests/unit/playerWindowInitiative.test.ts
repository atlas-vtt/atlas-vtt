// @vitest-environment jsdom
import type { App } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { turnBannerScaleFor } from '../../src/app/initiative/banner/turnBannerElement';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { ViewAtlasState } from '../../src/app/storeFactory';
import type { TokenEntity } from '../../src/app/types';
import { createDefaultInitiativeState, type InitiativeEntry } from '../../src/app/types/initiativeTypes';
import type { InitiativeRules } from '../../src/app/types/initiativeRulesTypes';
import type { PlayerFrameSource } from '../../src/app/services/PlayerFrameMirror';
import { PlayerWindowService } from '../../src/app/services/PlayerWindowService';
import { AssetService } from '../../src/app/services/AssetService';
import type { CollectionSettings } from '../../src/app/types/collectionSettingsTypes';
import { SettingsService } from '../../src/app/services/SettingsService';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { attachFakePlayerWindow } from '../mocks/playerPopout';
import { memoryPluginData } from '../mocks/pluginData';

const collection = vi.hoisted(() => ({ hpVisibleToPlayers: false }));
vi.mock('../../src/app/resources/collectionResources', () => ({
  mapResources: () => [{ key: 'hp', name: 'HP', field: 'hp', direction: 'drains', color: '#22c55e', defeatedWhenSpent: true, visibleToPlayers: collection.hpVisibleToPlayers }],
}));
const scrolls = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('../../src/app/utils/scrollWithin', () => ({ scrollWithin: (...args: unknown[]) => { scrolls.calls.push(args); } }));
const TURN_ORDER: InitiativeRules = { mode: 'turn-order', roll: '1d20', firstSide: 'players' };
const initiativeRules = vi.hoisted(() => ({ value: undefined as InitiativeRules | undefined }));
afterEach(() => { PlayerWindowService.getInstance()?.destroy(); vi.useRealTimers(); vi.restoreAllMocks(); collection.hpVisibleToPlayers = false; initiativeRules.value = undefined; scrolls.calls.length = 0; });

/** The map the scenes show, in a collection that plays by `initiativeRules` (`playByTestRules`). */
const MAP = 'atlas-vtt/collections/table/Cave.atlasmap';

/** The map's collection plays by the initiative rules a test sets, else in turn order. */
function playByTestRules(app: App): void {
  const assets = AssetService.getInstance(app);
  vi.spyOn(assets, 'getCollectionForMap').mockReturnValue('table');
  vi.spyOn(assets, 'getCollectionSettings').mockImplementation(() => ({ conditions: [], initiative: initiativeRules.value ?? TURN_ORDER }) as CollectionSettings);
}

/** The map shows every nameplate, so the player view's switch alone decides. */
const MAP_NAMES = { showNameplates: true, hiddenResources: [], showInstanceBadges: false, tokenRingSize: 1 };

function scene(name = 'Hero', initiativeTrackerOpen = true): StoreApi<ViewAtlasState> {
  const token: TokenEntity = { id: 'hero', kind: 'character', name, x: 0, y: 0, imagePath: '', resources: { hp: { current: 8, max: 10 } } };
  const entry: InitiativeEntry = {
    id: 'entry', tokenId: token.id, name, initiative: 18, initiativeModifier: 2,
    imagePath: '', isActive: true, isNPC: false, order: 0,
  };
  return createStore(() => ({
    initiative: { ...createDefaultInitiativeState(), entries: [entry], isActive: true, round: 1 },
    objects: { tokens: { hero: token } }, initiativeTrackerOpen, tokenSettings: MAP_NAMES, mapPath: MAP,
  })) as StoreApi<ViewAtlasState>;
}

function setup(initiativeTrackerOpen = true): { service: PlayerWindowService; settings: SettingsService; store: StoreApi<ViewAtlasState>; doc: Document; source: PlayerFrameSource; collectionChanged: () => void } {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const { app } = createInMemoryApp();
  playByTestRules(app);
  const settings = new SettingsService(app);
  const store = scene('Hero', initiativeTrackerOpen);
  const service = new PlayerWindowService(app, store, settings);
  const source = { canvas: createEl('canvas'), withPlayerSafeFrame: vi.fn(), store };
  const doc = attachFakePlayerWindow(service, source);
  const collectionChanged = (): void => vi.mocked(app.workspace.on).mock.calls
    .filter(([name]) => (name as string) === 'atlas-vtt:collection-settings-changed')
    .forEach(([, handler]) => (handler as (id: string) => void)('collection'));
  return { service, settings, store, doc, source, collectionChanged };
}

describe('player initiative panel', () => {
  it('sizes the list by the player view settings, and the turn banner by the window', () => {
    const { settings, doc } = setup();
    // The player window as the service holds it
    const view = (doc.body as HTMLElement & { win: Window & { addEventListener: ReturnType<typeof vi.fn> } }).win;
    const overlays = (): HTMLElement => doc.querySelector<HTMLElement>('.atlas-player-overlays')!;
    const bannerScale = (): number => Number(overlays().style.getPropertyValue('--atlas-player-turn-banner-scale'));
    expect(overlays().style.getPropertyValue('--atlas-player-initiative-scale')).toBe('1');
    expect(bannerScale()).toBeCloseTo(turnBannerScaleFor(view.innerWidth, view.innerHeight), 5);
    settings.set('localPlayerView', { initiativeScale: 2 });
    expect(overlays().style.getPropertyValue('--atlas-player-initiative-scale')).toBe('2');
    // A window made the size of a 1080p TV draws it twice its own size
    expect(view.addEventListener.mock.calls.some(([name]) => name === 'resize')).toBe(true);
    Object.assign(view, { innerWidth: 1920, innerHeight: 1080 });
    // What a resize runs, as any change of the player view's look runs it
    settings.set('localPlayerView', { initiativeScale: 1 });
    expect(bannerScale()).toBe(2);
  });

  it('flashes the border of who holds a turn that begins, not of a fight seen running', () => {
    const { store, doc } = setup();
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const flashing = (): Element[] => [...doc.querySelectorAll('.atlas-initiative-card--turn-flash')];
    expect(flashing()).toEqual([]);
    const ara: InitiativeEntry = {
      id: 'ara', partyMemberId: 'member-ara', name: 'Ara', initiative: 12, initiativeModifier: 0,
      imagePath: '', isActive: true, isNPC: false, order: 1,
    };
    const [hero] = store.getState().initiative.entries;
    store.setState({ initiative: { ...store.getState().initiative, entries: [{ ...hero!, isActive: false }, ara] } });
    expect(flashing()).toHaveLength(1);
    expect(flashing()[0]?.textContent).toContain('Ara');
    // A redraw during the flash takes it up where it was; once it is over, nothing flashes
    now.mockReturnValue(1400);
    store.setState({ initiative: { ...store.getState().initiative, entries: [{ ...hero!, isActive: false }, { ...ara, initiative: 13 }] } });
    expect((flashing()[0] as HTMLElement | undefined)?.style.getPropertyValue('--atlas-turn-flash-delay')).toBe('-400ms');
    now.mockReturnValue(3000);
    store.setState({ initiative: { ...store.getState().initiative } });
    expect(flashing()).toEqual([]);
  });

  it('gates player sharing independently of other widgets and follows combat changes', () => {
    const { settings, store, doc } = setup();
    const panel = (): Element | null => doc.querySelector('[aria-label="Initiative order"]:not([aria-hidden])');
    expect(panel()).not.toBeNull();
    expect(panel()?.textContent).not.toContain('18');
    expect(panel()?.textContent).toContain('Round 1');
    expect(panel()?.querySelector('button, input, [draggable="true"]')).toBeNull();
    settings.set('localPlayerView', { showWidgets: false });
    expect(panel()).not.toBeNull();
    settings.set('localPlayerView', { showInitiative: false });
    expect(panel()).toBeNull();
    store.setState({ initiative: { ...store.getState().initiative, round: 2 } });
    settings.set('localPlayerView', { showInitiative: true });
    expect(panel()?.textContent).toContain('Round 2');
    expect(store.getState().initiativeTrackerOpen).toBe(true);
  });

  it('lists the players at the table, who have no token, without the number the GM typed in', () => {
    const { store, doc } = setup();
    const ara: InitiativeEntry = {
      id: 'ara', partyMemberId: 'member-ara', name: 'Ara', initiative: 21, initiativeModifier: 0,
      imagePath: '', isActive: false, isNPC: false, order: 1,
    };
    store.setState({ initiative: { ...store.getState().initiative, entries: [...store.getState().initiative.entries, ara] } });
    expect(doc.querySelectorAll('.atlas-initiative-card')).toHaveLength(2);
    expect(doc.querySelector('.atlas-initiative-panel__list')?.textContent).not.toMatch(/18|21/);

    // By sides a player at the table is on the players' side
    initiativeRules.value = { ...TURN_ORDER, mode: 'sides' };
    store.setState({ initiative: { ...store.getState().initiative, sides: { first: 'players', active: 'players' } } });
    // (the harness' token has no vision, so it is an opponent)
    const players = doc.querySelector('.atlas-initiative-side[aria-label="Players"]');
    expect(players?.querySelectorAll('.atlas-initiative-card')).toHaveLength(1);
    expect(doc.querySelectorAll('.atlas-initiative-side[aria-label="Opponents"] .atlas-initiative-card')).toHaveLength(1);
  });

  it('requires the DM tracker to be open and reacts immediately to visibility changes', () => {
    const { settings, store, doc } = setup(false);
    const panel = (): Element | null => doc.querySelector('[aria-label="Initiative order"]:not([aria-hidden])');
    expect(settings.get('localPlayerView').showInitiative).toBe(true);
    expect(panel()).toBeNull();
    store.setState({ initiativeTrackerOpen: true });
    expect(panel()).not.toBeNull();
    store.setState({ initiativeTrackerOpen: false });
    expect(panel()).toBeNull();
    settings.set('localPlayerView', { showInitiative: false });
    store.setState({ initiativeTrackerOpen: true });
    expect(panel()).toBeNull();
    store.setState({ initiativeTrackerOpen: false });
    settings.set('localPlayerView', { showInitiative: true });
    expect(panel()).toBeNull();
    store.setState({ initiativeTrackerOpen: true });
    expect(panel()).not.toBeNull();
  });

  it('excludes hidden and deleted tokens, and names a card without art only where players may see the name', () => {
    const { settings, store, doc } = setup();
    const panel = (): Element | null => doc.querySelector('[aria-label="Initiative order"]:not([aria-hidden])');
    expect(panel()?.textContent).not.toContain('Hero');
    expect(panel()?.querySelector('progress')).toBeNull();
    settings.set('localPlayerView', { showTokenNameplates: true });
    expect(panel()?.textContent).toContain('Hero');
    // A token the GM's map does not name goes unnamed for players too
    store.setState({ tokenSettings: { ...MAP_NAMES, showNameplates: false } });
    expect(panel()?.textContent).not.toContain('Hero');
    expect(panel()?.querySelector('.atlas-initiative-card')).not.toBeNull();
    expect(panel()?.querySelector('.atlas-initiative-card__name')).toBeNull();
    store.setState({ tokenSettings: MAP_NAMES });
    expect(panel()?.textContent).toContain('Hero');
    const objects = store.getState().objects;
    store.setState({ objects: { ...objects, tokens: { hero: { ...objects.tokens.hero!, isHidden: true } } } });
    expect(panel()).toBeNull();
    store.setState({ objects: { ...objects, tokens: {} } });
    expect(panel()).toBeNull();
  });

  it('fills the art with red by the hit points lost, as soon as the collection lets players see them, and hides it again', () => {
    const { store, doc, collectionChanged } = setup();
    const { initiative } = store.getState();
    store.setState({ initiative: { ...initiative, entries: [{ ...initiative.entries[0]!, imagePath: 'data:image/png;base64,AAAA' }] } });
    const wound = (): string | null => doc.querySelector<HTMLElement>('[aria-label="Initiative order"] .atlas-initiative-wound')?.style.getPropertyValue('--atlas-wound') ?? null;
    expect(doc.querySelector('[aria-label="Initiative order"] progress')).toBeNull();
    expect(wound()).toBeNull();
    collection.hpVisibleToPlayers = true;
    collectionChanged();
    // 8 of 10 left
    expect(Number(wound())).toBeCloseTo(0.2);
    collection.hpVisibleToPlayers = false;
    collectionChanged();
    expect(wound()).toBeNull();
  });

  it('shows no red on a token without hit points', () => {
    const { store, doc, collectionChanged } = setup();
    collection.hpVisibleToPlayers = true;
    collectionChanged();
    const { objects, initiative } = store.getState();
    const { resources: _resources, ...withoutHp } = objects.tokens.hero!;

    expect(() => store.setState({
      objects: { ...objects, tokens: { hero: withoutHp as typeof objects.tokens.hero } },
      initiative: { ...initiative, entries: [{ ...initiative.entries[0]!, imagePath: 'data:image/png;base64,AAAA' }] },
    })).not.toThrow();

    const panel = doc.querySelector('[aria-label="Initiative order"]:not([aria-hidden])');
    expect(panel?.querySelector('.atlas-initiative-card__art')).not.toBeNull();
    expect(panel?.querySelector('.atlas-initiative-wound')).toBeNull();
  });

  it('holds the presented initiative while browsing and binds to a newly presented view', () => {
    const { service, settings, store, doc, source } = setup();
    service.holdCurrentFrame();
    store.setState({ initiative: { ...store.getState().initiative, round: 9 } });
    settings.set('localPlayerView', { showTokenNameplates: true });
    expect(doc.body.textContent).toContain('Round 1');
    expect(doc.body.textContent).not.toContain('Round 9');
    service.releaseHeldFrame(source);
    expect(doc.body.textContent).toContain('Round 9');
    const other = scene('Other hero');
    service.presentCanvas({ ...source, store: other }, 'scene-b');
    expect(doc.body.textContent).toContain('Other hero');
    other.setState({ initiative: { ...other.getState().initiative, round: 3 } });
    expect(doc.body.textContent).toContain('Round 3');
    service.destroy();
    const before = doc.body.textContent;
    other.setState({ initiative: { ...other.getState().initiative, round: 4 } });
    settings.set('localPlayerView', { showInitiative: false });
    expect(doc.body.textContent).toBe(before);
  });

  it('keeps the presented map\'s tracker visibility while the DM browses another map', () => {
    const { service, store, doc, source } = setup(false);
    const panel = (): Element | null => doc.querySelector('[aria-label="Initiative order"]:not([aria-hidden])');
    service.holdCurrentFrame();
    // Switching tabs loads the other map into the same view store.
    store.setState({ initiativeTrackerOpen: true, initiative: { ...store.getState().initiative, round: 5 } });
    expect(panel()).toBeNull();
    store.setState({ initiativeTrackerOpen: false });
    store.setState({ initiativeTrackerOpen: true });
    expect(panel()).toBeNull();
    // Returning to the presented map resumes following its live state.
    store.setState({ initiativeTrackerOpen: false });
    service.releaseHeldFrame(source);
    expect(panel()).toBeNull();
    store.setState({ initiativeTrackerOpen: true });
    expect(panel()?.textContent).toContain('Round 5');
  });

  it('keeps a shown tracker while the DM browses a map with the tracker closed', () => {
    const { service, store, doc } = setup();
    service.holdCurrentFrame();
    store.setState({ initiativeTrackerOpen: false, objects: { tokens: {} } });
    expect(doc.querySelector('[aria-label="Initiative order"]:not([aria-hidden])')?.textContent).toContain('Round 1');
  });

  it('keeps the initiative of a closed presented map without following its store', () => {
    const { service, store, doc } = setup();
    service.releaseSource(store);
    store.setState({ initiativeTrackerOpen: false, initiative: { ...store.getState().initiative, round: 9 } });
    expect(doc.body.textContent).toContain('Round 1');
    const next = scene();
    next.setState({ initiative: { ...next.getState().initiative, round: 4 } });
    service.presentCanvas({ canvas: createEl('canvas'), withPlayerSafeFrame: vi.fn(), store: next }, 'scene-b');
    expect(doc.body.textContent).toContain('Round 4');
  });

  it('fills each card with the token\'s art, whole where the art brings its own outline (no ring on the map)', () => {
    const { store, doc } = setup();
    const art = (): Element | null => doc.querySelector('[aria-label="Initiative order"] .atlas-initiative-card__art');
    const withArt = (token: Partial<TokenEntity>): void => {
      const { objects, initiative } = store.getState();
      store.setState({
        initiative: { ...initiative, entries: [{ ...initiative.entries[0]!, imagePath: 'data:image/png;base64,AAAA' }] },
        objects: { ...objects, tokens: { hero: { ...objects.tokens.hero!, ...token } as TokenEntity } },
      });
    };

    withArt({ ringColor: '#c0392b' });
    expect(art()?.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA');
    expect(art()?.classList.contains('atlas-initiative-card__art--whole')).toBe(false);

    // The list follows the token when the GM takes its ring away
    withArt({ showRing: false });
    expect(art()?.classList.contains('atlas-initiative-card__art--whole')).toBe(true);
  });

  it('keeps the combatant whose turn it is at the top: the list is drawn anew on every change', () => {
    const { store, doc } = setup();
    const { initiative } = store.getState();
    scrolls.calls.length = 0;

    store.setState({ initiative: { ...initiative, round: 2 } });

    expect(scrolls.calls).toEqual([[doc.querySelector('.atlas-initiative-panel__list'), doc.querySelector('.atlas-initiative-card--active'), 'start', 0, 'y']]);
    expect(scrolls.calls[0]?.[1]).not.toBeNull();
  });

  it('follows the GM\'s layout: the edge the lists stand at, drawn anew when it changes', () => {
    const { settings, doc } = setup();
    // The list at the old edge leaves while the new one comes in
    const panel = (): Element | null => doc.querySelector('.atlas-player-initiative:not(.atlas-player-initiative--leaving)');
    expect(panel()?.classList.contains('atlas-player-initiative--bottom')).toBe(false);
    settings.set('initiativeLayout', { dock: 'bottom' });
    expect(panel()?.classList.contains('atlas-player-initiative--bottom')).toBe(true);
  });

  it('defaults on for old settings and persists the DM choice across reloads', async () => {
    const { app } = createInMemoryApp();
    const data = memoryPluginData({ localPlayerView: { showWidgets: false } });
    const settings = new SettingsService(app, undefined, data);
    await settings.initialize();
    expect(settings.get('localPlayerView').showInitiative).toBe(true);
    settings.set('localPlayerView', { showInitiative: false });
    await settings.saveSettingsNow();
    const reloaded = new SettingsService(app, undefined, data);
    await reloaded.initialize();
    expect(reloaded.get('localPlayerView')).toMatchObject({ showInitiative: false, showWidgets: false });
  });
});

describe('player initiative panel of a collection that fights by sides', () => {
  const token = (id: string, extra: Partial<TokenEntity> = {}): TokenEntity => ({ id, kind: 'token', x: 0, y: 0, imagePath: '', ...extra });
  const entry = (tokenId: string, order: number, extra: Partial<InitiativeEntry> = {}): InitiativeEntry =>
    ({ id: `e-${tokenId}`, tokenId, name: tokenId, initiative: 9, initiativeModifier: 0, imagePath: '', isActive: false, isNPC: true, order, ...extra });

  function sides(initiative: Partial<ViewAtlasState['initiative']> = {}, firstSide: 'players' | 'opponents' = 'players'): { doc: Document; store: StoreApi<ViewAtlasState> } {
    vi.useFakeTimers();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    initiativeRules.value = { mode: 'sides', roll: '1d20', firstSide };
    const { app } = createInMemoryApp();
    playByTestRules(app);
    const settings = new SettingsService(app);
    settings.set('localPlayerView', { showTokenNameplates: true });
    const store = createStore(() => ({
      initiative: { ...createDefaultInitiativeState(), entries: [entry('goblin', 0), entry('hero', 1), entry('rat', 2, { sitsOut: true }), entry('cleric', 3)], ...initiative },
      objects: { tokens: { goblin: token('goblin'), hero: token('hero', { vision: { enabled: true } }), rat: token('rat'), cleric: token('cleric', { side: 'players' }) } },
      initiativeTrackerOpen: true, tokenSettings: MAP_NAMES, mapPath: MAP,
    })) as StoreApi<ViewAtlasState>;
    const service = new PlayerWindowService(app, store, settings);
    return { doc: attachFakePlayerWindow(service, { canvas: createEl('canvas'), withPlayerSafeFrame: vi.fn(), store }), store };
  }
  const FIGHT = { isActive: true, round: 1, sides: { first: 'players', active: 'players' } } as const;
  const groups = (doc: Document): Array<{ side: string | null; names: string[]; active: boolean }> =>
    [...doc.querySelectorAll('.atlas-initiative-side')].map((group) => ({
      side: group.getAttribute('aria-label'),
      names: [...group.querySelectorAll('.atlas-initiative-card__name')].map((name) => name.textContent ?? ''),
      active: group.getAttribute('aria-current') === 'true',
    }));

  it('lists the combatants under their side, the first side on top, without numbers', () => {
    const { doc } = sides(FIGHT);
    expect(groups(doc)).toEqual([
      { side: 'Players', names: ['hero', 'cleric'], active: true },
      { side: 'Opponents', names: ['goblin', 'rat'], active: false },
    ]);
    expect(doc.querySelector('.atlas-player-initiative__value')).toBeNull();
    expect(doc.querySelector('.atlas-initiative-side__label')?.textContent).toBe('Players');
  });

  it('marks the side whose turn it is and the combatant who sits the round out', () => {
    const { doc, store } = sides({ isActive: true, round: 2, sides: { first: 'opponents', active: 'players' } }, 'opponents');
    // The side whose turn it is is brought into view
    expect(scrolls.calls.at(-1)).toEqual([doc.querySelector('.atlas-initiative-panel__list'), doc.querySelector('.atlas-initiative-side--active'), 'start', 0, 'y']);
    // No single combatant has the turn, whatever its entry says
    const { initiative } = store.getState();
    store.setState({ initiative: { ...initiative, entries: initiative.entries.map((each) => ({ ...each, isActive: true })) } });
    expect(doc.querySelector('.atlas-initiative-card--active')).toBeNull();
    // The GM's list starts at the turn: the side whose turn it is on top, the next round's below a divider
    expect(groups(doc).map(({ side, active }) => [side, active])).toEqual([['Players', true], ['Opponents', false]]);
    expect(doc.querySelector('.atlas-initiative-round')?.getAttribute('aria-label')).toBe('Round 3');
    expect(doc.querySelectorAll('.atlas-initiative-card--sitting-out')).toHaveLength(1);
    expect(doc.body.textContent).toContain('Round 2');
  });

  it('follows a token that changes sides, and leaves out a side the players see nobody of', () => {
    const { doc, store } = sides(FIGHT);
    const { objects } = store.getState();
    store.setState({ objects: { ...objects, tokens: { ...objects.tokens, goblin: { ...objects.tokens.goblin!, side: 'players' }, rat: { ...objects.tokens.rat!, isHidden: true } } } });
    expect(groups(doc)).toEqual([{ side: 'Players', names: ['goblin', 'hero', 'cleric'], active: true }]);
  });

  it('keeps a fight that was started in turn order in turn order', () => {
    const { doc } = sides({ isActive: true, round: 1 });
    expect(groups(doc)).toEqual([]);
    expect(doc.querySelectorAll('.atlas-initiative-card')).toHaveLength(4);
  });
});
