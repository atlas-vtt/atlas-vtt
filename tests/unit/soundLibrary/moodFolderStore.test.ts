import { afterEach, describe, expect, it } from 'vitest';
import { TFile } from 'obsidian';
import { MoodFolderStore } from '../../../src/app/soundLibrary/MoodFolderStore';
import { MOOD_FOLDERS_FILE, moodFoldersFileText } from '../../../src/app/soundLibrary/moodFolderMeta';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const stores: InMemoryApp[] = [];

async function open(files: Record<string, string> = {}): Promise<{ vault: InMemoryApp; store: MoodFolderStore }> {
  const vault = createInMemoryApp({ files });
  stores.push(vault);
  const store = MoodFolderStore.forApp(vault.app);
  await store.whenLoaded();
  return { vault, store };
}

function fileAt(vault: InMemoryApp, path: string): TFile {
  const target = new TFile(path);
  target.stat = { ctime: 0, mtime: 0, size: (vault.files.get(path) ?? '').length };
  return target;
}

afterEach(() => {
  for (const vault of stores.splice(0)) MoodFolderStore.release(vault.app);
});

describe('MoodFolderStore', () => {
  it('reads the looks saved in the vault and answers none for a folder without one', async () => {
    const look = { cover: 'covers/battle.png', icon: 'castle' as const, tone: 'or' };
    const { store } = await open({ [MOOD_FOLDERS_FILE]: moodFoldersFileText({ battle: look }) });
    expect(store.all()).toEqual({ battle: look });
    expect(store.lookOf('battle')).toEqual(look);
    expect(store.lookOf('none')).toEqual({});
  });

  it('reads a broken or misshapen file as no looks', async () => {
    for (const text of ['{ not json', JSON.stringify({ folders: [] }), JSON.stringify({ folders: { a: { icon: 'nothing' } } })]) {
      const { store } = await open({ [MOOD_FOLDERS_FILE]: text });
      expect(store.all()).toEqual({});
    }
  });

  it('saves a look, writes the folder file, and removes it when the look is emptied', async () => {
    const { vault, store } = await open();
    store.saveLook('battle', { cover: '  https://example.test/a.png  ', icon: 'castle', tone: 'or' });
    await store.flush();
    expect(store.lookOf('battle')).toEqual({ cover: 'https://example.test/a.png', icon: 'castle', tone: 'or' });
    expect(JSON.parse(vault.files.get(MOOD_FOLDERS_FILE) ?? '{}')).toMatchObject({
      format: 1,
      folders: { battle: { cover: 'https://example.test/a.png', icon: 'castle', tone: 'or' } },
    });
    store.saveLook('battle', {});
    await store.flush();
    expect(store.all()).toEqual({});
    expect(JSON.parse(vault.files.get(MOOD_FOLDERS_FILE) ?? '{}')).toMatchObject({ folders: {} });
  });

  it('notifies listeners and follows another device: created, changed and deleted', async () => {
    const { vault, store } = await open();
    let heard = 0;
    const stop = store.onChange(() => { heard++; });

    vault.files.set(MOOD_FOLDERS_FILE, moodFoldersFileText({ tavern: { tone: 'azure' } }));
    vault.emit('create', fileAt(vault, MOOD_FOLDERS_FILE));
    await expect.poll(() => store.lookOf('tavern')).toEqual({ tone: 'azure' });

    vault.files.set(MOOD_FOLDERS_FILE, moodFoldersFileText({}));
    vault.emit('modify', fileAt(vault, MOOD_FOLDERS_FILE));
    await expect.poll(() => store.all()).toEqual({});

    vault.files.delete(MOOD_FOLDERS_FILE);
    vault.emit('delete', fileAt(vault, MOOD_FOLDERS_FILE));
    expect(store.lookOf('tavern')).toEqual({});
    expect(heard).toBeGreaterThan(0);
    stop();
  });
});
