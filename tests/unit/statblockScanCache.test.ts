// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { StatblockTokenImportService, clearStatblockScanCache } from '../../src/app/services/StatblockTokenImportService';
import { AssetService } from '../../src/app/services/AssetService';
import { TemplateLibrary } from '../../src/app/statblocks/library/TemplateLibrary';
import { createInMemoryApp, parseFrontmatter } from '../mocks/inMemoryVault';
import { MARSH_ID, MARSH_PATH, marshText } from './statblocks/library/templateTexts';

function createScanVault(initialFiles: Record<string, string>) {
  const state = createInMemoryApp({ files: initialFiles });
  const frontmatters = new Map<string, Record<string, unknown> | undefined>();
  const syncFrontmatter = (path: string): void => {
    const content = state.files.get(path);
    frontmatters.set(path, content ? parseFrontmatter(content) : undefined);
  };
  for (const path of state.files.keys()) syncFrontmatter(path);

  const originalWrite = state.app.vault.adapter.write;
  state.app.vault.adapter.write = vi.fn(async (path: string, content: string) => {
    await originalWrite(path, content);
    syncFrontmatter(path);
  });
  const originalCreate = state.app.vault.create;
  state.app.vault.create = vi.fn(async (path: string, content: string) => {
    const file = await originalCreate(path, content);
    syncFrontmatter(path);
    return file;
  });
  const originalRename = state.app.vault.rename;
  state.app.vault.rename = vi.fn(async (file, newPath: string) => {
    const oldPath = file.path;
    await originalRename(file, newPath);
    frontmatters.delete(oldPath);
    syncFrontmatter(newPath);
  });
  state.app.metadataCache.getFileCache = vi.fn((file: TFile) => {
    const fm = frontmatters.get(file.path);
    return fm ? { frontmatter: fm } : null;
  });
  const assets = AssetService.getInstance(state.app);
  return { ...state, assets, frontmatters, syncFrontmatter };
}

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
});

afterEach(() => {
  Reflect.deleteProperty(window, 'FantasyStatblocks');
});

