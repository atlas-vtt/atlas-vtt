import { afterEach, describe, expect, it } from 'vitest';
import { giveTokens } from '../../src/app/online/gm/playerTokenRows.ts';
import { Ownership } from '../../src/app/online/gm/ownership.ts';
import { setTokenOwners } from '../../src/app/online/gm/tokenOwners.ts';
import { workScene, type SceneStore } from '../../src/app/online/gm/atlasView.ts';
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

afterEach(() => setTokenOwners(null));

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
});
