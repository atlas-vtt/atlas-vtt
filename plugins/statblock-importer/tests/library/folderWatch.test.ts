import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FolderWatch, SETTLE_MS, type WatchedAdd } from '../../src/library/folderWatch';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { settingsWith, watchVaultStandIn, type WatchVaultStandIn } from './watchSupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** The clock before the fake timers stand in for it. */
const now = performance.now.bind(performance);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const WATCHED = { folders: [{ path: 'Books', collectionId: 'c1' }, { path: 'Books/Old', collectionId: null }], passedOver: [] };

/**
 * The watch over `vault` and the settings, with a library that holds the PDFs at `known` and takes every add as a new
 * book there (`answer` says otherwise); the watch is started.
 */
function watching(vault: WatchVaultStandIn, settings: ImporterSettings, known: string[] = [], answer: WatchedAdd = 'added') {
  const held = new Set(known);
  const forgets = new Set<(path: string, sha256: string) => void>();
  const add = vi.fn(async (path: string): Promise<WatchedAdd> => {
    if (answer !== 'none') held.add(path);
    return answer;
  });
  const watch = new FolderWatch({
    vault,
    watch: { getSnapshot: () => settings.getSnapshot().watch, subscribe: settings.subscribe, followMove: (from, to) => settings.followMove(from, to), passOver: (stamp) => settings.passOver(stamp), gone: (path) => settings.gone(path) },
    knownPaths: () => held,
    add,
    onForget: (listener) => {
      forgets.add(listener);
      return () => forgets.delete(listener);
    },
  });
  const stop = watch.start();
  /** The library moved a book's PDF with the vault, as `PdfPlaces` does. */
  const follow = (from: string, to: string): void => {
    if (held.delete(from)) held.add(to);
  };
  /** The user forgot the book whose PDF lies at `path`, of the content the file holds now. */
  const forget = (path: string): void => forgets.forEach((listener) => listener(path, vault.contentOf(path) ?? ''));
  return { add, stop, held, follow, forget };
}

const settled = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(SETTLE_MS + 10);
};
const added = (add: ReturnType<typeof watching>['add']): string[] => add.mock.calls.map(([path]) => path).sort();

describe('the watched folders, as the importer starts', () => {
  it('add every PDF they hold that is no book yet, their subfolders\' included, into each folder\'s collection, once settled', async () => {
    const vault = watchVaultStandIn(['Books/A.pdf', 'Books/Old/B.pdf', 'Books/notes.md', 'Elsewhere/C.pdf', 'Books/D.pdf']);
    const { add } = watching(vault, await settingsWith({ watch: WATCHED }), ['Books/D.pdf']);
    expect(add).not.toHaveBeenCalled();
    await settled();
    expect(add.mock.calls.sort()).toEqual([['Books/A.pdf', 'c1'], ['Books/Old/B.pdf', null]]);
  });

  it('retry old failures once, while forgotten books and fresh failures stay skipped after a restart', async () => {
    const vault = watchVaultStandIn(['Books/Broken.pdf', 'Books/Forgotten.pdf']);
    const passedOver = [
      { path: 'Books/Broken.pdf', size: 100, mtime: 1 },
      { path: 'Books/Forgotten.pdf', size: 100, mtime: 1, sha256: 'a'.repeat(64) },
    ];
    const settings = await settingsWith({ watch: { ...WATCHED, passedOver } });
    const first = watching(vault, settings, [], 'none');
    await settled();
    first.stop();
    expect(added(first.add)).toEqual(['Books/Broken.pdf']);
    const second = watching(vault, await settingsWith(settings.getSnapshot()));
    await settled();
    expect(second.add).not.toHaveBeenCalled();
  });

  it('walk only the watched folders, and read no PDF where a book\'s lies (a stand-in vault of 5,000 other files)', async () => {
    const others = Array.from({ length: 5000 }, (_, index) => `Notes/${index}.md`);
    for (const count of [0, 1, 300]) {
      const pdfs = Array.from({ length: count }, (_, index) => `Books/Book ${index}.pdf`);
      const vault = watchVaultStandIn([...others, ...pdfs]);
      const settings = await settingsWith({ watch: { folders: [{ path: 'Books', collectionId: 'c1' }] } });
      const begun = now();
      const { add } = watching(vault, settings, pdfs);
      const took = now() - begun;
      await settled();
      expect([count, vault.walks, add.mock.calls.length]).toEqual([count, ['Books'], 0]);
      console.info(`[cost] start with ${count} known PDFs in a watched folder: ${vault.walks.length} folder walked, ${add.mock.calls.length} PDFs read, ${took.toFixed(1)} ms (stand-in vault)`);
    }
  });
});

