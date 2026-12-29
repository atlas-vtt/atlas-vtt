import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { AssetRegistrationUncertainError } from '../../src/app/services/assetRegistrationRecovery';
import { SettingsService } from '../../src/app/services/SettingsService';
import { hasBestiaryTokens, installBestiaryTokens } from '../../src/app/services/stockPacks/bestiaryTokens';
import { StockPackError, type PackedFile } from '../../src/app/services/stockPacks/verifiedFetch';
import { sha256 } from '../../src/app/utils/hashing';
import { createInMemoryApp, interceptWrites, type InMemoryApp } from '../mocks/inMemoryVault';

const HOST = 'https://assets.atlas-vtt.dev/starter/bestiary-3/';

beforeEach(() => AssetService.resetInstance());

async function setup(): Promise<{ vault: InMemoryApp; assets: AssetService; settings: SettingsService }> {
  const vault = createInMemoryApp();
  const settings = new SettingsService(vault.app);
  await settings.initialize();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  return { vault, assets, settings };
}

const bytesOf = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer;

async function described(key: string, bytes: ArrayBuffer): Promise<PackedFile> {
  return { key, bytes: bytes.byteLength, sha256: await sha256(bytes) };
}

/** A pack of its own, since the real manifest's hash names the hosted one; `edit` changes the manifest before it is pinned. */
async function packOf(names: readonly string[] | Readonly<Record<string, string>>, edit: (manifest: Record<string, unknown>) => void = () => undefined): Promise<{ served: Map<string, ArrayBuffer>; manifest: PackedFile }> {
  const served = new Map<string, ArrayBuffer>();
  const credits = bytesOf('# Bestiary tokens\n\nArt by Oozejar, CC BY-SA 4.0.\n');
  served.set('credits.md', credits);
  const tokens = [];
  const tagged = Array.isArray(names) ? Object.fromEntries(names.map((name) => [name, 'Beasts'])) : names;
  for (const [name, tag] of Object.entries(tagged)) {
    const key = `${name.toLowerCase().replace(/ /g, '-')}.webp`;
    const image = bytesOf(`RIFF____WEBPVP8 ${name}`);
    served.set(key, image);
    tokens.push({ ...(await described(key, image)), name, tags: [tag] });
  }
  const manifest: Record<string, unknown> = { format: 2, credits: await described('credits.md', credits), tokens };
  edit(manifest);
  const json = bytesOf(JSON.stringify(manifest));
  served.set('manifest.json', json);
  return { served, manifest: await described('manifest.json', json) };
}

const STATBLOCKS_5E = 'https://assets.atlas-vtt.dev/starter/statblocks-5e-3/';

/** Serves the tokens' files by name, and other hosts' files by their whole address. */
const serving = (served: Map<string, ArrayBuffer>) => vi.fn(async (url: string): Promise<ArrayBuffer> => {
  const bytes = url.startsWith(HOST) ? served.get(url.slice(HOST.length)) : served.get(url);
  if (!bytes) throw new Error(`404 ${url}`);
  return bytes;
});

const noteText = (name: string, size: string): string => `---\nstatblock: true\natlas-template: "builtin:5e-2024-monster"\nname: "${name}"\nsize: "${size}"\nimage: ""\n---\n\nCredit.\n`;

/** A 5E set of its own for `served`, giving the named tokens a note each. */
async function statblocksFor(served: Map<string, ArrayBuffer>, notes: Readonly<Record<string, { name: string; size: string }>>, edit: (data: Record<string, unknown>) => void = () => undefined): Promise<PackedFile> {
  const entries = [];
  for (const [token, { name, size }] of Object.entries(notes)) {
    const key = `${token}.md`;
    const text = bytesOf(noteText(name, size));
    served.set(STATBLOCKS_5E + key, text);
    entries.push({ ...(await described(key, text)), token, name });
  }
  const data: Record<string, unknown> = { format: 1, notes: entries };
  edit(data);
  const json = bytesOf(JSON.stringify(data));
  served.set(`${STATBLOCKS_5E}manifest.json`, json);
  return described('manifest.json', json);
}

