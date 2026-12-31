// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { createInMemoryApp, interceptWrites } from '../../mocks/inMemoryVault';

// Workers and canvases do not exist in jsdom; the conversion itself is covered by the image pipeline's tests.
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: convert, optimizeUpload: convert }));

/** The first bytes of a 2×3 PNG: enough for Atlas to read its header. */
function png(): ArrayBuffer {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 3]);
  return bytes.buffer;
}

const blob = (text: string): Blob => new Blob([text]);

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  convert.mockReset();
  convert.mockImplementation(async (file: File) => ({ image: blob(`converted:${file.type}`), thumbnail: blob('thumbnail'), preview: null }));
});

async function setup(): Promise<{ api: AtlasApi; assets: AssetService; files: Map<string, string>; collection: string; app: ReturnType<typeof createInMemoryApp>['app'] }> {
  const { app, files } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  return { api: createAtlasApi(app, () => app, '1.0.0'), assets, files, collection, app };
}

/** The art files in Atlas's assets folder. */
const storedArt = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/')).sort();

/** Has the next conversion run `meanwhile` before it answers, as another call would while a worker converts. */
function whileConverting(meanwhile: () => Promise<unknown>): void {
  convert.mockImplementationOnce(async (file: File) => {
    await meanwhile();
    return { image: blob(`converted:${file.type}`), thumbnail: blob('thumbnail'), preview: null };
  });
}

async function token(assets: AssetService, id: string): Promise<TokenAsset | null> {
  const asset = await assets.getAssetById(id);
  return asset?.type === 'token' ? asset : null;
}

describe('libraryTokens.create', () => {
  it('makes a library token in the collection, its art converted into the ring and written with a thumbnail', async () => {
    const { api, assets, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Marsh Warden', image: png(), statblockPath: 'Bestiary/Marsh Warden.md' });

    expect(convert).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/png' }), true);
    expect(made.imagePath).toMatch(/^atlas-vtt\/assets\/Marsh_Warden_.*\.webp$/);
    expect(files.get(made.imagePath)).toBe('converted:image/png');
    const record = await token(assets, made.id);
    expect(record).toMatchObject({
      name: 'Marsh Warden', collection, imagePath: made.imagePath, showRing: true, statblockPath: 'Bestiary/Marsh Warden.md', tags: [],
    });
    expect(record?.thumbnailPath && files.get(record.thumbnailPath)).toBe('thumbnail');
    expect(Object.isFrozen(made)).toBe(true);
  });

  it('rejects what is no token and a collection the library lacks, writing nothing', async () => {
    const { api, assets, collection } = await setup();
    const before = (await assets.getTokenAssets()).length;
    const refused = [
      null,
      { collectionId: collection, name: ' ', image: png() },
      { collectionId: collection, name: 'Hag', image: 'not bytes' },
      { collectionId: collection, name: 'Hag', image: new ArrayBuffer(16) },
      { collectionId: collection, name: 'Hag', image: png(), statblockPath: 'Bestiary/Hag.png' },
      { collectionId: collection, name: 'Hag', image: png(), statblockPath: '.md' },
      { collectionId: collection, name: 'Hag', image: png(), statblockPath: 'Bestiary/.md' },
      { collectionId: collection, name: 'Hag', image: png(), statblockPath: '../outside.md' },
      { collectionId: collection, name: 'Hag', image: png(), statblockPath: 'Bestiary/../../outside.md' },
      { collectionId: 'nowhere', name: 'Hag', image: png() },
    ];
    for (const input of refused) await expect(api.libraryTokens.create(input as never)).rejects.toThrow('libraryTokens.create');
    expect(convert).not.toHaveBeenCalled();
    expect((await assets.getTokenAssets()).length).toBe(before);
  });
});

describe('libraryTokens while the library changes', () => {
  it('makes no token, and no collection again, for a collection deleted while its art converted', async () => {
    const { api, assets, files, collection } = await setup();
    whileConverting(() => assets.deleteAssets([], { collections: [collection] }));
    await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() })).rejects.toThrow('no collection');
    expect((await assets.getCollections()).map((each) => each.id)).not.toContain(collection);
    expect(storedArt(files)).toEqual([]);
  });

  it('leaves no token in a collection deleted while the token was being written', async () => {
    const { api, assets, files, collection } = await setup();
    let deleting: Promise<unknown> = Promise.resolve();
    convert.mockImplementationOnce(async (file: File) => {
      const image = blob(`converted:${file.type}`);
      const bytes = image.arrayBuffer.bind(image);
      // The save's first read of the art: a delete of the collection starts as the token is written.
      image.arrayBuffer = async () => {
        deleting = assets.deleteAssets([], { collections: [collection] });
        return bytes();
      };
      return { image, thumbnail: blob('thumbnail'), preview: null };
    });
    await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() }).catch(() => null);
    await deleting;
    expect((await assets.getCollections()).map((each) => each.id)).not.toContain(collection);
    expect((await assets.getTokenAssets()).filter((each) => each.collection === collection)).toEqual([]);
    expect(storedArt(files)).toEqual([]);
  });

  it('resolves null and writes nothing for a token deleted while its new art converted', async () => {
    const { api, assets, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    whileConverting(() => assets.deleteAssets([made.id]));
    expect(await api.libraryTokens.update(made.id, { image: png() })).toBeNull();
    expect(storedArt(files)).toEqual([]);
  });

  it('leaves one art file for a token changed twice at once to art of another format', async () => {
    const { api, assets, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    convert.mockImplementation(async () => ({ image: new Blob([png()]), thumbnail: blob('thumbnail'), preview: null }));
    await Promise.all([api.libraryTokens.update(made.id, { image: png() }), api.libraryTokens.update(made.id, { image: png() })]);
    const stored = await token(assets, made.id);
    expect(storedArt(files).filter((path) => !path.includes('thumbnail'))).toEqual([stored?.imagePath]);
  });

  it('leaves a token the user\'s own picture, and no file of its own, where the record fails to save', async () => {
    const { api, assets, app, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    files.set('Art/hag.png', 'the user\'s picture');
    await assets.updateAsset(made.id, { imagePath: 'Art/hag.png' });
    const before = storedArt(files);
    interceptWrites(app.vault.adapter, 'write', (path) => {
      if (path.includes('assets-metadata.json')) throw new Error('disk full');
    });
    await expect(api.libraryTokens.update(made.id, { image: png() })).rejects.toThrow('disk full');
    expect((await token(assets, made.id))?.imagePath).toBe('Art/hag.png');
    expect(files.get('Art/hag.png')).toBe('the user\'s picture');
    expect(storedArt(files)).toEqual(before);
  });

  it('deletes the tokens it is given as one delete, so a failed save deletes none and a good one all', async () => {
    const { api, assets, app, collection } = await setup();
    const tokens = [await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() }), await api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png() })];
    let cacheWrites = 0;
    interceptWrites(app.vault.adapter, 'write', (path) => {
      if (path.includes('assets-metadata.json') && ++cacheWrites === 2) throw new Error('disk full');
    });
    vi.mocked(app.workspace.trigger).mockClear();
    await api.libraryTokens.remove(tokens.map((each) => each.id));
    expect(await Promise.all(tokens.map((each) => token(assets, each.id)))).toEqual([null, null]);
    expect(app.workspace.trigger).toHaveBeenCalledWith('atlas-vtt:refresh-assets');
  });
});

