import { describe, expect, it } from 'vitest';
import { DragFollowers } from '../../src/app/pixi/token-renderer/DragFollowers';
import type { ContextMenuEntry } from '../../src/app/react/components/context-menu/AtlasContextMenu';
import { tokenFollowSubmenu } from '../../src/app/react/components/context-menu/tokenFollowMenu';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore } from '../../src/app/stores/history';
import { followersOf, mayFollow, placesInQueue, withFollowers } from '../../src/app/tokens/followers';
import type { TokenEntity } from '../../src/app/types';
import type { WallSegment } from '../../src/app/types/wallTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const at = (column: number, row = 0): { x: number; y: number } => ({ x: column * 70 + 35, y: row * 70 + 35 });
const token = (id: string, column: number, extra: Partial<TokenEntity> = {}): TokenEntity => ({ id, kind: 'character', name: id, imagePath: `${id}.png`, ...at(column), ...extra }) as TokenEntity;
const record = (...tokens: TokenEntity[]): Record<string, TokenEntity> => Object.fromEntries(tokens.map((one) => [one.id, one]));

function map(tokens: readonly TokenEntity[], walls: readonly (readonly [number, number, number, number])[] = []): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, `followers-${Math.random()}`);
  const { objects, lighting } = store.getState();
  store.setState({
    persistenceEnabled: false, lighting: { ...lighting, enabled: true },
    grid: { enabled: true, size: 70, offsetX: 0, offsetY: 0, opacity: 1, type: 'square', snapToGrid: true },
    objects: { ...objects, tokens: record(...tokens), walls: Object.fromEntries(walls.map(([x1, y1, x2, y2], index) => [`w${index}`, { id: `w${index}`, kind: 'wall', type: 'solid', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } } satisfies WallSegment])) },
  });
  getHistoryStore(store)!.getState().clear();
  return store;
}

describe('who comes along', () => {
  const tokens = record(token('mage', 5), token('cat', 4, { follows: 'mage' }), token('mule', 3, { follows: 'mage', size: 1.5 }), token('flea', 2, { follows: 'cat' }), token('ogre', 9));

  it('are the followers, then theirs, each clear of the one before', () => {
    const queue = followersOf(tokens, 'mage');
    expect(queue.map(({ id }) => id)).toEqual(['cat', 'mule', 'flea']);
    expect(placesInQueue(tokens.mage!, queue)).toEqual([1, 2.25, 3.5]);
    expect(followersOf(tokens, 'mage', ({ id }) => id === 'cat').map(({ id }) => id)).toEqual(['mule']);
  });

  it('are found for all of a map\'s tokens at once, each token looked at once and not once for each other', () => {
    expect(withFollowers(tokens, ['ogre', 'mage', 'cat', 'gone']).map(({ id }) => id).sort()).toEqual(['cat', 'flea', 'mage', 'mule', 'ogre']);
    expect(withFollowers(record(token('a', 0, { follows: 'b' }), token('b', 1, { follows: 'a' })), ['a']).map(({ id }) => id)).toEqual(['a', 'b']);
    let looks = 0;
    const crowd = record(...Array.from({ length: 300 }, (_, index) => token(`t${index}`, index)));
    for (const one of Object.values(crowd)) Object.defineProperty(one, 'follows', { get: () => { looks += 1; return undefined; } });
    expect(withFollowers(crowd, Object.keys(crowd))).toHaveLength(300);
    expect(looks).toBeLessThanOrEqual(600);
  });

  it('is never a ring', () => {
    expect(mayFollow(tokens, 'mage', 'ogre')).toBe(true);
    expect(mayFollow(tokens, 'mage', 'flea')).toBe(false);
    expect(mayFollow(tokens, 'mage', 'mage')).toBe(false);
    expect(mayFollow(tokens, 'mage', 'gone')).toBe(false);
    // A ring a damaged file holds ends the search all the same.
    expect(followersOf(record(token('a', 0, { follows: 'b' }), token('b', 1, { follows: 'a' })), 'a').map(({ id }) => id)).toEqual(['b']);
  });
});

describe('the GM\'s drag of a token others follow', () => {
  function drag(store: ViewAtlasStore, places: readonly { x: number; y: number }[]): { id: string; at: { x: number; y: number } }[] {
    const followers = new DragFollowers();
    followers.begin(store.getState(), { width: 3000, height: 3000 }, ['mage']);
    for (const place of places) followers.moved(store.getState(), 'mage', place);
    return followers.drop(store.getState(), [{ id: 'mage', ...places.at(-1)! }]).map(({ id, at: place }) => ({ id, at: place }));
  }

  it('brings them along behind, round a wall the GM went round', () => {
    const tokens = [token('mage', 1), token('cat', 0, { follows: 'mage' })];
    expect(drag(map(tokens), [at(3), at(6)])).toEqual([{ id: 'cat', at: at(5) }]);
    const wall = [-70, 105, 280, 105] as const;
    expect(drag(map(tokens, [wall]), [at(3), at(5), at(5, 1), at(5, 3), at(2, 3)])).toEqual([{ id: 'cat', at: at(3, 2) }]);
  });

  it('leaves them before a wall the GM went through, and brings none of a token nobody follows', () => {
    const tokens = [token('mage', 1), token('cat', 0, { follows: 'mage' })];
    const [cat] = drag(map(tokens, [[210, -700, 210, 700]]), [at(8)]);
    expect(cat?.at.x).toBeLessThan(210);
    expect(drag(map([token('mage', 1), token('cat', 0)]), [at(6)])).toEqual([]);
  });
});

