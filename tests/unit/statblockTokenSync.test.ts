import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatblockTokenSync } from '../../src/app/plugin/StatblockTokenSync';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore } from '../../src/app/stores/history';
import type { ResourceDefinition } from '../../src/app/resources/resourceTypes';
import { HP, STRESS } from '../mocks/resourceFixtures';
import { character, statblockFixture, tokenAsset } from '../mocks/statblockTokenSync';

afterEach(() => vi.restoreAllMocks());

/** Long enough for whatever the sync still has queued to run. */
const settled = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 20); });

function setup(isPlayerView = false) {
  const fixture = statblockFixture();
  const store = createViewAtlasStore(fixture.app, 'statblock-sync-test', undefined, isPlayerView);
  store.getState().setPersistenceEnabled(false);
  let definitions: readonly ResourceDefinition[] = [HP];
  const sync = new StatblockTokenSync(fixture.app, store, fixture.links, () => definitions);
  return { ...fixture, store, sync, setDefinitions: (next: readonly ResourceDefinition[]): void => { definitions = next; } };
}

describe('StatblockTokenSync', () => {
  it('refreshes linked characters while preserving current values and hand-set maxima', async () => {
    const f = setup();
    f.store.getState().addTokens([character({ resources: { hp: { current: 3, max: 10 } } })]);
    f.store.getState().addTokens([character({ id: 'manual', resources: { hp: { current: 2, max: 7 } }, overriddenMax: ['hp'] })]);
    f.store.getState().addTokens([character({ id: 'other', statblockPath: 'Other.md' })]);
    f.store.getState().addTokens([{ ...character({ id: 'plain' }), kind: 'token' }]);
    await f.change();
    expect(f.store.getState().objects.tokens.hero).toMatchObject({ name: 'Hero', difficulty: '15', resources: { hp: { current: 3, max: 20 } } });
    expect(f.store.getState().objects.tokens.manual?.resources?.hp).toEqual({ current: 2, max: 7 });
    expect(f.store.getState().objects.tokens.other).toMatchObject({ name: 'Custom' });
    expect(f.store.getState().objects.tokens.plain).toMatchObject({ name: 'Custom' });
    f.sync.destroy();
  });

  it('ignores files without character markers or cached frontmatter', async () => {
    const f = setup();
    f.store.getState().addTokens([character()]);
    vi.mocked(f.app.metadataCache.getFileCache).mockReturnValueOnce({ frontmatter: { name: 'Not a character' } }).mockReturnValueOnce(null);
    await f.change();
    await f.change();
    expect(f.store.getState().objects.tokens.hero).toMatchObject({ name: 'Custom' });
    expect(f.links.findAssetByAnyPath).not.toHaveBeenCalled();
    f.sync.destroy();
  });

  it('links a token the picture names that links no statblock, and leaves placed art alone', async () => {
    const f = setup();
    f.store.getState().addTokens([character()]);
    f.links.readStatblockImage.mockReturnValue('new.png');
    f.links.findAssetByAnyPath.mockResolvedValue(tokenAsset());
    await f.change();
    expect(f.links.linkTokenToStatblock).toHaveBeenCalledWith('new.png', 'Hero.md', { updateStatblockAvatar: false, fromNote: true });
    expect(f.store.getState().objects.tokens.hero?.imagePath).toBe('hero.png');
    f.sync.destroy();
  });

  it('never links, unlinks or takes a token because of the picture alone', async () => {
    const f = setup();
    f.store.getState().addTokens([character()]);
    f.links.readStatblockImage.mockReturnValue('new.png');
    f.links.findAssetByAnyPath.mockResolvedValue(tokenAsset({ statblockPath: 'Other.md' }));
    await f.change();
    f.links.findAssetByAnyPath.mockResolvedValue(tokenAsset({ statblockPath: 'Hero.md' }));
    await f.change();
    f.links.findAssetByAnyPath.mockResolvedValue(null);
    await f.change();
    f.links.readStatblockImage.mockReturnValue(null);
    await f.change();
    expect(f.links.linkTokenToStatblock).not.toHaveBeenCalled();
    expect(f.store.getState().objects.tokens.hero).toMatchObject({ imagePath: 'hero.png', statblockPath: 'Hero.md' });
    f.sync.destroy();
  });

  it('links every matching image, and on unlink clears what the statblock gave: fields and its name', async () => {
    const f = setup();
    f.store.getState().addTokens([character({ overriddenMax: ['hp'], resources: { hp: { current: 2, max: 7 } } })]);
    f.store.getState().addTokens([{ ...character({ id: 'plain' }), kind: 'token' }]);
    f.store.getState().addTokens([character({ id: 'other', imagePath: 'other.png' })]);
    f.link({ type: 'linked', tokenImagePath: 'hero.png', statblockPath: 'Hero.md' });
    await vi.waitFor(() => expect(f.store.getState().objects.tokens.hero?.statblockPath).toBe('Hero.md'));
    await vi.waitFor(() => expect(f.store.getState().objects.tokens.hero?.name).toBe('Hero'));
    for (const id of ['hero', 'plain']) {
      expect(f.store.getState().objects.tokens[id]).toMatchObject({ statblockPath: 'Hero.md', name: 'Hero', difficulty: '15', resources: { hp: { current: 20, max: 20 } } });
      expect(f.store.getState().objects.tokens[id]?.overriddenMax).toBeUndefined();
    }
    // 'hero' was placed from the library token 'Custom', which has other art by now; for 'plain' no library token is known
    const library = [tokenAsset({ id: 'custom', name: 'Custom', imagePath: 'redrawn.png' })];
    f.store.getState().updateTokens([{ id: 'hero', changes: { assetId: 'custom' } }]);
    f.link({ type: 'unlinked', tokenImagePath: 'hero.png', statblockPath: null, previousStatblockPath: 'Hero.md', names: { statblockName: 'Hero', library } });
    await vi.waitFor(() => expect(f.store.getState().objects.tokens.hero?.statblockPath).toBeUndefined());
    const hero = f.store.getState().objects.tokens.hero;
    expect(hero).toMatchObject({ x: 10, y: 20, imagePath: 'hero.png', name: 'Custom' });
    for (const key of ['statblockPath', 'statblockName', 'resources', 'difficulty', 'overriddenMax']) {
      expect(hero).not.toHaveProperty(key, expect.anything());
    }
    expect(f.store.getState().objects.tokens.plain).toMatchObject({ name: 'Hero' });
    expect(f.store.getState().objects.tokens.other).toMatchObject({ name: 'Custom', statblockPath: 'Hero.md' });

    // A statblock without a name, linked later, leaves the name as it is
    f.links.readStatblockRecord.mockResolvedValue({ fields: { hp: 20 } });
    f.link({ type: 'linked', tokenImagePath: 'hero.png', statblockPath: 'Nameless.md' });
    await vi.waitFor(() => expect(f.store.getState().objects.tokens.hero?.statblockPath).toBe('Nameless.md'));
    expect(f.store.getState().objects.tokens.hero).toMatchObject({ name: 'Custom' });
    f.sync.destroy();
  });

  it('reads current resource definitions and fills missing values without an undo step', async () => {
    const f = setup();
    f.store.getState().addTokens([character({ resources: { hp: { current: 2, max: 7 } } })]);
    const history = getHistoryStore(f.store)!;
    const before = history.getState().pastStates.length;
    f.setDefinitions([HP, STRESS]);
    f.sync.fillMissingResources();
    await vi.waitFor(() => expect(f.store.getState().objects.tokens.hero?.resources?.stress).toEqual({ current: 0, max: 6 }));
    expect(f.store.getState().objects.tokens.hero?.resources?.hp).toEqual({ current: 2, max: 7 });
    expect(history.getState().pastStates).toHaveLength(before);
    f.sync.destroy();
  });

  it('takes the maximum of a resource\'s new statblock field when the rules change, without an undo step (#615)', async () => {
    const f = setup();
    f.store.getState().addTokens([character({ resources: { hp: { current: 20, max: 20 } } })]);
    f.store.getState().addTokens([character({ id: 'manual', resources: { hp: { current: 2, max: 7 } }, overriddenMax: ['hp'] })]);
    const history = getHistoryStore(f.store)!;
    const before = history.getState().pastStates.length;
    f.sync.followRules();
    f.setDefinitions([{ ...HP, field: 'stress' }]);
    f.sync.followRules();
    await vi.waitFor(() => expect(f.store.getState().objects.tokens.hero?.resources?.hp).toEqual({ current: 6, max: 6 }));
    expect(f.store.getState().objects.tokens.manual?.resources?.hp).toEqual({ current: 2, max: 7 });
    expect(history.getState().pastStates).toHaveLength(before);
    f.sync.destroy();
  });

  it('reads no statblock again when rules change that read the same fields', async () => {
    const f = setup();
    f.store.getState().addTokens([character({ resources: { hp: { current: 20, max: 20 } } })]);
    f.sync.followRules();
    f.sync.followRules();
    await Promise.resolve();
    expect(f.links.readStatblockRecord).not.toHaveBeenCalled();
    f.sync.destroy();
  });

  it('does not initialize resources in a player view', () => {
    const f = setup(true);
    f.store.getState().addTokens([character()]);
    f.sync.fillMissingResources();
    expect(f.links.readStatblockRecord).not.toHaveBeenCalled();
    f.sync.destroy();
  });

  it('runs nothing it queued once the view is destroyed: no edit read, no link through the picture, no link change', async () => {
    const f = setup();
    f.store.getState().addTokens([character()]);
    f.links.readStatblockImage.mockReturnValue('new.png');
    f.links.findAssetByAnyPath.mockResolvedValue(tokenAsset());
    let read: (statblock: { fields: Record<string, unknown> }) => void = () => {};
    f.links.readStatblockRecord.mockImplementationOnce(() => new Promise((resolve) => { read = resolve; }));
    void f.change();
    void f.change();
    f.link({ type: 'linked', tokenImagePath: 'new.png', statblockPath: 'Hero.md' });
    await vi.waitFor(() => expect(f.links.readStatblockRecord).toHaveBeenCalled());

    f.sync.destroy();
    read({ fields: { name: 'Hero', hp: 20 } });
    await settled();

    expect(f.links.readStatblockRecord).toHaveBeenCalledTimes(1);
    expect(f.links.linkTokenToStatblock).not.toHaveBeenCalled();
    expect(f.store.getState().objects.tokens.hero).toMatchObject({ name: 'Custom' });
  });

  it('links no token the picture names once the view was destroyed while it looked the token up', async () => {
    const f = setup();
    f.links.readStatblockImage.mockReturnValue('new.png');
    let found: (asset: ReturnType<typeof tokenAsset>) => void = () => {};
    f.links.findAssetByAnyPath.mockImplementationOnce(() => new Promise((resolve) => { found = resolve; }));
    void f.change();
    await vi.waitFor(() => expect(f.links.findAssetByAnyPath).toHaveBeenCalled());

    f.sync.destroy();
    found(tokenAsset());
    await settled();

    expect(f.links.linkTokenToStatblock).not.toHaveBeenCalled();
  });

  it('removes its metadata and link listeners on destruction', () => {
    const f = setup();
    f.store.getState().addTokens([character()]);
    expect(f.links.listenerCount('link-changed')).toBe(1);
    f.sync.destroy();
    expect(f.app.metadataCache.offref).toHaveBeenCalledWith(f.ref);
    expect(f.links.listenerCount('link-changed')).toBe(0);
    f.link({ type: 'unlinked', tokenImagePath: 'hero.png', statblockPath: null });
    expect(f.store.getState().objects.tokens.hero).toMatchObject({ name: 'Custom' });
  });
});
