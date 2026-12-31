import { describe, expect, it } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { missingOf } from '../../src/scanJob/book/missingParts';
import type { ItemKind } from '../../src/scanJob/book/importList';
import { ART, BAT, book, pictures, save, WITH_INITIALS } from './bookSaveSupport';
import { memoryVault, tokenLibrary } from './scanFixtures';

const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };
const CROPPED: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } };
const RAT: DraftAction = { type: 'addToken', name: 'Rat', crop: BAT };

async function imported(draft: BookDraft, atlas = true): Promise<BookDraft> {
  return (await save(memoryVault(), draft, pictures().draw, 'with', atlas ? tokenLibrary() : null)).draft;
}
const lacks = (draft: BookDraft, kind: ItemKind, id: string, gone: readonly string[] = [], library = true): unknown => missingOf(draft, kind, id, { holds: (path) => !gone.includes(path), library });

describe('what the user misses of an imported item', () => {
  it('is nothing while the vault holds its note and its token, a token of initials too', async () => {
    const draft = await imported(book(IN_MONSTERS, WITH_INITIALS, CROPPED, RAT));
    expect([lacks(draft, 'statblock', 'statblock-1'), lacks(draft, 'statblock', 'statblock-3'), lacks(draft, 'token', 't1')]).toEqual([null, null, null]);
  });

  it('is what they deleted: the note, or the token that goes with it', async () => {
    const draft = await imported(book(IN_MONSTERS, WITH_INITIALS, CROPPED, RAT));
    const pictureOf = (id: string): string => draft.library.find(({ of }) => of.id === id)?.imagePath ?? '';
    expect(lacks(draft, 'statblock', 'statblock-1', ['Bestiary/Aboleth.md'])).toBe('deleted');
    for (const id of ['statblock-1', 'statblock-3']) expect(lacks(draft, 'statblock', id, [pictureOf(id)])).toBe('deleted');
    expect(lacks(draft, 'token', 't1', [pictureOf('t1')])).toBe('deleted');
  });

  it('is a token where they import with Atlas or tokens of initials only since', async () => {
    const without = await imported(book(IN_MONSTERS, CROPPED, RAT), false);
    expect([lacks(without, 'statblock', 'statblock-1'), lacks(without, 'token', 't1'), lacks(without, 'statblock', 'statblock-1', [], false)]).toEqual(['token', 'token', null]);
    const plain = await imported(book(IN_MONSTERS));
    expect([lacks(plain, 'statblock', 'statblock-3'), lacks(draftReducer(plain, WITH_INITIALS), 'statblock', 'statblock-3')]).toEqual([null, 'token']);
  });
});
