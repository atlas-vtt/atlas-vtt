import { afterEach, describe, expect, it } from 'vitest';
import { giveTokens } from '../../src/app/online/gm/playerTokenRows.ts';
import { Ownership } from '../../src/app/online/gm/ownership.ts';
import { setTokenOwners } from '../../src/app/online/gm/tokenOwners.ts';
import { workScene, type SceneStore } from '../../src/app/online/gm/atlasView.ts';
import { setPlayerTokenSource } from '../../src/app/characters/playerTokens';
import type { ContextMenuEntry } from '../../src/app/react/components/context-menu/AtlasContextMenu';
import { tokenPlayerSubmenu } from '../../src/app/react/components/context-menu/tokenPlayerMenu';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import type { TokenEntity } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { FakeSeats } from './online/gm/fakeSeats.ts';

const ANA = 'a'.repeat(20);
const BEN = 'b'.repeat(20);

const npc = (id: string, assetId?: string): TokenEntity => ({ id, kind: 'character', name: id, imagePath: `${id}.png`, x: 0, y: 0, ...(assetId !== undefined && { assetId }) }) as TokenEntity;

/** A map tab with `tokens` while a table of Ana (here) and Ben (away) runs. */
function table(...tokens: TokenEntity[]): { store: ViewAtlasStore; owners: Ownership } {
  const store = createViewAtlasStore(createInMemoryApp().app, `player-menu-${Math.random()}`);
  store.setState({ persistenceEnabled: false, mapPath: 'Scenes/Cave.atlasmap', objects: { ...store.getState().objects, tokens: Object.fromEntries(tokens.map((token) => [token.id, token])) } });
  const owners = new Ownership();
  owners.bind(new FakeSeats([{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }]));
  owners.joined({ id: ANA, name: 'Ana' });
  setTokenOwners(() => ({
    players: () => owners.list(),
    ownerOf: (scene, id) => owners.ownerOf(id, scene.getState().objects.tokens[id]),
    give: (scene, ids, player) => giveTokens(owners, workScene(scene), ids, player),
  }));
  return { store, owners };
}

type Row = Extract<ContextMenuEntry, { type: 'item' }>;
function rows(entry: ContextMenuEntry | null): Row[] {
  if (entry?.type !== 'submenu' || typeof entry.children === 'function') return [];
  return entry.children.filter((row): row is Row => row.type === 'item');
}
const press = (store: ViewAtlasStore, ids: string[], label: string): void => void rows(tokenPlayerSubmenu(store, ids)).find((row) => row.label === label)?.onClick();
const owned = (owners: Ownership, store: ViewAtlasStore): Record<string, string | undefined> => {
  const { tokens } = (store as unknown as SceneStore).getState().objects;
  return Object.fromEntries(Object.values(tokens).map((token) => [token.id, owners.ownerOf(token.id, token)]));
};

afterEach(() => {
  setTokenOwners(null);
  setPlayerTokenSource(null);
});