describe('the bestiary tokens', () => {
  it('join the collection with the tags the pack gives them, and a note that credits the art', async () => {
    const { vault, assets, settings } = await setup();
    const collection = assets.getDefaultCollectionId();
    const { served, manifest } = await packOf({ 'Black Dragon': 'Dragons', Wolf: 'Beasts', Wizard: 'Class' });
    const steps: number[] = [];

    expect(await installBestiaryTokens(vault.app, assets, assets.getDefaultCollectionId(), { fetch: serving(served), manifest, onStep: (share) => steps.push(share) })).toBe(3);

    const tokens = await assets.getAssets(collection, 'token');
    const pack = tokens.filter((token) => token.id.startsWith('token-bestiary-'));
    const { uid } = (await assets.getCollection(collection))!;
    expect(pack.map((token) => [token.id, token.name, token.tags]).sort()).toEqual([
      [`token-bestiary-${uid}-black-dragon`, 'Black Dragon', ['Dragons']],
      [`token-bestiary-${uid}-wizard`, 'Wizard', ['Class']],
      [`token-bestiary-${uid}-wolf`, 'Wolf', ['Beasts']],
    ]);
    expect((await assets.getCollectionTags(collection, 'tokens')).map((tag) => tag.name).sort()).toEqual(['Beasts', 'Class', 'Dragons']);
    for (const token of pack) {
      expect(token.showRing).toBe(true);
      expect(vault.files.has(token.imagePath)).toBe(true);
    }
    const notes = await assets.getAssets(collection, 'note');
    expect(notes.map((note) => note.name)).toEqual(['Starter token credits']);
    expect(vault.files.get(`atlas-vtt/collections/${collection}/notes/Starter token credits.md`)).toContain('Oozejar');
    expect(steps[0]).toBe(0);
    expect(steps.at(-1)).toBe(1);
    expect(await hasBestiaryTokens(assets, collection)).toBe(true);
    expect(settings.get('onboarding').tokenImported).toBe(false);
    expect(vault.app.workspace.trigger).toHaveBeenCalledWith('atlas-vtt:refresh-assets');
  });

  it('writes nothing when a file is not the one the manifest names, or the manifest not the pinned one', async () => {
    const { vault, assets } = await setup();
    const { served, manifest } = await packOf(['Wolf']);
    const files = vault.files.size;

    served.set('wolf.webp', bytesOf('RIFF____WEBPVP8 Wolg'));
    await expect(installBestiaryTokens(vault.app, assets, assets.getDefaultCollectionId(), { fetch: serving(served), manifest })).rejects.toBeInstanceOf(StockPackError);
    await expect(installBestiaryTokens(vault.app, assets, assets.getDefaultCollectionId(), { fetch: serving(served), manifest: { ...manifest, sha256: '0'.repeat(64) } })).rejects.toBeInstanceOf(StockPackError);

    expect(vault.files.size).toBe(files);
    expect(await hasBestiaryTokens(assets, assets.getDefaultCollectionId())).toBe(false);
  });

  it('takes no tag a tag cannot be', async () => {
    const { vault, assets } = await setup();
    const { served, manifest } = await packOf({ Wolf: '' });
    await expect(installBestiaryTokens(vault.app, assets, assets.getDefaultCollectionId(), { fetch: serving(served), manifest })).rejects.toThrow('tags it cannot have');
  });

  it('takes no file name that could leave its folder', async () => {
    const { vault, assets } = await setup();
    const { served, manifest } = await packOf(['Wolf'], (data) => {
      (data.tokens as { key: string }[])[0]!.key = '../wolf.webp';
    });
    await expect(installBestiaryTokens(vault.app, assets, assets.getDefaultCollectionId(), { fetch: serving(served), manifest })).rejects.toThrow('does not describe');
  });

  it('adds only what the library lacks, so a second download duplicates nothing', async () => {
    const { vault, assets } = await setup();
    const { served, manifest } = await packOf(['Wolf', 'Bear']);
    const collection = assets.getDefaultCollectionId();
    await installBestiaryTokens(vault.app, assets, collection, { fetch: serving(served), manifest });
    await assets.deleteAsset(`token-bestiary-${(await assets.getCollection(collection))!.uid}-wolf`);

    expect(await installBestiaryTokens(vault.app, assets, assets.getDefaultCollectionId(), { fetch: serving(served), manifest })).toBe(1);
    expect(await installBestiaryTokens(vault.app, assets, assets.getDefaultCollectionId(), { fetch: serving(served), manifest })).toBe(0);
    const names = (await assets.getTokenAssets()).filter((token) => token.id.startsWith('token-bestiary-')).map((token) => token.name);
    expect(names.sort()).toEqual(['Bear', 'Wolf']);
    expect((await assets.getAssets(assets.getDefaultCollectionId(), 'note'))).toHaveLength(1);
  });

  it('go into the collection asked for, and each collection can hold its own set', async () => {
    const { vault, assets } = await setup();
    await assets.createCollection('Monsters');
    const { served, manifest } = await packOf(['Wolf']);

    expect(await installBestiaryTokens(vault.app, assets, 'Monsters', { fetch: serving(served), manifest })).toBe(1);
    expect((await assets.getAssets('Monsters', 'token')).map((token) => token.name)).toEqual(['Wolf']);
    expect(vault.files.has('atlas-vtt/collections/Monsters/notes/Starter token credits.md')).toBe(true);
    expect(await hasBestiaryTokens(assets, 'Monsters')).toBe(true);
    expect(await hasBestiaryTokens(assets, assets.getDefaultCollectionId())).toBe(false);

    expect(await installBestiaryTokens(vault.app, assets, assets.getDefaultCollectionId(), { fetch: serving(served), manifest })).toBe(1);
    expect(await hasBestiaryTokens(assets, assets.getDefaultCollectionId())).toBe(true);
  });

  it('come with the chosen statblocks, each linked to its token by its art, the token sized by the creature', async () => {
    const { vault, assets } = await setup();
    const collection = assets.getDefaultCollectionId();
    const { served, manifest } = await packOf({ 'Black Dragon': 'Dragons', Wolf: 'Beasts' });
    const statblockManifest = await statblocksFor(served, { 'black-dragon': { name: 'Adult Black Dragon', size: 'Huge' } });

    await installBestiaryTokens(vault.app, assets, collection, { fetch: serving(served), manifest, statblocks: '5e', statblockManifest });

    const tokens = await assets.getAssets(collection, 'token');
    const dragon = tokens.find((token) => token.name === 'Black Dragon')!;
    expect(dragon.statblockPath).toBe(`atlas-vtt/collections/${collection}/statblocks/Adult Black Dragon.md`);
    // Huge spans three cells: multiplier 2 (2n - 1 cells).
    expect(dragon.size).toBe(2);
    const text = vault.files.get(dragon.statblockPath!)!;
    expect(text).toContain(`image: ${JSON.stringify(dragon.imagePath)}`);
    expect(text).not.toContain('image: ""');
    const wolf = tokens.find((token) => token.name === 'Wolf')!;
    expect(wolf.statblockPath).toBeUndefined();
    expect(wolf.size).toBeUndefined();
  });

  it('writes nothing when a statblock is not the one its manifest names, or names a file it cannot be', async () => {
    const { vault, assets } = await setup();
    const collection = assets.getDefaultCollectionId();
    const { served, manifest } = await packOf(['Wolf']);
    const statblockManifest = await statblocksFor(served, { wolf: { name: 'Wolf', size: 'Medium' } });
    served.set(`${STATBLOCKS_5E}wolf.md`, bytesOf(noteText('Wolg', 'Medium')));
    const files = vault.files.size;
    await expect(installBestiaryTokens(vault.app, assets, collection, { fetch: serving(served), manifest, statblocks: '5e', statblockManifest })).rejects.toBeInstanceOf(StockPackError);

    const escaping = await statblocksFor(served, { wolf: { name: '../Wolf', size: 'Medium' } });
    await expect(installBestiaryTokens(vault.app, assets, collection, { fetch: serving(served), manifest, statblocks: '5e', statblockManifest: escaping })).rejects.toThrow('does not describe');
    expect(vault.files.size).toBe(files);
    expect(await hasBestiaryTokens(assets, collection)).toBe(false);
  });

  it('takes back every image and statblock it wrote when the index cannot be saved', async () => {
    const { vault, assets } = await setup();
    const collection = assets.getDefaultCollectionId();
    const { served, manifest } = await packOf(['Wolf', 'Black Dragon']);
    const statblockManifest = await statblocksFor(served, { wolf: { name: 'Wolf', size: 'Medium' } });
    const before = [...vault.files.keys()].sort();
    const restore = interceptWrites(vault.app.vault.adapter, 'write', (path, content) => {
      if (path.includes('assets-metadata.json') && String(content).includes('token-bestiary-')) throw new Error('Disk full');
    });

    await expect(installBestiaryTokens(vault.app, assets, collection, { fetch: serving(served), manifest, statblocks: '5e', statblockManifest })).rejects.toThrow('Disk full');

    restore();
    expect(vault.app.vault.createBinary).toHaveBeenCalledTimes(2);
    expect([...vault.files.keys()].filter((path) => !path.endsWith('.json')).sort()).toEqual(before.filter((path) => !path.endsWith('.json')));
    expect(await hasBestiaryTokens(assets, collection)).toBe(false);
  });

  it('keeps the images and statblocks it wrote when the save cannot be checked, since it may have committed', async () => {
    const { vault, assets } = await setup();
    const collection = assets.getDefaultCollectionId();
    const { served, manifest } = await packOf(['Wolf', 'Black Dragon']);
    const statblockManifest = await statblocksFor(served, { wolf: { name: 'Wolf', size: 'Medium' } });
    let refused = false;
    const restore = interceptWrites(vault.app.vault.adapter, 'write', (path, content) => {
      if (!path.includes('assets-metadata.json') || !String(content).includes('token-bestiary-')) return;
      refused = true;
      throw new Error('Disk full');
    });
    const read = vi.spyOn(vault.app.vault.adapter, 'read');
    const readForReal = read.getMockImplementation()!;
    read.mockImplementation(async (path) => {
      if (refused) throw new Error('Storage unavailable');
      return readForReal(path);
    });

    await expect(installBestiaryTokens(vault.app, assets, collection, { fetch: serving(served), manifest, statblocks: '5e', statblockManifest })).rejects.toBeInstanceOf(AssetRegistrationUncertainError);

    restore();
    read.mockImplementation(readForReal);
    const written = vi.mocked(vault.app.vault.createBinary).mock.calls.map(([path]) => path);
    expect(written).toHaveLength(2);
    expect(written.every((path) => vault.files.has(path))).toBe(true);
    expect(vault.files.has(`atlas-vtt/collections/${collection}/statblocks/Wolf.md`)).toBe(true);
  });

  it('give a statblock a free name where one of that name lies in the collection already', async () => {
    const { vault, assets } = await setup();
    const collection = assets.getDefaultCollectionId();
    await vault.app.vault.create(`atlas-vtt/collections/${collection}/statblocks/Wolf.md`, 'mine');
    const { served, manifest } = await packOf(['Wolf']);
    const statblockManifest = await statblocksFor(served, { wolf: { name: 'Wolf', size: 'Medium' } });
    await installBestiaryTokens(vault.app, assets, collection, { fetch: serving(served), manifest, statblocks: '5e', statblockManifest });
    expect(vault.files.get(`atlas-vtt/collections/${collection}/statblocks/Wolf.md`)).toBe('mine');
    expect((await assets.getAssets(collection, 'token'))[0]?.statblockPath).toBe(`atlas-vtt/collections/${collection}/statblocks/Wolf-2.md`);
  });
});

