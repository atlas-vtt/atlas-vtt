import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { AssetThumbnailService } from '../../src/app/services/AssetThumbnailService';
import { AssetRegistrationUncertainError } from '../../src/app/services/assetRegistrationRecovery';
import { ArtBatch, replaceStoredArt } from '../../src/app/services/storedArt';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const text = (value: string): number[] => [...value].map((c) => c.charCodeAt(0));
const png = new Uint8Array([0x89, ...text('PNG\r\n\x1a\n'), 0, 0, 0, 13, ...text('IHDR'), 0, 0, 1, 0, 0, 0, 1, 0]).buffer;
const webp = new Uint8Array([...text('RIFF'), 100, 0, 0, 0, ...text('WEBPVP8 '), 10, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, 0, 1, 0, 1]).buffer;
const thumbnail = (): Blob => new Blob([webp]);

beforeEach(() => AssetService.resetInstance());

function setup(): { vault: InMemoryApp; thumbnails: AssetThumbnailService; stored: () => string[] } {
  const vault = createInMemoryApp();
  const thumbnails = new AssetThumbnailService(vault.app, AssetService.getInstance(vault.app));
  const stored = (): string[] => [...vault.files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/')).sort();
  return { vault, thumbnails, stored };
}

describe('art for new assets', () => {
  it('is stored under a unique name in the format of its bytes, with a thumbnail only where one is asked for', async () => {
    const { vault, thumbnails, stored } = setup();
    const batch = new ArtBatch<string>(vault.app, thumbnails);

    const goblin = await batch.write({ name: 'Goblin King', bytes: png, thumbnail: thumbnail() });
    const wolf = await batch.write({ name: 'Wolf', bytes: webp });

    expect(goblin.imagePath).toMatch(/^atlas-vtt\/assets\/Goblin_King_\d+_[a-z0-9]+\.png$/);
    expect(goblin.thumbnailPath).toMatch(/^atlas-vtt\/assets\/thumbnails\/Goblin_King_.+\.webp$/);
    expect(wolf.thumbnailPath).toBeUndefined();
    expect(stored()).toEqual([goblin.imagePath, goblin.thumbnailPath, wolf.imagePath].sort());
  });

  it('makes no thumbnail in a batch without a place for them', async () => {
    const { vault, stored } = setup();
    const art = await new ArtBatch<string>(vault.app, null).write({ name: 'Wolf', bytes: webp, thumbnail: thumbnail() });
    expect(art.thumbnailPath).toBeUndefined();
    expect(stored()).toEqual([art.imagePath]);
  });

  it('is registered with the records added since the last save, and stays', async () => {
    const { vault, thumbnails, stored } = setup();
    const batch = new ArtBatch<string>(vault.app, thumbnails);
    await batch.write({ name: 'Goblin', bytes: png, thumbnail: thumbnail() });
    batch.add('goblin');
    batch.add('wolf');
    const save = vi.fn(async (records: readonly string[]) => records.length);

    expect(await batch.register(save)).toBe(2);

    expect(save).toHaveBeenCalledWith(['goblin', 'wolf']);
    expect(batch.pending).toEqual([]);
    expect(await batch.discard()).toEqual([]);
    expect(stored()).toHaveLength(2);
  });

  it('is taken back with its thumbnail and every file held with it when the save fails for certain', async () => {
    const { vault, thumbnails, stored } = setup();
    const batch = new ArtBatch<string>(vault.app, thumbnails);
    await batch.write({ name: 'Goblin', bytes: png, thumbnail: thumbnail() });
    await vault.app.vault.create('atlas-vtt/collections/Default/statblocks/Goblin.md', 'note');
    batch.hold('atlas-vtt/collections/Default/statblocks/Goblin.md');
    batch.add('goblin');

    await expect(batch.register(async () => { throw new Error('Disk full'); })).rejects.toThrow('Disk full');

    expect(stored()).toEqual([]);
    expect(vault.files.has('atlas-vtt/collections/Default/statblocks/Goblin.md')).toBe(false);
    expect(batch.pending).toEqual([]);
  });

  it('keeps art that asks to stay, and takes back its thumbnail', async () => {
    const { vault, thumbnails, stored } = setup();
    const batch = new ArtBatch<string>(vault.app, thumbnails);
    const map = await batch.write({ name: 'Crypt', bytes: png, thumbnail: thumbnail(), keepArtIfUnsaved: true });

    await expect(batch.register(async () => { throw new Error('Disk full'); })).rejects.toThrow('Disk full');

    expect(stored()).toEqual([map.imagePath]);
  });

  it('stays, with its thumbnail, when the save may have committed', async () => {
    const { vault, thumbnails, stored } = setup();
    const batch = new ArtBatch<string>(vault.app, thumbnails);
    await batch.write({ name: 'Goblin', bytes: png, thumbnail: thumbnail() });

    await expect(batch.register(async () => { throw new AssetRegistrationUncertainError(); })).rejects.toBeInstanceOf(AssetRegistrationUncertainError);

    expect(stored()).toHaveLength(2);
    expect(vault.app.fileManager.trashFile).not.toHaveBeenCalled();
  });

  it('is not taken back by a later failure on the same batch once its save may have committed', async () => {
    const { vault, thumbnails, stored } = setup();
    const batch = new ArtBatch<string>(vault.app, thumbnails);
    const goblin = await batch.write({ name: 'Goblin', bytes: png, thumbnail: thumbnail() });
    await expect(batch.register(async () => { throw new AssetRegistrationUncertainError(); })).rejects.toBeInstanceOf(AssetRegistrationUncertainError);

    await batch.write({ name: 'Orc', bytes: png });
    await expect(batch.register(async () => { throw new Error('Disk full'); })).rejects.toThrow('Disk full');

    expect(stored().sort()).toEqual([goblin.imagePath, goblin.thumbnailPath].sort());
  });

  it('names the files the trash refused, and tries them again on the next discard', async () => {
    const { vault, thumbnails, stored } = setup();
    const batch = new ArtBatch<string>(vault.app, thumbnails);
    const art = await batch.write({ name: 'Goblin', bytes: png, thumbnail: thumbnail() });
    vi.mocked(vault.app.fileManager.trashFile).mockRejectedValueOnce(new Error('EPERM'));

    expect(await batch.discard()).toEqual([art.imagePath]);
    expect(stored()).toEqual([art.imagePath]);
    expect(await batch.discard()).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it('fills a save at a hundred records', () => {
    const { vault } = setup();
    const batch = new ArtBatch<number>(vault.app, null);
    for (let record = 0; record < 99; record++) batch.add(record);
    expect(batch.full).toBe(false);
    batch.add(99);
    expect(batch.full).toBe(true);
  });
});

describe('art that replaces stored art', () => {
  const previous = 'atlas-vtt/assets/thumbnails/old.webp';

  async function stage(): Promise<ReturnType<typeof setup>> {
    const staged = setup();
    await staged.vault.app.vault.createBinary('atlas-vtt/assets/Goblin.webp', webp);
    await staged.vault.app.vault.createBinary(previous, webp);
    return staged;
  }

  it('is written over the stored art, and the previous thumbnail goes once the record names the new one', async () => {
    const { vault, thumbnails, stored } = await stage();
    const seen: string[][] = [];

    await replaceStoredArt(vault.app, thumbnails, { storedPath: 'atlas-vtt/assets/Goblin.webp', name: 'Goblin', bytes: png, thumbnail: thumbnail() }, async (art) => {
      seen.push(stored());
      expect(art.imagePath).toBe('atlas-vtt/assets/Goblin.png');
      expect(art.thumbnailPath).toMatch(/^atlas-vtt\/assets\/thumbnails\/Goblin-.+\.webp$/);
      return previous;
    });

    expect(seen[0]).toContain(previous);
    expect(stored()).not.toContain(previous);
    expect(stored()).toContain('atlas-vtt/assets/Goblin.png');
  });

  it('keeps the previous thumbnail when the record cannot be saved, or still names it', async () => {
    const { vault, thumbnails, stored } = await stage();
    const art = { storedPath: 'atlas-vtt/assets/Goblin.webp', name: 'Goblin', bytes: webp, thumbnail: null };

    await expect(replaceStoredArt(vault.app, thumbnails, art, async () => { throw new Error('Disk full'); })).rejects.toThrow('Disk full');
    expect(stored()).toContain(previous);

    await replaceStoredArt(vault.app, thumbnails, art, async (replaced) => replaced.thumbnailPath);
    expect(stored()).toContain(previous);
  });

  it('is stored as new art where the stored art is gone', async () => {
    const { vault, thumbnails } = setup();
    let path = '';
    await replaceStoredArt(vault.app, thumbnails, { storedPath: 'atlas-vtt/assets/gone.webp', name: 'Goblin', bytes: png, thumbnail: null }, async (art) => {
      path = art.imagePath;
      return undefined;
    });
    expect(path).toMatch(/^atlas-vtt\/assets\/Goblin_\d+_[a-z0-9]+\.png$/);
    expect(vault.files.has(path)).toBe(true);
  });
});
