// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import type { AtlasAssetManager } from '../../src/atlas/atlasViews';
import { memoryApp, tokenLibrary, type LibraryStandIn } from '../scanJob/scanFixtures';
import { CLOSES, KEEPS, withCreator, type Asked, type User } from './creatorStandIn';
import { openBook } from './tokenBookRig';
import { importList } from '../../src/scanJob/book/importList';
import { mountPanel } from './tokensPanel';

/**
 * New tokens are made by the user in Atlas's token creator, which the import opens: Atlas has none of them before, and the
 * book records those the user made, in the collection they chose there.
 */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** A book of three tokens in the token tool; `went` is where its panel and Atlas's asset manager were told to go. */
async function book(does: User = KEEPS): Promise<{ readonly went: string[];  readonly library: LibraryStandIn; readonly opened: { asked: Asked; collectionId: string }[]; readonly user: { does: User }; readonly work: NonNullable<Awaited<ReturnType<typeof openBook>>['job']['tokens']>; readonly panel: ReturnType<typeof mountPanel>; readonly importNow: () => Promise<void> }> {
  const vault = memoryApp();
  const library = tokenLibrary([{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Villains' }]);
  const user = { does };
  const opened: { asked: Asked; collectionId: string }[] = [];
  const went: string[] = [];
  const assetManager: AtlasAssetManager = { openBooks: () => went.push('books'), openTokens: (ids) => went.push(`tokens ${ids?.join(',') ?? ''}`), close: () => undefined };
  const rig = await openBook({ library: withCreator(library, { does: (asked) => { went.push('creator'); return user.does(asked); } }, opened), app: vault.app, assetManager });
  const panel = mountPanel({ job: rig.job, vault }, { close: () => went.push('closed') });
  await panel.settle();
  panel.click(panel.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`));
  await panel.settle();
  const work = rig.job.tokens;
  if (!work) throw new Error('no token work');
  for (const [at, name] of ['Wight', 'Ghoul', 'Ghast'].entries()) act(() => work.book.edit({ type: 'addToken', crop: { page: 2 - at, rect: [60, 60, 200, 200] }, name }));
  await panel.settle();
  const importNow = async (): Promise<void> => {
    panel.click(panel.host.querySelector('.asi-book-bar__import button'));
    await vi.waitFor(() => expect(work.busy).toBe(false));
    await panel.settle();
  };
  return { went, library, opened, user, work, panel, importNow };
}

describe('an import of new tokens', () => {
  it('opens Atlas\'s token creator at once, with the likely collection, the pictures and the book\'s tag, in the book\'s order', async () => {
    const { opened, importNow, library, work } = await book();
    await importNow();
    // No question about the collection first: it is asked there.
    expect(document.body.querySelector('.asi-book-save-dialog')).toBeNull();
    expect(opened.map(({ asked, collectionId }) => [collectionId, asked.map(({ name, tags }) => [name, tags])])).toEqual([['c1', [['Wight', ['Deep Dwellers']], ['Ghoul', ['Deep Dwellers']], ['Ghast', ['Deep Dwellers']]]]]);
    const { draft } = work.store.getState();
    expect([library.made.length, draft?.library.length, draft && importList(draft).tokens.length]).toEqual([3, 3, 0]);
  });

  it('makes nothing where the user closes the creator: the book is as it was, and can be imported again', async () => {
    const { opened, importNow, library, work, user, panel } = await book(CLOSES);
    await importNow();
    const { draft, step, saving, lastImport } = work.store.getState();
    expect([library.made, step, saving.kind, lastImport, draft?.library, draft?.pending, panel.host.querySelectorAll('.asi-token-cell').length]).toEqual([[], 'book', 'idle', null, [], undefined, 3]);
    user.does = KEEPS;
    await importNow();
    expect([opened.length, library.made.length]).toEqual([2, 3]);
  });

  it('records what the user made, under the collection and names they chose, and offers the rest again', async () => {
    const { opened, importNow, library, work, user } = await book(() => ({ collectionId: 'c2', names: { Wight: 'Barrow King', Ghast: 'Ghast' } }));
    await importNow();
    const { draft } = work.store.getState();
    expect([library.made.map(({ name, collectionId }) => [name, collectionId]), draft?.collectionId, draft && importList(draft).tokens.map(({ name }) => name)]).toEqual([[['Barrow King', 'c2'], ['Ghast', 'c2']], 'c2', ['Ghoul']]);
    user.does = KEEPS;
    await importNow();
    // Neither those made, nor the one renamed there, are asked about again.
    expect(opened[1]?.asked.map(({ name }) => name)).toEqual(['Ghoul']);
    expect([library.made.length, library.updated.length, opened[1]?.collectionId]).toEqual([3, 0, 'c2']);
  });

  it('is taken back by Undo import as one that Atlas made at once', async () => {
    const { importNow, library, work } = await book();
    await importNow();
    await act(async () => { await work.book.undo(); });
    expect([library.removed.flat().toSorted(), work.store.getState().draft?.library]).toEqual([['t1', 't2', 't3'], []]);
  });

  it('leaves the book for the creator, and ends at the tokens made in Atlas\'s asset manager', async () => {
    const { importNow, went, work } = await book();
    await importNow();
    expect(went).toEqual(['creator', 'closed', 'tokens t1,t2,t3']);
    // Opened again, the book is where it was, not at what the import made.
    expect([work.store.getState().step, work.store.getState().summary]).toEqual(['book', null]);
  });

  it('ends at the books where the user closed the creator', async () => {
    const { importNow, went } = await book(CLOSES);
    await importNow();
    expect(went).toEqual(['creator', 'closed', 'books']);
  });

  it('says at the books what failed once the creator was open', async () => {
    const { importNow, went, work, library } = await book(() => { throw new Error('Atlas has gone.'); });
    await importNow();
    expect([went, work.store.getState().saving.kind, library.made]).toEqual([['creator', 'closed', 'books'], 'failed', []]);
    expect(document.body.textContent).toContain('Atlas has gone.');
  });

  it('changes a token imported before where it lies, without the creator', async () => {
    const { importNow, library, work, opened, went } = await book();
    await importNow();
    act(() => work.book.edit({ type: 'renameToken', id: work.store.getState().draft?.tokens[0]?.id ?? '', name: 'Barrow Wight' }));
    await importNow();
    expect([opened.length, library.updated.map(({ change }) => change.name)]).toEqual([1, ['Barrow Wight']]);
    expect(went.slice(3)).toEqual(['closed', 'tokens t1']);
  });
});
