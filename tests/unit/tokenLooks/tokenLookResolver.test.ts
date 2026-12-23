import { describe, expect, it, vi } from 'vitest';
import ironRingUrl from '../../../src/app/assets/token-ring.webp';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import type { TokenAsset } from '../../../src/app/services/AssetService';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import type { LookSubject } from '../../../src/app/tokenLooks/lookSource';
import type { LookChange, ShownRing } from '../../../src/app/tokenLooks/shownLook';

const libraryToken = (id: string, imagePath: string, fields: Partial<TokenAsset> = {}): TokenAsset => ({
  id, imagePath, type: 'token', name: id, tags: [], collection: 'Fen', createdAt: 1, modifiedAt: 1, ...fields,
});

function resolverOver(tokens: TokenAsset[], defaultRing: string | null = 'atlas:iron') {
  const emit = { library: () => {}, rings: (_: ReadonlySet<string>) => {}, defaultRing: () => {} };
  const state = { tokens, defaultRing, own: new Map<string, ShownRing>() };
  const ring = vi.fn((id: string) => state.own.get(id) ?? shownBuiltInRing(id));
  const resolver = new TokenLookResolver({
    libraryTokens: () => state.tokens,
    onLibraryChange: (listener) => { emit.library = listener; return () => {}; },
    ring,
    onRingsChange: (listener) => { emit.rings = listener; return () => {}; },
    defaultRing: () => state.defaultRing,
    onDefaultRingChange: (listener) => { emit.defaultRing = listener; return () => {}; },
    vaultUrl: (path) => `app://vault/${path}`,
  });
  const changes: Array<LookChange<LookSubject>> = [];
  resolver.onChange((change) => changes.push(change));
  return { resolver, state, emit, ring, changes };
}

const placed = (id: string, imagePath: string, fields: Partial<LookSubject> = {}): LookSubject => ({ id, imagePath, ...fields });

