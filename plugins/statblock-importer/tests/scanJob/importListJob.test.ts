import { beforeAll, describe, expect, it, vi } from 'vitest';
import { importList } from '../../src/scanJob/book/importList';
import { withCreator } from '../tokens/creatorStandIn';
import { ART, BAT } from './bookSaveSupport';
import { atlasWith, fiveE, tokenLibrary, type LibraryStandIn } from './scanFixtures';
import { drawnOn, makeExtraction } from './scanJobFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** A book of two statblocks over Atlas's library, whose token creator makes what `user` says. */
async function opened(library: LibraryStandIn, user?: Parameters<typeof withCreator>[1]) {
  const read = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];
  const { extraction, vault } = makeExtraction(read, 8, { atlas: atlasWith({ tokens: user ? withCreator(library, user, []) : library }) });
  const [aboleth = '', goblin = ''] = await drawnOn(extraction, read);
  extraction.book.edit({ type: 'tickAll', included: false });
  extraction.book.edit({ type: 'chooseInitials', on: false });
  extraction.book.edit({ type: 'chooseCollection', collectionId: 'c1' });
  const draft = () => extraction.store.getState().draft!;
  const waiting = (): string[] => importList(draft()).waiting.map((item) => (item.kind === 'token' ? item.token.name : String(item.statblock.fields.name)));
  return { extraction, vault, draft, waiting, aboleth, goblin, edit: extraction.book.edit.bind(extraction.book) };
}

describe('the import list of a book at work', () => {
  it('is gone back over a step at a time: asking for a statblock again is one, and no other goes with it', async () => {
    const { extraction, draft, waiting, edit, aboleth } = await opened(tokenLibrary());
    edit({ type: 'toggle', id: aboleth });
    await extraction.book.save();
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    edit({ type: 'again', kind: 'statblock', id: aboleth });
    expect(waiting()).toEqual(['Aboleth', 'Rat']);
    extraction.history.undo();
    expect([waiting(), draft().tokens.length]).toEqual([['Rat'], 1]);
  });

  it('has a token deleted in Atlas wait on where the user leaves it out of the token creator again', async () => {
    const library = tokenLibrary();
    const user = { does: (): { names: Record<string, string> } => ({ names: { Rat: 'Rat' } }) };
    const { extraction, waiting, edit } = await opened(library, user);
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    await extraction.book.save();
    library.gone.add('t1');
    edit({ type: 'again', kind: 'token', id: 't1' });
    edit({ type: 'addToken', name: 'Wolf', crop: ART });
    user.does = () => ({ names: { Wolf: 'Wolf' } });
    await extraction.book.save();
    expect(waiting()).toEqual(['Rat']);
  });

  it('knows after an undo that a token changed where it lies stays changed', async () => {
    const { extraction, waiting, edit } = await opened(tokenLibrary());
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    await extraction.book.save();
    edit({ type: 'renameToken', id: 't1', name: 'Wolf' });
    await extraction.book.save();
    await extraction.book.undo();
    expect(waiting()).toEqual([]);
    edit({ type: 'renameToken', id: 't1', name: 'Rat' });
    expect(waiting()).toEqual(['Rat']);
  });

  it('has the note of a statblock wait for the token it wears, made anew by an import of tokens alone', async () => {
    const library = tokenLibrary();
    const { extraction, waiting, edit, aboleth } = await opened(library);
    edit({ type: 'toggle', id: aboleth });
    edit({ type: 'addToken', name: 'Aboleth', statblock: aboleth, crop: BAT });
    await extraction.book.save();
    library.gone.add('t1');
    edit({ type: 'again', kind: 'token', id: 't1' });
    edit({ type: 'chooseScope', scope: 'tokens' });
    await extraction.book.save();
    expect(waiting()).toEqual(['Aboleth']);
  });

  it('knows after an undo what is no longer in Atlas, or not as it was', async () => {
    const library = tokenLibrary();
    const { extraction, waiting, edit } = await opened(library);
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    await extraction.book.save();
    library.gone.add('t1');
    edit({ type: 'again', kind: 'token', id: 't1' });
    await extraction.book.save();
    await extraction.book.undo();
    expect(waiting()).toEqual(['Rat']);
  });

  it('leaves a note the user wrote in between a failed import and its next try as it is on an undo', async () => {
    const library = tokenLibrary();
    const { extraction, vault, draft, edit, aboleth } = await opened(library);
    library.refuse.add('Rat');
    edit({ type: 'toggle', id: aboleth });
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    await extraction.book.save();
    const path = draft().saved.find((file) => file.of.kind === 'note')?.path ?? '';
    vault.change(path, `${vault.files.get(path) ?? ''}My own notes`);
    library.refuse.clear();
    await extraction.book.save();
    await extraction.book.undo();
    expect(vault.files.get(path)).toContain('My own notes');
  });

  it('leaves that note too where the next try changed a value in it', async () => {
    const library = tokenLibrary();
    const { extraction, vault, draft, edit, aboleth } = await opened(library);
    library.refuse.add('Rat');
    edit({ type: 'toggle', id: aboleth });
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    await extraction.book.save();
    const path = draft().saved.find((file) => file.of.kind === 'note')?.path ?? '';
    vault.change(path, `${vault.files.get(path) ?? ''}My own notes`);
    edit({ type: 'setField', id: aboleth, key: 'hp', value: 7 });
    await extraction.book.save();
    expect(vault.files.get(path)).toContain('hp: 7');
    await extraction.book.undo();
    expect([vault.files.get(path)?.includes('My own notes'), vault.files.get(path)?.includes('hp: 7')]).toEqual([true, false]);
  });

  it('gives a token drawn later no id of one that is gone, which a step back may bring again', async () => {
    const library = tokenLibrary();
    const { extraction, edit, goblin } = await opened(library);
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    await extraction.book.save();
    edit({ type: 'removeToken', id: 't1' });
    edit({ type: 'toggle', id: goblin });
    await extraction.book.save();
    edit({ type: 'addToken', name: 'Bat', crop: ART });
    await extraction.book.save();
    for (let step = 0; step < 3; step++) extraction.history.undo();
    await extraction.book.save();
    expect((await library.list('c1')).map((token) => token.name)).toContain('Bat');
  });

  it('knows a token taken out of the book and brought back by a step back as imported', async () => {
    const library = tokenLibrary();
    const { extraction, waiting, edit, goblin } = await opened(library);
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    await extraction.book.save();
    edit({ type: 'removeToken', id: 't1' });
    edit({ type: 'toggle', id: goblin });
    await extraction.book.save();
    extraction.history.undo();
    extraction.history.undo();
    expect(waiting()).toEqual([]);
    await extraction.book.save();
    expect(library.made.length).toBe(1);
  });

  it('takes an edit made while the import runs for the next one', async () => {
    const user = { does: (): { names: Record<string, string> } => ({ names: { Rat: 'Rat' } }) };
    const { extraction, waiting, edit } = await opened(tokenLibrary(), user);
    edit({ type: 'addToken', name: 'Rat', crop: BAT });
    user.does = () => {
      edit({ type: 'renameToken', id: 't1', name: 'Dog' });
      return { names: { Rat: 'Rat' } };
    };
    await extraction.book.save();
    expect(waiting()).toEqual(['Dog']);
  });
});
