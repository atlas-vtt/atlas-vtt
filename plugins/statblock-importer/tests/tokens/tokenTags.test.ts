// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasBooks } from '../../src/atlas/atlasBooks';
import { memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { appWithPictures, atlasTokens } from './atlasTokens';
import { openBook, squarePicture } from './tokenBookRig';
import { draw, importInto, tiedIds, tokenNamed } from './tokenWork';

/**
 * The tag an imported token carries: the book's name as Atlas's library shows it. The importer gives it once, as it makes
 * the token, or the first time it saves again a token made before it gave tags; after that a token keeps the tags the
 * GM gives it in Atlas, the book's taken off included. An Atlas older than tags makes and changes the tokens without them.
 */

const SHA = 'a'.repeat(64);
const RENAMED = 'The Drowned Barrows';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Atlas's library's books, which list this one under the name the GM gave it there. */
const renamedIn: AtlasBooks = {
  setProvider: () => () => undefined,
  upsert: () => Promise.resolve(),
  remove: () => Promise.resolve(),
  list: () => Promise.resolve([{ id: SHA, provider: 'atlas-books', name: RENAMED, collectionId: 'c1' }]),
};

/** A book of `Books/Barrows.pdf` over an Atlas library that takes tags (`tags`), and whose books list it renamed (`books`). */
async function barrows({ tags = true, books = renamedIn, disk = memoryAdapter() }: { tags?: boolean; books?: AtlasBooks | null; disk?: ReturnType<typeof memoryAdapter> } = {}) {
  const vault = memoryApp();
  const { app, pictures } = appWithPictures(vault);
  const atlas = atlasTokens(pictures, undefined, null, tags);
  const open = async () => {
    const opened = await openBook({ library: atlas, app, sha: SHA, path: 'Books/Barrows.pdf', picture: squarePicture, books, disk });
    return { ...opened, work: opened.job.open() };
  };
  return { atlas, disk, open };
}

describe('the tag of a token an import makes', () => {
  it('is the book\'s name as Atlas\'s library shows it, the GM\'s own where they renamed it, else the PDF\'s title', async () => {
    const named = await barrows();
    const one = await named.open();
    draw(one.work, 'Wight');
    await importInto(one.work, 'c1');
    const plain = await barrows({ books: null });
    const other = await plain.open();
    draw(other.work, 'Wight');
    await importInto(other.work, 'c1');
    expect([named.atlas.held.get(tiedIds(one.work)[0] ?? '')?.tags, plain.atlas.held.get(tiedIds(other.work)[0] ?? '')?.tags]).toEqual([[RENAMED], ['Barrows']]);
    await Promise.all([one.sessions.dispose(), other.sessions.dispose()]);
  });

  it('stays as the GM left it on a re-import that changes the token: their own tags kept, and the book\'s, once taken off, not put back', async () => {
    const { atlas, open } = await barrows();
    const one = await open();
    draw(one.work, 'Wight', 'Hag');
    await importInto(one.work, 'c1');
    const [wight = '', hag = ''] = tiedIds(one.work);
    atlas.retag(wight, [RENAMED, 'Boss']);
    atlas.retag(hag, ['Boss']);
    one.work.book.edit({ type: 'renameToken', id: tokenNamed(one.work, 'Wight'), name: 'Barrow Wight' });
    one.work.book.edit({ type: 'renameToken', id: tokenNamed(one.work, 'Hag'), name: 'Mire Hag' });
    await importInto(one.work, 'c1');
    expect([atlas.held.get(wight)?.name, atlas.held.get(wight)?.tags, atlas.held.get(hag)?.name, atlas.held.get(hag)?.tags, atlas.calls.filter((call) => call.startsWith('update')).some((call) => call.includes('"tags"'))]).toEqual(['Barrow Wight', [RENAMED, 'Boss'], 'Mire Hag', ['Boss'], false]);
    await one.sessions.dispose();
  });

  it('comes to a token an earlier importer made untagged the first time it is saved again, beside the tags the GM gave it', async () => {
    const { atlas, disk, open } = await barrows();
    const before = await open();
    draw(before.work, 'Wight');
    await importInto(before.work, 'c1');
    const [wight = ''] = tiedIds(before.work);
    await before.sessions.dispose();
    // The draft as an importer before tags left it: no token marked as tagged, and the token without the book's tag.
    for (const [path, text] of disk.files) if (text.includes('"tagged":true')) disk.files.set(path, text.replaceAll(',"tagged":true', ''));
    atlas.retag(wight, ['Boss']);
    const after = await open();
    after.work.book.edit({ type: 'again', kind: 'token', id: tokenNamed(after.work, 'Wight') });
    await importInto(after.work, 'c1');
    const tagged = atlas.held.get(wight)?.tags;
    // Once only: the GM takes it off again, and the next import that changes the token leaves it off.
    atlas.retag(wight, ['Boss']);
    after.work.book.edit({ type: 'renameToken', id: tokenNamed(after.work, 'Wight'), name: 'Barrow Wight' });
    await importInto(after.work, 'c1');
    expect([tagged, atlas.held.get(wight)?.tags]).toEqual([['Boss', RENAMED], ['Boss']]);
    await after.sessions.dispose();
  });

  it('is left out by an Atlas older than tags, which makes and changes the tokens all the same, and is asked no change of tags alone', async () => {
    const { atlas, disk, open } = await barrows({ tags: false });
    const before = await open();
    draw(before.work, 'Wight');
    await importInto(before.work, 'c1');
    await before.sessions.dispose();
    // Its draft as an importer before tags left it: the token not marked as tagged.
    for (const [path, text] of disk.files) if (text.includes('"tagged":true')) disk.files.set(path, text.replaceAll(',"tagged":true', ''));
    const one = await open();
    one.work.book.edit({ type: 'again', kind: 'token', id: tokenNamed(one.work, 'Wight') });
    await importInto(one.work, 'c1');
    const unchanged = one.work.store.getState().saving.kind;
    one.work.book.edit({ type: 'renameToken', id: tokenNamed(one.work, 'Wight'), name: 'Barrow Wight' });
    await importInto(one.work, 'c1');
    const [wight = ''] = tiedIds(one.work);
    // Still to be tagged once an Atlas that takes tags saves it.
    const marked = one.work.store.getState().draft?.library[0]?.tagged;
    expect([unchanged, one.work.store.getState().saving.kind, atlas.held.get(wight)?.name, atlas.held.get(wight)?.tags, atlas.calls.filter((call) => call.startsWith('create') || call.startsWith('update')).map((call) => call.split(' ')[0]), marked]).toEqual(['idle', 'idle', 'Barrow Wight', [], ['create', 'update'], undefined]);
    await one.sessions.dispose();
  });
});