describe('libraryTokens.list', () => {
  it("names the collection's tokens with their art and note, and none of another collection", async () => {
    const { api, assets, collection } = await setup();
    const other = (await assets.createCollection('Allies')).id;
    const warden = await api.libraryTokens.create({ collectionId: collection, name: 'Marsh Warden', image: png(), statblockPath: 'Bestiary/Marsh Warden.md' });
    const hag = await api.libraryTokens.create({ collectionId: collection, name: 'Bog hag', image: png() });
    await api.libraryTokens.create({ collectionId: other, name: 'Scout', image: png() });

    const listed = await api.libraryTokens.list(collection);

    expect([...listed].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { id: hag.id, name: 'Bog hag', imagePath: hag.imagePath, tags: [], modifiedAt: expect.any(Number) },
      { id: warden.id, name: 'Marsh Warden', imagePath: warden.imagePath, tags: [], statblockPath: 'Bestiary/Marsh Warden.md', modifiedAt: expect.any(Number) },
    ]);
    expect(Object.isFrozen(listed) && listed.every((entry) => Object.isFrozen(entry))).toBe(true);
    expect(await api.libraryTokens.list(other)).toHaveLength(1);
  });

  it('names a token by the key it was made with, and when it was last changed', async () => {
    const { api, assets, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), key: 'books|1' });
    const [before] = await api.libraryTokens.list(collection);
    vi.spyOn(Date, 'now').mockReturnValue((before?.modifiedAt ?? 0) + 5);
    await assets.updateAsset(made.id, { name: 'Bog hag' });
    const [after] = await api.libraryTokens.list(collection);
    expect([before?.key, after?.key, after?.name, (after?.modifiedAt ?? 0) - (before?.modifiedAt ?? 0)]).toEqual(['books|1', 'books|1', 'Bog hag', 5]);
    for (const key of ['', 'x'.repeat(201), 7]) await expect(api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), key: key as never })).rejects.toThrow('libraryTokens.create');
  });

  it('makes a token a player character, and no longer one, and lists which are', async () => {
    const { api, assets, collection } = await setup();
    const stored = async (id: string): Promise<TokenAsset> => await assets.getAssetById(id) as TokenAsset;
    const listed = async (): Promise<(true | undefined)[]> => (await api.libraryTokens.list(collection)).map((token) => token.playerCharacter);
    const hero = await api.libraryTokens.create({ collectionId: collection, name: 'Hero', image: png(), playerCharacter: true });
    const rat = await api.libraryTokens.create({ collectionId: collection, name: 'Rat', image: png(), playerCharacter: false });
    expect([(await stored(hero.id)).playerCharacter, 'playerCharacter' in await stored(rat.id), await listed()]).toEqual([true, false, [true, undefined]]);

    await api.libraryTokens.update(hero.id, { name: 'Heroine' });
    expect((await stored(hero.id)).playerCharacter).toBe(true);
    await api.libraryTokens.update(hero.id, { playerCharacter: false });
    await api.libraryTokens.update(rat.id, { playerCharacter: true });
    expect([(await stored(hero.id)).playerCharacter, await listed()]).toEqual([undefined, [undefined, true]]);
  });

  it('refuses a player character mark that is neither true nor false, and changes nothing', async () => {
    const { api, assets, collection } = await setup();
    const hero = await api.libraryTokens.create({ collectionId: collection, name: 'Hero', image: png(), playerCharacter: true });
    for (const playerCharacter of ['yes', 1, null] as never[]) {
      await expect(api.libraryTokens.create({ collectionId: collection, name: 'Imp', image: png(), playerCharacter })).rejects.toThrow('playerCharacter is no boolean');
      await expect(api.libraryTokens.update(hero.id, { playerCharacter })).rejects.toThrow('playerCharacter is no boolean');
    }
    expect((await assets.getTokenAssets()).map((token) => [token.name, token.playerCharacter])).toEqual([['Hero', true]]);
  });

  it('gives a token whose picture is gone from the vault new art, and names where it lies', async () => {
    const { api, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    files.delete(made.imagePath);
    const updated = await api.libraryTokens.update(made.id, { image: png() });
    expect(updated && files.has(updated.imagePath)).toBe(true);
  });

  it('rejects a collection the library lacks and input that names none', async () => {
    const { api } = await setup();
    await expect(api.libraryTokens.list('nowhere')).rejects.toThrow('libraryTokens.list');
    await expect(api.libraryTokens.list(' ')).rejects.toThrow('libraryTokens.list');
    await expect(api.libraryTokens.list(7 as never)).rejects.toThrow('libraryTokens.list');
  });
});