describe('the looks of the GM\'s tokens', () => {
  it('follow the library token a placed one names, else the one showing its art, and none where the one it names is gone', () => {
    const { resolver } = resolverOver([
      libraryToken('hag', 'hag.webp', { look: { ring: 'atlas:oak' } }),
      libraryToken('hag-copy', 'hag.webp', { look: { ring: 'atlas:wood' } }),
    ]);
    expect(resolver.shownLook(placed('a', 'hag.webp', { assetId: 'hag-copy' })).ring?.id).toBe('atlas:wood');
    expect(resolver.shownLook(placed('b', 'hag.webp')).ring?.id).toBe('atlas:oak');
    expect(resolver.shownLook(placed('c', 'hag.webp', { assetId: 'deleted' })).ring?.id).toBe('atlas:iron');
  });

  it('cost nothing for 500 tokens while nothing changed, and keep a token\'s look object when it only moves', () => {
    const { resolver, ring } = resolverOver([libraryToken('hag', 'hag.webp', { look: { ring: 'atlas:oak' } })]);
    const tokens = Array.from({ length: 500 }, (_, i) => placed(`t${i}`, 'hag.webp', { assetId: 'hag' }));
    const first = tokens.map((token) => resolver.shownLook(token));
    const resolving = ring.mock.calls.length;

    expect(tokens.map((token) => resolver.shownLook(token))).toEqual(first);
    const moved = tokens.map((token) => ({ ...token }));
    const again = moved.map((token) => resolver.shownLook(token));
    expect(again.every((look, i) => look === first[i])).toBe(true);
    expect(ring.mock.calls.length).toBe(resolving);
  });

  it('name the tokens of a library token whose look changed, and draw them anew', () => {
    const { resolver, state, emit, changes } = resolverOver([libraryToken('hag', 'hag.webp'), libraryToken('wolf', 'wolf.webp')]);
    const hag = placed('a', 'hag.webp', { assetId: 'hag' });
    const oldHag = placed('b', 'hag.webp');
    const wolf = placed('c', 'wolf.webp', { assetId: 'wolf' });
    expect(resolver.shownLook(hag).ring?.id).toBe('atlas:iron');

    emit.library();
    expect(changes).toEqual([]);

    state.tokens = [libraryToken('hag', 'hag.webp', { look: { ring: 'atlas:oak' }, modifiedAt: 2 }), libraryToken('wolf', 'wolf.webp', { modifiedAt: 2 })];
    emit.library();
    expect(changes).toHaveLength(1);
    expect([hag, oldHag, wolf].map((token) => changes[0]!.touches(token))).toEqual([true, true, false]);
    expect(resolver.shownLook(hag).ring?.id).toBe('atlas:oak');
  });

  it('name the tokens that wear or want a ring that came, changed or went', () => {
    const { resolver, state, emit, changes } = resolverOver([libraryToken('hag', 'hag.webp', { look: { ring: 'ring_fire' } })]);
    const hag = placed('a', 'hag.webp');
    const other = placed('b', 'wolf.webp');
    expect(resolver.shownLook(hag).ring?.id).toBe('atlas:iron');
    resolver.shownLook(other);

    const fire = { ...shownBuiltInRing('atlas:oak')!, id: 'ring_fire', builtIn: false };
    state.own.set('ring_fire', fire);
    emit.rings(new Set(['ring_fire']));
    expect([changes[0]!.touches(hag), changes[0]!.touches(other)]).toEqual([true, false]);
    expect(resolver.shownLook(hag).ring).toBe(fire);
  });

  it('draw every token again when the default ring changes, and none when it stays', () => {
    const { resolver, state, emit, changes } = resolverOver([]);
    emit.defaultRing();
    expect(changes).toEqual([]);
    state.defaultRing = null;
    emit.defaultRing();
    expect(changes.map(({ all }) => all)).toEqual([true]);
    expect(resolver.shownLook(placed('a', 'x.webp')).ring).toBeNull();
    expect(resolver.defaultRing()).toBeNull();
  });

  it('load built-in pictures from the bundle and the vault\'s from their files', () => {
    const { resolver } = resolverOver([]);
    expect(resolver.pictureUrl({ kind: 'built-in', ringId: 'atlas:iron' })).toBe(ironRingUrl);
    expect(resolver.pictureUrl({ kind: 'vault', path: 'atlas-vtt/rings/a.webp' })).toBe('app://vault/atlas-vtt/rings/a.webp');
  });

  it('name the tokens that fell back to the default ring when that ring comes or goes', () => {
    const { resolver, state, emit, changes } = resolverOver([], 'ring_gold');
    const token = placed('a', 'x.webp', { look: { ring: 'ring_deleted' } });
    expect(resolver.shownLook(token).ring?.id).toBe('atlas:iron');

    state.own.set('ring_gold', { ...shownBuiltInRing('atlas:oak')!, id: 'ring_gold', builtIn: false });
    emit.rings(new Set(['ring_gold']));
    expect(changes[0]!.touches(token)).toBe(true);
    expect(resolver.shownLook(token).ring?.id).toBe('ring_gold');
  });

  it('answer every listener of a change alike, whatever the ones before asked', () => {
    const { resolver, state, emit } = resolverOver([], 'ring_gold');
    state.own.set('ring_gold', { ...shownBuiltInRing('atlas:oak')!, id: 'ring_gold', builtIn: false });
    const token = placed('a', 'x.webp', { look: { ring: 'ring_deleted' } });
    expect(resolver.shownLook(token).ring?.id).toBe('ring_gold');
    const touched: boolean[] = [];
    resolver.onChange((change) => {
      touched.push(change.touches(token));
      resolver.shownLook(token);
    });
    resolver.onChange((change) => touched.push(change.touches(token)));

    state.own.delete('ring_gold');
    emit.rings(new Set(['ring_gold']));
    expect(touched).toEqual([true, true]);
  });

  it('name the tokens of art a library token was moved off, also where the index changed it in place', () => {
    const hag = libraryToken('hag', 'old.webp', { look: { ring: 'atlas:oak' } });
    const { resolver, emit, changes } = resolverOver([hag]);
    const oldToken = placed('a', 'old.webp');
    expect(resolver.shownLook(oldToken).ring?.id).toBe('atlas:oak');

    hag.imagePath = 'new.webp';
    emit.library();
    expect(changes[0]!.touches(oldToken)).toBe(true);
    expect(resolver.shownLook(oldToken).ring?.id).toBe('atlas:iron');
  });
});