describe('whom the GM\'s drag gives away', () => {
  const comes = (mage: Partial<TokenEntity>, cat: Partial<TokenEntity>): boolean => {
    const store = map([token('mage', 1, mage), token('cat', 0, { follows: 'mage', ...cat })]);
    const followers = new DragFollowers();
    followers.begin(store.getState(), { width: 3000, height: 3000 }, ['mage']);
    return followers.drop(store.getState(), [{ id: 'mage', ...at(8) }]).length > 0;
  };

  it('is no hidden leader by a seen follower, and the GM brings hidden ones along', () => {
    expect(comes({ isHidden: true }, {})).toBe(false);
    expect(comes({ isHidden: true }, { isHidden: true })).toBe(true);
    expect(comes({}, { isHidden: true })).toBe(true);
  });
});

describe('the token menu\'s Follow', () => {
  type Row = Extract<ContextMenuEntry, { type: 'item' }>;
  const rows = (entry: ContextMenuEntry | null): Row[] => (entry?.type === 'submenu' && Array.isArray(entry.children) ? entry.children.filter((row): row is Row => row.type === 'item') : []);
  const press = (store: ViewAtlasStore, id: string, label: string): void => void rows(tokenFollowSubmenu(store, id, [id])).find((row) => row.label === label)?.onClick();

  it('ties the token to one nearby in one undo step, ticks it, and lets it go', () => {
    const store = map([token('mage', 5), token('cat', 4), token('ogre', 9)]);
    expect(rows(tokenFollowSubmenu(store, 'cat', ['cat'])).map(({ label, checked, disabled }) => [label, checked, disabled])).toEqual([['mage', false, undefined], ['ogre', false, undefined], ['Nobody', undefined, true]]);
    press(store, 'cat', 'ogre');
    expect(store.getState().objects.tokens.cat?.follows).toBe('ogre');
    expect(getHistoryStore(store)!.getState().pastStates).toHaveLength(1);
    // The one it follows stands first; one that follows it is not offered.
    expect(rows(tokenFollowSubmenu(store, 'cat', ['cat']))[0]).toMatchObject({ label: 'ogre', checked: true });
    expect(rows(tokenFollowSubmenu(store, 'ogre', ['ogre'])).map(({ label }) => label)).toEqual(['mage', 'Nobody']);
    press(store, 'cat', 'Nobody');
    expect(store.getState().objects.tokens.cat?.follows).toBeUndefined();
  });

  it('tells namesakes apart by the number on their badge', () => {
    const store = map([token('cat', 4), token('mage', 5, { instanceNumber: 1 }), token('g1', 6, { name: 'Goblin', instanceNumber: 1 }), token('g2', 7, { name: 'Goblin', instanceNumber: 2 })]);
    expect(rows(tokenFollowSubmenu(store, 'cat', ['cat'])).map(({ label, detail }) => [label, detail])).toEqual([['mage', undefined], ['Goblin', '1'], ['Goblin', '2'], ['Nobody', undefined]]);
  });

  it('lets one go whose leader went to another level, and one that everybody else follows', () => {
    const alone = map([token('cat', 4, { follows: 'mage', level: 'ground' }), token('mage', 5, { level: 'upper' })]);
    alone.setState((draft) => {
      Object.assign(draft, { levels: [{ id: 'ground', name: 'Ground' }, { id: 'upper', name: 'Upper' }], viewedLevel: 'ground' });
    });
    const offered = tokenFollowSubmenu(alone, 'cat', ['cat']);
    expect(offered?.type === 'submenu' && offered.children).toHaveLength(1);
    expect(rows(offered).map(({ label, disabled }) => [label, disabled])).toEqual([['Nobody', false]]);
    press(alone, 'cat', 'Nobody');
    expect(alone.getState().objects.tokens.cat?.follows).toBeUndefined();
    expect(tokenFollowSubmenu(alone, 'cat', ['cat'])).toBeNull();
  });

  it('is not offered where no other token stands', () => {
    expect(tokenFollowSubmenu(map([token('cat', 4)]), 'cat', ['cat'])).toBeNull();
  });
});