describe('a watched folder', () => {
  it('adds a PDF put there once it has gone quiet, however long its copy takes, and walks nothing for it', async () => {
    const vault = watchVaultStandIn();
    const { add } = watching(vault, await settingsWith({ watch: WATCHED }));
    vault.walks.length = 0;
    vault.put('Books/New.pdf');
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 100);
    vault.grow('Books/New.pdf');
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 100);
    // Grown on disk with no word from Obsidian: not the file the wait began with.
    vault.grow('Books/New.pdf', false);
    await settled();
    expect(add).not.toHaveBeenCalled();
    await settled();
    expect([added(add), vault.walks]).toEqual([['Books/New.pdf'], []]);
    vault.put('Elsewhere/Other.pdf');
    await settled();
    expect(added(add)).toEqual(['Books/New.pdf']);
  });

  it('adds a PDF moved in from elsewhere, and those of a folder moved in, but not a book\'s PDF moved within it', async () => {
    const vault = watchVaultStandIn(['Inbox/A.pdf', 'Inbox/Set/B.pdf', 'Inbox/Set/C.pdf', 'Books/D.pdf']);
    const { add, follow } = watching(vault, await settingsWith({ watch: WATCHED }), ['Books/D.pdf']);
    await settled();
    vault.move('Inbox/A.pdf', 'Books/A.pdf');
    vault.move('Inbox/Set', 'Books/Set', true);
    vault.move('Books/D.pdf', 'Books/Old/D.pdf');
    follow('Books/D.pdf', 'Books/Old/D.pdf');
    await settled();
    expect(added(add)).toEqual(['Books/A.pdf', 'Books/Set/B.pdf', 'Books/Set/C.pdf']);
  });

  it('discovers unwatched sibling PDFs when moving an unwatched folder that contains a watched subfolder into another watched folder', async () => {
    const vault = watchVaultStandIn(['Staging/Sibling.pdf', 'Staging/Watched/Known.pdf']);
    const settings = await settingsWith({
      watch: {
        folders: [
          { path: 'Books', collectionId: 'c1' },
          { path: 'Staging/Watched', collectionId: 'c2' },
        ],
        passedOver: [],
      },
    });
    const { add, follow } = watching(vault, settings, ['Staging/Watched/Known.pdf']);
    await settled();
    expect(added(add)).toEqual([]);

    vault.move('Staging', 'Books/Staging', true);
    follow('Staging/Watched/Known.pdf', 'Books/Staging/Watched/Known.pdf');
    await settled();
    expect(added(add)).toEqual(['Books/Staging/Sibling.pdf']);
    expect(settings.getSnapshot().watch.folders).toEqual([
      { path: 'Books', collectionId: 'c1' },
      { path: 'Books/Staging/Watched', collectionId: 'c2' },
    ]);
  });

  it('adds a PDF once, however often it is told of', async () => {
    const vault = watchVaultStandIn();
    const { add } = watching(vault, await settingsWith({ watch: WATCHED }));
    vault.put('Books/A.pdf');
    vault.put('Books/A.pdf');
    await settled();
    vault.put('Books/A.pdf');
    await settled();
    expect(added(add)).toEqual(['Books/A.pdf']);
  });

  it('follows when it is renamed, its books its own still, and looks into none of it anew', async () => {
    const vault = watchVaultStandIn(['Books/A.pdf', 'Books/Old/B.pdf']);
    const settings = await settingsWith({ watch: WATCHED });
    const { add, follow } = watching(vault, settings, ['Books/A.pdf', 'Books/Old/B.pdf']);
    await settled();
    vault.walks.length = 0;
    vault.move('Books', 'Library', true);
    follow('Books/A.pdf', 'Library/A.pdf');
    follow('Books/Old/B.pdf', 'Library/Old/B.pdf');
    await settled();
    expect([settings.getSnapshot().watch.folders, add.mock.calls, vault.walks]).toEqual([[{ path: 'Library', collectionId: 'c1' }, { path: 'Library/Old', collectionId: null }], [], []]);
    vault.put('Library/New.pdf');
    await settled();
    expect(add.mock.calls).toEqual([['Library/New.pdf', 'c1']]);
  });

  it('linked adds what it holds at once; unlinked, adds nothing more and takes no book away', async () => {
    const vault = watchVaultStandIn(['Shelf/A.pdf']);
    const settings = await settingsWith();
    const { add, held } = watching(vault, settings);
    settings.watchFolder('Shelf', 'c2');
    await vi.advanceTimersByTimeAsync(0);
    expect(add.mock.calls).toEqual([['Shelf/A.pdf', 'c2']]);
    settings.unwatchFolder('Shelf');
    vault.put('Shelf/B.pdf');
    await settled();
    expect([add.mock.calls.length, [...held]]).toEqual([1, ['Shelf/A.pdf']]);
  });

  it('passes over a PDF that could not be opened, and a book\'s PDF the user forgot, while each is unchanged', async () => {
    const vault = watchVaultStandIn(['Books/Broken.pdf', 'Books/A.pdf']);
    const settings = await settingsWith({ watch: WATCHED });
    const first = watching(vault, settings, ['Books/A.pdf'], 'none');
    await settled();
    first.forget('Books/A.pdf');
    first.stop();
    expect(settings.getSnapshot().watch.passedOver.map((stamp) => stamp.path).sort()).toEqual(['Books/A.pdf', 'Books/Broken.pdf']);
    // The next start, with the forgotten book no book any more: neither is read again.
    const second = watching(vault, settings);
    await settled();
    expect(second.add).not.toHaveBeenCalled();
    vault.grow('Books/Broken.pdf');
    await settled();
    expect(added(second.add)).toEqual(['Books/Broken.pdf']);
    vault.remove('Books/A.pdf');
    expect(settings.getSnapshot().watch.passedOver.map((stamp) => stamp.path)).toEqual(['Books/Broken.pdf']);
  });

  it('passes over a forgotten book\'s PDF written to with the same content, and adds it once its content changed', async () => {
    const vault = watchVaultStandIn(['Books/A.pdf']);
    const settings = await settingsWith({ watch: WATCHED });
    const first = watching(vault, settings, ['Books/A.pdf']);
    await settled();
    first.forget('Books/A.pdf');
    first.stop();
    const second = watching(vault, settings);
    vault.touch('Books/A.pdf');
    await settled();
    expect(second.add).not.toHaveBeenCalled();
    second.stop();
    // Touched again while Obsidian was closed: the next start reads it as the same PDF.
    vault.touch('Books/A.pdf');
    const third = watching(vault, settings);
    await settled();
    expect(third.add).not.toHaveBeenCalled();
    vault.touch('Books/A.pdf', true);
    await settled();
    expect(added(third.add)).toEqual(['Books/A.pdf']);
  });
});
