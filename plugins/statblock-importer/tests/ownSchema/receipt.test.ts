import { beforeAll, describe, expect, it, vi } from 'vitest';
import { includedCount } from '../../src/scanJob/book/bookDraft';
import type { SaveSummary } from '../../src/extract/extractionState';
import type { BookOver } from '../scanJob/scanBookSupport';
import { at, foundBook, importing } from './flowSupport';

/** What an import says it did is what it did to the files. */

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const LANTERN = 'Bestiary/Mire Lantern.md';

/** The files as they are, imported once more, and what that says. */
async function again({ book, store }: BookOver): Promise<SaveSummary> {
  book.reopen();
  await book.save();
  const { summary, saving } = store.getState();
  if (!summary) throw new Error(`The import ends as ${JSON.stringify(saving)}.`);
  return summary;
}

/** A book with its first statblock imported, and its note's body edited by the user since. */
async function editedNote(): Promise<BookOver & { readonly id: string }> {
  const { own } = await foundBook(4);
  const over = importing(own.draft(), [0]);
  await over.book.save();
  over.vault.files.set(LANTERN, `${over.vault.files.get(LANTERN) ?? ''}\nIt owes the ferryman a lamp.\n`);
  return { ...over, id: at(over.store.getState().draft?.statblocks ?? [], 0).id };
}

describe('the receipt of an import', () => {
  it('names the note a value was added to that the user had edited, as one added to', async () => {
    const over = await editedNote();
    over.book.edit({ type: 'setField', id: over.id, key: 'ac', value: 4 });
    const summary = await again(over);
    expect(summary).toMatchObject({ statblocks: 0, notes: [{ name: 'Mire Lantern', path: LANTERN, how: 'merged' }], patched: 1 });
    expect(over.vault.files.get(LANTERN)).toMatch(/\nac: 4\n[\s\S]*It owes the ferryman a lamp\./);
  });

  it('names nothing where the note is as the import before left it', async () => {
    expect(await again(await editedNote())).toMatchObject({ statblocks: 0, notes: [], leftOut: [] });
  });

  it('names a ticked box without text as left out, and counts it as none', async () => {
    const { own } = await foundBook(4);
    const { book, store } = importing(own.draft(), [0]);
    book.edit({ type: 'box', id: 'picture', frame: { parts: [{ page: 1, rect: [300, 600, 500, 700] }] }, alone: true });
    const { draft } = store.getState();
    expect([draft?.statblocks.filter(({ included }) => included).length, draft && includedCount(draft)]).toEqual([2, 1]);
    await book.save();
    expect(store.getState().summary).toMatchObject({ statblocks: 1, notes: [{ name: 'Mire Lantern' }], leftOut: [{ name: null, page: 1, why: 'empty' }] });
  });

  it('names what the user skipped, and how many had no art where only those with art were asked for', async () => {
    const { own } = await foundBook(4);
    const first = importing(own.draft(), [0]);
    await first.book.save();
    const second = importing(own.draft(), [0, 1], undefined, first.vault);
    await second.book.save();
    expect(second.store.getState().saving.kind).toBe('asking');
    await second.book.answer('skip');
    expect(second.store.getState().summary).toMatchObject({ statblocks: 1, leftOut: [{ name: 'Mire Lantern', why: 'skipped' }], withoutArt: 0 });
    second.book.edit({ type: 'setArt', id: at(own.draft().statblocks, 1).id, art: { kind: 'crop', crop: { page: 0, rect: [0, 0, 9, 9] } } });
    second.book.edit({ type: 'chooseScope', scope: 'art' });
    expect(await again(second)).toMatchObject({ notes: [{ name: 'Mire Heron' }], leftOut: [], withoutArt: 1 });
  });
});
