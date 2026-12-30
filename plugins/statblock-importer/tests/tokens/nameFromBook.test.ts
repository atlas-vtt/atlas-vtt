import { describe, expect, it } from 'vitest';
import type { CutChoice } from '../../src/cutOut/cutChoice';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { BookHistory } from '../../src/teach/BookHistory';
import { nameFromBook } from '../../src/tokens/nameFromBook';
import { bookPdf } from '../scanJob/scanFixtures';

const RECT = [10, 10, 110, 110] as const;
const counted = (name: string, count: number): string => `${name} (${count})`;

/** A draft with one token named after its page, edited as the book's is, with the way back through it. */
function rig(cut: CutChoice = {}): { draft: () => BookDraft; edit: (action: DraftAction) => void; history: BookHistory; name: (printed: string | null, meanwhile?: () => void) => Promise<string | null> } {
  let draft = draftOf(bookPdf('sha', 'B.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'B' });
  const edit = (action: DraftAction): void => {
    const before = draft;
    draft = draftReducer(draft, action);
    history.drafted(before, draft, action);
  };
  const history: BookHistory = new BookHistory({ store: { getState: () => ({ draft }) as never }, book: () => ({ edit, readAgain: () => undefined }), teacher: () => null, teaches: () => false });
  edit({ type: 'addToken', name: 'B, page 2', crop: { page: 1, rect: RECT, cut } });
  return {
    draft: () => draft, edit, history,
    name: (printed, meanwhile) => nameFromBook({ nameFor: async () => {
      meanwhile?.();
      return printed;
    } }, { edit }, () => draft, { id: 't1', name: 'B, page 2', page: 1, rect: RECT }, counted),
  };
}

const names = ({ draft }: { draft: () => BookDraft }): string[] => draft().tokens.map((token) => token.name);

describe('the name a book prints for a figure', () => {
  it('takes the place of the one its token was drawn with, counted where another has it', async () => {
    const book = rig();
    book.edit({ type: 'addToken', name: 'Bog Hag', crop: { page: 1, rect: [200, 10, 300, 110] } });
    expect([await book.name(' Bog Hag '), names(book)]).toEqual(['Bog Hag (2)', ['Bog Hag (2)', 'Bog Hag']]);
  });

  it('never takes the place of one the user typed meanwhile, nor names a token that is gone, nor one the page says nothing sure of', async () => {
    const [typed, gone, unsure] = [rig(), rig(), rig()];
    const given = [
      await typed.name('Bog Hag', () => typed.edit({ type: 'renameToken', id: 't1', name: 'Mother' })),
      await gone.name('Bog Hag', () => gone.edit({ type: 'removeToken', id: 't1' })),
      await unsure.name(null),
    ];
    expect([given, names(typed), names(gone), names(unsure)]).toEqual([[null, null, null], ['Mother'], [], ['B, page 2']]);
  });

  it('is no step of its own: one step back takes the token away, one forward brings it with its name', async () => {
    const book = rig();
    await book.name('Bog Hag');
    book.history.undo();
    const back = names(book);
    book.history.redo();
    expect([back, names(book)]).toEqual([[], ['Bog Hag']]);
  });

  it('follows a token to another reading of its place, in one step with it', async () => {
    const book = rig({ at: { x: 40, y: 40 } });
    await book.name('Bog Hag');
    const crop = { page: 1, rect: [20, 20, 60, 60], cut: { at: { x: 40, y: 40, turn: 1 } } } as const;
    book.edit({ type: 'rereadToken', id: 't1', crop });
    const now = book.draft().tokens;
    const again = await nameFromBook({ nameFor: async () => 'Hag\'s Cat' }, book, book.draft, { id: 't1', name: 'Bog Hag', page: 1, rect: crop.rect, at: crop.cut.at }, counted);
    const read = names(book);
    book.history.undo();
    expect([now, again, read]).toEqual([[{ id: 't1', name: 'Bog Hag', crop }], 'Hag\'s Cat', ['Hag\'s Cat']]);
    expect(book.draft().tokens.map(({ name, crop: { rect } }) => [name, rect])).toEqual([['Bog Hag', RECT]]);
  });

  it('is left as it is where the book prints the one the token has', async () => {
    const book = rig();
    await book.name('Bog Hag');
    const again = await nameFromBook({ nameFor: async () => 'Bog Hag' }, book, book.draft, { id: 't1', name: 'Bog Hag', page: 1, rect: RECT }, counted);
    expect([again, names(book)]).toEqual(['Bog Hag', ['Bog Hag']]);
  });

  it('makes the token that of the statblock of this name, not of the one it was drawn above', async () => {
    const statblock = (id: string, name: string): unknown => ({ id, fields: { name } });
    const token = { id: 't1', name: 'Bog Hag', crop: { page: 1, rect: RECT }, statblock: 's1' };
    const draft = { ...rig().draft(), statblocks: [statblock('s1', 'Bog Hag'), statblock('s2', 'WINTER FOX')], tokens: [token] } as unknown as BookDraft;
    let next = draft;
    await nameFromBook({ nameFor: async () => 'Winter Fox' }, { edit: (action) => { next = draftReducer(draft, action); } }, () => draft, { id: 't1', name: 'Bog Hag', page: 1, rect: RECT }, counted);
    expect(next.tokens).toEqual([{ ...token, name: 'Winter Fox', statblock: 's2' }]);
  });
});