it('installs the crop, editable whole art and vellum separately, keeping statblock links and existing tokens', async () => {
  const { vault, assets } = await setup();
  const collection = assets.getDefaultCollectionId();
  const { served, manifest: flat } = await packOf(['Wolf']);
  await installBestiaryTokens(vault.app, assets, collection, { fetch: serving(served), manifest: flat });
  const [wolf] = await assets.getAssets(collection, 'token');
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const part of ['crop', 'art', 'vellum']) zip.file(`${part}.webp`, bytesOf(`RIFF____WEBPVP8 ${part}`));
  const bytes = await zip.generateAsync({ type: 'arraybuffer' });
  const tokens = [];
  for (const [name, width, vellum] of [['Wolf', 100, true], ['Dragon', 135, true], ['Cleric', undefined, '#2e2a27']] as const) {
    const key = `${name.toLowerCase()}.zip`;
    served.set(key, bytes);
    tokens.push({ ...await described(key, bytes), name, tags: [], ...(width && { at: 15, width, erasures: [[420, 10, -4000]], scale: 1.95, x: 0.02, y: -0.07 }), vellum });
  }
  const credits = await described('credits.md', served.get('credits.md')!);
  const json = bytesOf(JSON.stringify({ format: 3, scale: 1.44, credits, tokens }));
  served.set('manifest.json', json);
  const manifest = await described('manifest.json', json);
  const statblockManifest = await statblocksFor(served, { dragon: { name: 'Dragon', size: 'Large' } });
  const options = { fetch: serving(served), manifest, statblocks: '5e' as const, statblockManifest };
  expect(await installBestiaryTokens(vault.app, assets, collection, options)).toBe(2);
  const added = await assets.getAssets(collection, 'token');
  expect(added.find((token) => token.name === 'Wolf')).toEqual(wolf);
  const dragon = added.find((token) => token.name === 'Dragon')!;
  expect(dragon.look).toMatchObject({ art: { scale: 1.95, x: 0.02, y: -0.07 }, background: { vellum: true }, over: { at: 15, width: 135, erasures: [[420, 10, -4000]] }, depth: true });
  const cleric = added.find((token) => token.name === 'Cleric')!;
  expect(cleric.look).toMatchObject({ art: { scale: 1.44, x: 0, y: 0 }, background: { vellum: '#2e2a27' }, depth: true });
  expect(cleric.look).not.toHaveProperty('over');
  expect(vault.files.get(dragon.statblockPath!)).toContain(dragon.imagePath);
  const back = dragon.look?.background;
  const paths = [dragon.imagePath, dragon.look?.art?.picture, back && 'picture' in back ? back.picture : undefined];
  const pictures = await Promise.all(paths.map(async (path) => vault.app.vault.adapter.readBinary(path!)));
  expect(pictures.map((picture) => new TextDecoder().decode(picture))).toEqual(['RIFF____WEBPVP8 crop', 'RIFF____WEBPVP8 art', 'RIFF____WEBPVP8 vellum']);
  expect(await installBestiaryTokens(vault.app, assets, collection, options)).toBe(0);
});