describe('giving a token to a player from its own menu', () => {
  it('is offered only while a table runs and has players', () => {
    const { store } = table(npc('pet'));
    expect(rows(tokenPlayerSubmenu(store, ['pet'])).map(({ label, detail }) => [label, detail])).toEqual([['Ana', undefined], ['Ben', 'away'], ['Release', undefined]]);
    setTokenOwners(() => null);
    expect(tokenPlayerSubmenu(store, ['pet'])).toBeNull();
    setTokenOwners(() => ({ players: () => [], ownerOf: () => undefined, give: () => undefined }));
    expect(tokenPlayerSubmenu(store, ['pet'])).toBeNull();
  });

  it('gives the selection, ticks who has it all, and takes it back', () => {
    const { store, owners } = table(npc('pet'), npc('mule'));
    press(store, ['pet'], 'Ana');
    expect(rows(tokenPlayerSubmenu(store, ['pet', 'mule'])).map((row) => row.checked === true)).toEqual([false, false, false]);
    press(store, ['pet', 'mule'], 'Ana');
    expect(owned(owners, store)).toEqual({ pet: ANA, mule: ANA });
    expect(rows(tokenPlayerSubmenu(store, ['pet', 'mule'])).map((row) => row.checked === true)).toEqual([true, false, false]);
    press(store, ['mule'], 'Ben');
    press(store, ['pet'], 'Release');
    expect(owned(owners, store)).toEqual({ pet: undefined, mule: BEN });
    expect(rows(tokenPlayerSubmenu(store, ['pet'])).at(-1)?.disabled).toBe(true);
  });

  it('gives one wolf of a pack placed from the same library token, not the pack', () => {
    const { store, owners } = table(npc('wolf-1', 'lib-wolf'), npc('wolf-2', 'lib-wolf'), npc('hawk', 'lib-hawk'));
    press(store, ['wolf-1'], 'Ana');
    press(store, ['hawk'], 'Ana');
    expect(owned(owners, store)).toEqual({ 'wolf-1': ANA, 'wolf-2': undefined, hawk: ANA });
    // The hawk is the only one of its kind: it is given as a character, on every scene.
    expect(owners.charactersOf(ANA)).toEqual(['lib-hawk']);
    press(store, ['wolf-1'], 'Release');
    expect(owned(owners, store)['wolf-1']).toBeUndefined();
  });

  it('means one wolf each time: given on to another, given again after a release, and with the pack chosen', () => {
    const { store, owners } = table(npc('wolf-1', 'lib-wolf'), npc('wolf-2', 'lib-wolf'), npc('wolf-3', 'lib-wolf'));
    press(store, ['wolf-1'], 'Ana');
    press(store, ['wolf-1'], 'Ben');
    expect(owned(owners, store)).toEqual({ 'wolf-1': BEN, 'wolf-2': undefined, 'wolf-3': undefined });
    press(store, ['wolf-1'], 'Release');
    press(store, ['wolf-1', 'wolf-2'], 'Ana');
    expect(owned(owners, store)).toEqual({ 'wolf-1': ANA, 'wolf-2': ANA, 'wolf-3': undefined });
    // The last of its pack stays the one creature it was given as.
    store.setState((draft) => {
      delete draft.objects.tokens['wolf-2'];
      delete draft.objects.tokens['wolf-3'];
    });
    press(store, ['wolf-1'], 'Ben');
    expect([owned(owners, store), owners.charactersOf(ANA), owners.charactersOf(BEN)]).toEqual([{ 'wolf-1': BEN }, [], []]);
  });

  it('gives a player character of the library as the character it is, with every token placed from it, and one a player had before this rule likewise', () => {
    setPlayerTokenSource({ isPlayers: ({ assetId }) => assetId === 'lib-hero', isCharacter: ({ assetId }) => assetId === 'lib-hero', subscribe: () => () => undefined });
    const { store, owners } = table(npc('hero-1', 'lib-hero'), npc('hero-2', 'lib-hero'), npc('wolf-1', 'lib-wolf'), npc('wolf-2', 'lib-wolf'));
    press(store, ['hero-1'], 'Ana');
    expect([owned(owners, store)['hero-2'], owners.charactersOf(ANA)]).toEqual([ANA, ['lib-hero']]);
    // A campaign saved with the whole pack as Ana's keeps it hers, and hands it on whole.
    owners.bind(new FakeSeats([{ id: ANA, name: 'Ana', characters: ['lib-wolf'] }, { id: BEN, name: 'Ben' }]));
    expect(owned(owners, store)).toMatchObject({ 'wolf-1': ANA, 'wolf-2': ANA });
    press(store, ['wolf-1'], 'Ben');
    expect(owned(owners, store)).toMatchObject({ 'wolf-1': BEN, 'wolf-2': BEN });
  });
});
