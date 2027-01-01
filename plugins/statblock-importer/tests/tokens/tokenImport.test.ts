import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import type { LibraryStandIn } from '../scanJob/scanFixtures';
import { atlasWith, fiveE, tokenLibrary } from '../scanJob/scanFixtures';
import { makeExtraction, settled } from '../scanJob/scanJobFixtures';
import type { BookWork } from '../../src/book/bookWork';
import { bytesOf, openTokenBook } from './tokenBookRig';
import { draw, importInto, shelf } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SQUARE: Crop = { page: 2, rect: [40, 40, 200, 200] };

/** Every call the import and its undo made of Atlas's library, in order of kind: listed, made, changed, taken out. */
function callsOf(library: LibraryStandIn, list: ReturnType<typeof vi.spyOn>): unknown[] {
  // Each token has a key of its own.
  return [list.mock.calls, library.made.map((token) => ({ ...token, key: typeof token.key })), library.updated, library.removed];
}

/** A token drawn on the book and named, imported into the collection Monsters, and the import taken back. */
async function importAndUndo(work: BookWork): Promise<{ readonly summary: unknown; readonly made: unknown; readonly undone: unknown }> {
  work.book.edit({ type: 'addToken', name: 'Token 1', crop: SQUARE });
  const id = work.store.getState().draft?.tokens[0]?.id ?? '';
  work.book.edit({ type: 'renameToken', id, name: 'Gnoll' });
  work.book.edit({ type: 'chooseCollection', collectionId: 'c1' });
  await work.book.save();
  const { summary, draft } = work.store.getState();
  await work.book.undo();
  return { summary, made: draft?.library.map(({ of, tokenId, made: from }) => ({ of: of.kind, tokenId, from })), undone: work.store.getState().undone };
}

describe('a token imported in a build that extracts no statblocks', () => {
  it('reaches Atlas\'s library as one imported alone by a build that extracts, and its undo takes it out again', async () => {
    const extracting = tokenLibrary();
    const { extraction, document } = makeExtraction([fiveE(1, 'Aboleth')], 6, { atlas: atlasWith({ tokens: extracting }) });
    vi.spyOn(document, 'picture').mockResolvedValue(bytesOf('square'));
    extraction.goOn();
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'chooseScope', scope: 'tokens' });
    const listedOn = vi.spyOn(extracting, 'list');
    const on = await importAndUndo(extraction);

    const rig = await openTokenBook();
    const listedOff = vi.spyOn(rig.library, 'list');
    const off = await importAndUndo(rig.job.open());

    expect(callsOf(rig.library, listedOff)).toEqual(callsOf(extracting, listedOn));
    expect(rig.library.made).toEqual([{ collectionId: 'c1', key: expect.any(String), name: 'Gnoll', image: 'square', tags: ['Deep Dwellers'] }]);
    expect(rig.library.removed).toEqual([['t1']]);
    expect(off).toEqual(on);
    await rig.sessions.dispose();
    await extraction.dispose();
  });

  it('lists the collection before its first token, to tell the tokens it holds from those a cut off import made, and once they are made, to know them again; none is matched against them', async () => {
    const books = shelf();
    const { work, sessions } = await books.open('a');
    draw(work, 'Token 1', 'Token 2');
    await importInto(work, 'c1');
    expect([books.atlas.held.size, books.atlas.calls.filter((call) => !call.startsWith('create'))]).toEqual([2, ['list c1', 'list c1']]);
    await sessions.dispose();
  });
});