describe('statblock scan reuse and invalidation', () => {
  it('reuses unchanged notes on a second scan without re-reading plain markdown files, and re-reads only edited notes', async () => {
    const { app, assets } = createScanVault({
      'Bestiary/Goblin.md': '---\nstatblock: true\natlas-template: builtin:generic-creature\nname: Goblin\nimage: Art/goblin.webp\n---\nBody',
      'Journal/Day 1.md': '# Just a journal note',
      'Journal/Day 2.md': '# Another journal note',
      'Art/goblin.webp': 'img',
    });
    const importer = new StatblockTokenImportService(app, assets);
    const first = await importer.scan();
    expect(first.map((row) => [row.path, row.name, row.status])).toEqual([['Bestiary/Goblin.md', 'Goblin', 'ready']]);
    expect(vi.mocked(app.vault.cachedRead)).toHaveBeenCalledTimes(2);

    vi.mocked(app.vault.cachedRead).mockClear();
    const second = await new StatblockTokenImportService(app, assets).scan();
    expect(second.map((row) => [row.path, row.name, row.status])).toEqual([['Bestiary/Goblin.md', 'Goblin', 'ready']]);
    expect(vi.mocked(app.vault.cachedRead)).not.toHaveBeenCalled();

    // Turning a plain note into an inline statblock re-reads only that modified file.
    await app.vault.adapter.write('Journal/Day 1.md', '```statblock\nname: Imp\nimage: Art/goblin.webp\n```');
    const third = await importer.scan();
    expect(vi.mocked(app.vault.cachedRead)).toHaveBeenCalledTimes(2);
    expect(third.map((row) => [row.path, row.name, row.status])).toEqual([
      ['Bestiary/Goblin.md', 'Goblin', 'ready'],
      ['Journal/Day 1.md', 'Imp', 'ready'],
    ]);

    // Clearing the cache forces a full re-read of plain notes again.
    vi.mocked(app.vault.cachedRead).mockClear();
    clearStatblockScanCache(app);
    await importer.scan();
    expect(vi.mocked(app.vault.cachedRead)).toHaveBeenCalled();
    TemplateLibrary.release(app);
  });

  it('reflects created/deleted tokens, switched collections, and newly added or removed linked images without re-reading notes', async () => {
    const { app, assets } = createScanVault({
      'Bestiary/Ogre.md': '---\nstatblock: true\natlas-template: builtin:generic-creature\nname: Ogre\nimage: Art/ogre.webp\n---\n',
      'Journal/Note.md': 'Plain text',
    });
    await assets.initialize();
    await assets.createCollection('Campaign');
    const importer = new StatblockTokenImportService(app, assets);

    // Initially missing its image.
    expect((await importer.scan(undefined, undefined, 'Default')).map((r) => [r.path, r.status])).toEqual([
      ['Bestiary/Ogre.md', 'missing-image'],
    ]);
    vi.mocked(app.vault.cachedRead).mockClear();

    // Adding the linked image makes it ready with zero note reads.
    await app.vault.create('Art/ogre.webp', 'bytes');
    expect((await importer.scan(undefined, undefined, 'Default')).map((r) => [r.path, r.status, r.imagePath])).toEqual([
      ['Bestiary/Ogre.md', 'ready', 'Art/ogre.webp'],
    ]);
    expect(vi.mocked(app.vault.cachedRead)).not.toHaveBeenCalled();

    // Adding a token marks it imported in Default and names Default when scanning Campaign.
    const token = await assets.addTokenAsset({ name: 'Ogre', imagePath: 'atlas-vtt/assets/ogre.webp', statblockPath: 'Bestiary/Ogre.md', tags: [], collection: 'Default' });
    expect((await importer.scan(undefined, undefined, 'Default'))[0]).toMatchObject({ status: 'imported' });
    expect((await importer.scan(undefined, undefined, 'Campaign'))[0]).toMatchObject({ status: 'ready', otherCollections: ['Default'] });

    // Deleting the token makes it ready in Default again.
    await assets.deleteAsset(token.id);
    expect((await importer.scan(undefined, undefined, 'Default'))[0]).toMatchObject({ status: 'ready' });
    expect(vi.mocked(app.vault.cachedRead)).not.toHaveBeenCalled();

    // Removing the linked image makes it missing-image again.
    await app.vault.adapter.remove('Art/ogre.webp');
    expect((await importer.scan(undefined, undefined, 'Default'))[0]).toMatchObject({ status: 'missing-image' });
    TemplateLibrary.release(app);
  });

  it('invalidates Fantasy Statblocks entries when the bestiary changes, and drops deleted notes', async () => {
    const { app, assets } = createScanVault({
      'Bestiary/Wolf.md': '---\nstatblock: true\nname: Wolf\nimage: Art/wolf.webp\n---\n',
      'Art/wolf.webp': 'img',
      'Art/dire-wolf.webp': 'img',
    });
    let creatures = [{ path: 'Bestiary/Wolf.md', name: 'Wolf', image: 'Art/wolf.webp' }];
    Object.assign(window, {
      FantasyStatblocks: {
        isResolved: () => true,
        getBestiaryCreatures: () => creatures,
        hasCreature: () => false,
      },
    });
    const importer = new StatblockTokenImportService(app, assets);
    expect((await importer.scan())[0]).toMatchObject({ name: 'Wolf', imagePath: 'Art/wolf.webp' });

    // Bestiary updates with a new creature object for the same unchanged note file.
    creatures = [{ path: 'Bestiary/Wolf.md', name: 'Dire Wolf', image: 'Art/dire-wolf.webp' }];
    expect((await importer.scan())[0]).toMatchObject({ name: 'Dire Wolf', imagePath: 'Art/dire-wolf.webp' });

    // Deleting the note removes it from subsequent scans.
    await app.vault.adapter.remove('Bestiary/Wolf.md');
    expect(await importer.scan()).toEqual([]);
  });

  it('re-reads native notes when their custom template changes', async () => {
    const { app, assets } = createScanVault({
      'Bestiary/Stag.md': `---\nstatblock: true\natlas-template: ${MARSH_ID}\ntitle: Great Stag\nimage: Art/stag.webp\n---\n`,
      'Art/stag.webp': 'img',
      [MARSH_PATH]: marshText(),
    });
    const library = TemplateLibrary.forApp(app);
    const importer = new StatblockTokenImportService(app, assets);
    // Before `title` carries the `name` meaning, the candidate falls back to the file basename.
    expect((await importer.scan())[0]).toMatchObject({ name: 'Stag', layoutName: 'Marsh creature' });

    const parsed = JSON.parse(marshText()) as { fields: Array<Record<string, unknown>> };
    const withTitleMeaning = JSON.stringify({
      ...parsed,
      fields: [{ key: 'title', label: 'Title', type: 'text', meaning: 'display-name' }, ...parsed.fields.filter((f) => f.meaning !== 'display-name')],
    });
    await app.vault.adapter.write(MARSH_PATH, withTitleMeaning);
    library.recordWrite(MARSH_PATH, withTitleMeaning);
    expect((await importer.scan())[0]).toMatchObject({ name: 'Great Stag', layoutName: 'Marsh creature' });
    TemplateLibrary.release(app);
  });
});
