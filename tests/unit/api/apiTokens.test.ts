// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Workers and canvases do not exist in jsdom; the conversion itself is covered by the image pipeline's tests.
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertTokenArt: convert }));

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

async function setup(): Promise<{ api: AtlasApi; assets: AssetService; files: Map<string, string>; collection: string }> {
  const { app, files } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  return { api: createAtlasApi(app, () => app, '1.0.0'), assets, files, collection };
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

describe('libraryTokens.list', () => {
  it("names the collection's tokens with their art and note, and none of another collection", async () => {
    const { api, assets, collection } = await setup();
    const other = (await assets.createCollection('Allies')).id;
    const warden = await api.libraryTokens.create({ collectionId: collection, name: 'Marsh Warden', image: png(), statblockPath: 'Bestiary/Marsh Warden.md' });
    const hag = await api.libraryTokens.create({ collectionId: collection, name: 'Bog hag', image: png() });
    await api.libraryTokens.create({ collectionId: other, name: 'Scout', image: png() });

    const listed = await api.libraryTokens.list(collection);

    expect([...listed].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { id: hag.id, name: 'Bog hag', imagePath: hag.imagePath },
      { id: warden.id, name: 'Marsh Warden', imagePath: warden.imagePath, statblockPath: 'Bestiary/Marsh Warden.md' },
    ]);
    expect(Object.isFrozen(listed) && listed.every((entry) => Object.isFrozen(entry))).toBe(true);
    expect(await api.libraryTokens.list(other)).toHaveLength(1);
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
