import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { noJobs, pdfVault } from '../library/librarySupport';
import { book, pictures, save } from '../scanJob/bookSaveSupport';
import { memoryAdapter, memoryVault } from '../scanJob/scanFixtures';
import { PLUGIN_DIR, storeOn } from '../scanJob/scanJobFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const SHA = 'a'.repeat(64);
const FILE = `${PLUGIN_DIR}/note-origins.json`;
const GOBLIN = 'Bestiary/Goblin.md';

/** Three notes imported from one book, and its draft as it is kept. */
async function imported(): Promise<BookDraft> {
  const { draft } = await save(memoryVault(), book(), pictures().draw);
  return { ...draft, pdf: { ...draft.pdf, sha256: SHA } };
}

/** The store as the draft was written into it, and the library that hears of the vault's moves. */
async function kept(draft: BookDraft, disk = memoryAdapter()) {
  const store = storeOn(disk);
  await store.drafts.write(draft);
  await store.flush();
  const library = new BookLibrary({ books: store, covers: new Covers(store.covers), sessions: noJobs(), vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
  return { store, library, disk };
}

/** The origins as the next start of the plugin reads them. */
async function restarted(disk: ReturnType<typeof memoryAdapter>) {
  const { origins } = storeOn(disk);
  await origins.load();
  return origins;
}

describe('where an imported note came from', () => {
  it('is the book and the frame of its statblock, and nothing for a note no import wrote', async () => {
    const draft = await imported();
    const goblin = draft.statblocks.find(({ fields }) => fields.name === 'Goblin');
    const { store } = await kept(draft);
    expect(store.origins.of(GOBLIN)).toEqual({ sha256: SHA, parts: [{ page: goblin?.page, rect: goblin?.rect }] });
    expect(store.origins.of('Bestiary/My own.md')).toBeNull();
  });

  it('is known after the note was renamed and its folder moved, and after a restart', async () => {
    const { store, library, disk } = await kept(await imported());
    const [goblin, ogre] = [store.origins.of(GOBLIN), store.origins.of('Bestiary/Ogre.md')];
    await library.moved(GOBLIN, 'Bestiary/Gix.md');
    await library.moved('Bestiary', 'Lairs/Beasts');
    const origins = await restarted(disk);
    expect([goblin, ogre]).not.toContain(null);
    expect([origins.of('Lairs/Beasts/Gix.md'), origins.of('Lairs/Beasts/Ogre.md')]).toEqual([goblin, ogre]);
    expect([origins.of(GOBLIN), origins.of('Bestiary/Gix.md'), origins.of('Bestiary/Ogre.md')]).toEqual([null, null, null]);
  });

  it('is known no more of a note an Undo took back, which another may be named like, after a restart either', async () => {
    const { store, disk } = await kept(await imported());
    await store.origins.forget([GOBLIN]);
    expect([store.origins.of(GOBLIN), store.origins.of('Bestiary/Ogre.md')?.sha256, (await restarted(disk)).of(GOBLIN)]).toEqual([null, SHA, null]);
  });

  it('waits to be written from the moment it is learned, the file still being read too', async () => {
    const disk = memoryAdapter();
    disk.files.set(FILE, '{"version":1,"notes":{}}\n');
    const { origins } = storeOn(disk);
    const learned = origins.learn(await imported());
    expect(origins.hasPending).toBe(true);
    await learned;
    await origins.flush();
    expect([origins.hasPending, (await restarted(disk)).of(GOBLIN)?.sha256]).toEqual([false, SHA]);
  });

  it('follows a statblock framed anew', async () => {
    const draft = await imported();
    const { store } = await kept(draft);
    const anew: BookDraft = { ...draft, statblocks: draft.statblocks.map((each) => (each.fields.name === 'Goblin' ? { ...each, page: 7, rect: [1, 2, 3, 4], furtherParts: [{ page: 8, rect: [5, 6, 7, 8] }] } : each)) };
    await store.drafts.write(anew);
    await store.flush();
    expect(store.origins.of(GOBLIN)?.parts).toEqual([{ page: 7, rect: [1, 2, 3, 4] }, { page: 8, rect: [5, 6, 7, 8] }]);
  });

  it('outlives the statblock taken out of its book, and the book itself', async () => {
    const draft = await imported();
    const { store, disk } = await kept(draft);
    const id = draft.statblocks.find(({ fields }) => fields.name === 'Goblin')?.id ?? '';
    const without = draftReducer(draft, { type: 'removeStatblock', id });
    expect(without.statblocks).toHaveLength(draft.statblocks.length - 1);
    await store.drafts.write(without);
    await store.forget(SHA);
    await store.flush();
    expect((await restarted(disk)).of(GOBLIN)?.sha256).toBe(SHA);
    expect([...disk.files.keys()].filter((path) => path.includes(SHA))).toEqual([]);
  });

  it('is kept in a file a newer version wrote, which is set aside and never written over', async () => {
    const disk = memoryAdapter();
    disk.files.set(FILE, '{"version":2,"notes":{}}');
    const { store } = await kept(await imported(), disk);
    expect(store.origins.of(GOBLIN)).not.toBeNull();
    expect(disk.files.get(`${PLUGIN_DIR}/note-origins.unreadable.json`)).toBe('{"version":2,"notes":{}}');
  });
});

describe('the origins as the plugin goes', () => {
  it('are written with the last draft of a job, and take no move after', async () => {
    const draft = await imported();
    const disk = memoryAdapter();
    const store = storeOn(disk);
    await store.load();
    await store.close(store.drafts.write(draft));
    const written = disk.files.get(FILE);
    await store.origins.moved('Bestiary', 'Lairs');
    expect([written?.includes(GOBLIN), disk.files.get(FILE)]).toEqual([true, written]);
  });
});