describe('libraryTokens.remove', () => {
  it('deletes the tokens with their art and skips ids that name no token', async () => {
    const { api, assets, files, collection } = await setup();
    const kept = await api.libraryTokens.create({ collectionId: collection, name: 'Bog hag', image: png() });
    const gone = await api.libraryTokens.create({ collectionId: collection, name: 'Marsh Warden', image: png() });
    const thumbnail = (await token(assets, gone.id))?.thumbnailPath;

    await api.libraryTokens.remove([gone.id, 'token-unknown', collection]);
    expect(await token(assets, gone.id)).toBeNull();
    expect(files.has(gone.imagePath)).toBe(false);
    expect(thumbnail && files.has(thumbnail)).toBe(false);
    expect(await token(assets, kept.id)).not.toBeNull();
    expect(files.has(kept.imagePath)).toBe(true);
    await expect(api.libraryTokens.remove('token-1' as never)).rejects.toThrow('libraryTokens.remove');
  });
});

describe('libraryTokens.update', () => {
  const art = (image: Blob, thumbnail: string) => async () => ({ image, thumbnail: blob(thumbnail), preview: null });

  it('keeps the token and writes new art over its art file where the format stays, with the name and note it is given', async () => {
    const { api, assets, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Marsh Warden', image: png() });
    const thumbnail = (await token(assets, made.id))?.thumbnailPath;
    const encounter = await assets.createEncounter({ name: 'Bog', collection, tags: [], tokens: [{ id: made.id, name: 'Marsh Warden', imagePath: made.imagePath }] });
    convert.mockImplementationOnce(art(blob('new art'), 'new thumbnail'));

    const updated = await api.libraryTokens.update(made.id, { name: 'Bog Warden', image: png(), statblockPath: 'Bestiary/Bog Warden.md' });

    expect(updated).toEqual({ id: made.id, imagePath: made.imagePath });
    expect(convert).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'image/png' }), true);
    expect(files.get(made.imagePath)).toBe('new art');
    expect(await token(assets, made.id)).toMatchObject({ name: 'Bog Warden', imagePath: made.imagePath, thumbnailPath: thumbnail, statblockPath: 'Bestiary/Bog Warden.md' });
    expect(thumbnail && files.get(thumbnail)).toBe('new thumbnail');
    const stored = await assets.getAssetById(encounter.id);
    expect(stored?.type === 'encounter' && stored.tokens).toEqual([{ id: made.id, name: 'Bog Warden', imagePath: made.imagePath, statblockPath: 'Bestiary/Bog Warden.md' }]);
  });

  it('takes the note away with null, in the encounters that hold the token too', async () => {
    const { api, assets, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png(), statblockPath: 'Bestiary/Hag.md' });
    const encounter = await assets.createEncounter({ name: 'Bog', collection, tags: [], tokens: [{ id: made.id, name: 'Hag', imagePath: made.imagePath, statblockPath: 'Bestiary/Hag.md' }] });

    expect(await api.libraryTokens.update(made.id, { statblockPath: null })).toEqual({ id: made.id, imagePath: made.imagePath });

    expect(await token(assets, made.id)).not.toHaveProperty('statblockPath');
    const stored = await assets.getAssetById(encounter.id);
    expect(stored?.type === 'encounter' && stored.tokens.map(({ statblockPath }) => statblockPath)).toEqual([undefined]);
  });

  it('changes the name alone without converting or writing art', async () => {
    const { api, assets, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    convert.mockClear();

    expect(await api.libraryTokens.update(made.id, { name: 'Bog hag' })).toEqual({ id: made.id, imagePath: made.imagePath });
    expect(convert).not.toHaveBeenCalled();
    expect(files.get(made.imagePath)).toBe('converted:image/png');
    expect((await token(assets, made.id))?.name).toBe('Bog hag');
  });

  it('writes art of another format over its art file and renames the file after the format, as the token editor does', async () => {
    const { api, assets, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    convert.mockImplementation(art(new Blob([png()]), 'thumbnail'));

    const updated = await api.libraryTokens.update(made.id, { image: png() });

    const stem = made.imagePath.slice(0, made.imagePath.lastIndexOf('.'));
    expect(updated).toEqual({ id: made.id, imagePath: `${stem}.png` });
    expect(made.imagePath).not.toBe(`${stem}.png`);
    expect(files.has(made.imagePath)).toBe(false);
    expect(files.has(`${stem}.png`)).toBe(true);
    expect((await token(assets, made.id))?.imagePath).toBe(`${stem}.png`);
  });

  it('never writes over art outside Atlas\'s assets folder: the new art goes to a file of its own', async () => {
    const { api, assets, files, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    files.set('Art/hag.png', 'the user\'s picture');
    await assets.updateAsset(made.id, { imagePath: 'Art/hag.png' });

    const updated = await api.libraryTokens.update(made.id, { image: png() });

    expect(files.get('Art/hag.png')).toBe('the user\'s picture');
    expect(updated?.imagePath).toMatch(/^atlas-vtt\/assets\/Hag/);
    expect((await token(assets, made.id))?.imagePath).toBe(updated?.imagePath);
  });

  it('resolves null for an id that names no token and rejects input that is no change, converting nothing', async () => {
    const { api, assets, collection } = await setup();
    const made = await api.libraryTokens.create({ collectionId: collection, name: 'Hag', image: png() });
    convert.mockClear();

    expect(await api.libraryTokens.update('token-unknown', { name: 'Hag' })).toBeNull();
    expect(await api.libraryTokens.update(collection, { name: 'Hag' })).toBeNull();
    const refused = [null, {}, { name: ' ' }, { image: new ArrayBuffer(16) }, { image: 'not bytes' }, { statblockPath: 'Bestiary/Hag.png' },
      { statblockPath: '.md' }, { statblockPath: '../outside.md' }];
    for (const input of refused) await expect(api.libraryTokens.update(made.id, input as never)).rejects.toThrow('libraryTokens.update');
    await expect(api.libraryTokens.update(7 as never, { name: 'Hag' })).rejects.toThrow('libraryTokens.update');
    expect(convert).not.toHaveBeenCalled();
    expect((await token(assets, made.id))?.name).toBe('Hag');
  });
});
