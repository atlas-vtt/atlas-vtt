// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import type { MadeToken, NewToken, TokenLibrary } from '../../src/atlas/atlasLibrary';
import { memoryApp, tokenLibrary, type LibraryStandIn } from '../scanJob/scanFixtures';
import { openBook } from './tokenBookRig';
import { mountPanel } from './tokensPanel';

/**
 * New tokens are made by the user in Atlas's token creator, which the import opens: Atlas has none of them before, and the
 * book records those the user made, in the collection they chose there.
 */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

type Asked = readonly Omit<NewToken, 'collectionId'>[];
/** What the user does in Atlas's token creator: the names they give, by the ones handed over; a name left out is not made. */
type User = (asked: Asked) => { readonly collectionId?: string; readonly names: Readonly<Record<string, string>> };

const KEEPS: User = (asked) => ({ names: Object.fromEntries(asked.map(({ name }) => [name, name])) });
const CLOSES: User = () => ({ names: {} });

/** `library`, with a token creator in which `user.does` what it does. */
function withCreator(library: LibraryStandIn, user: { does: User }, opened: { asked: Asked; collectionId: string }[]): TokenLibrary {
  return {
    ...library,
    makeWithUser: async (asked, collectionId) => {
      opened.push({ asked, collectionId });
      const done = user.does(asked);
      const into = done.collectionId ?? collectionId;
      return Promise.all(asked.map(async (token): Promise<MadeToken | null> => {
        const name = done.names[token.name];
        return name === undefined ? null : { ...await library.create({ ...token, name, collectionId: into }), collectionId: into };
      }));
    },
  };
}

async function book(does: User = KEEPS): Promise<{ readonly library: LibraryStandIn; readonly opened: { asked: Asked; collectionId: string }[]; readonly user: { does: User }; readonly work: NonNullable<Awaited<ReturnType<typeof openBook>>['job']['tokens']>; readonly panel: ReturnType<typeof mountPanel>; readonly importNow: () => Promise<void> }> {
  const vault = memoryApp();
  const library = tokenLibrary([{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Villains' }]);
  const user = { does };
  const opened: { asked: Asked; collectionId: string }[] = [];
  const rig = await openBook({ library: withCreator(library, user, opened), app: vault.app });
  const panel = mountPanel({ job: rig.job, vault });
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
  return { library, opened, user, work, panel, importNow };
}

describe('an import of new tokens', () => {
  it('opens Atlas\'s token creator at once, with the likely collection, the pictures and the book\'s tag, in the book\'s order', async () => {
    const { opened, importNow, library, work } = await book();
    await importNow();
    // No question about the collection first: it is asked there.
    expect(document.body.querySelector('.asi-book-save-dialog')).toBeNull();
    expect(opened.map(({ asked, collectionId }) => [collectionId, asked.map(({ name, tags }) => [name, tags])])).toEqual([['c1', [['Wight', ['Deep Dwellers']], ['Ghoul', ['Deep Dwellers']], ['Ghast', ['Deep Dwellers']]]]]);
    const { draft, step } = work.store.getState();
    expect([library.made.length, step, draft?.library.length, draft?.savedContent === null]).toEqual([3, 'saved', 3, false]);
  });

  it('makes nothing where the user closes the creator: the book is as it was, and can be imported again', async () => {
    const { opened, importNow, library, work, user, panel } = await book(CLOSES);
    await importNow();
    const { draft, step, saving, lastImport } = work.store.getState();
    expect([library.made, step, saving.kind, lastImport, draft?.library, draft?.pending, panel.host.querySelectorAll('.asi-token-row').length]).toEqual([[], 'book', 'idle', null, [], undefined, 3]);
    user.does = KEEPS;
    await importNow();
    expect([opened.length, library.made.length, work.store.getState().step]).toEqual([2, 3, 'saved']);
  });

  it('records what the user made, under the collection and names they chose, and offers the rest again', async () => {
    const { opened, importNow, library, work, user } = await book(() => ({ collectionId: 'c2', names: { Wight: 'Barrow King', Ghast: 'Ghast' } }));
    await importNow();
    const { draft, summary } = work.store.getState();
    expect([library.made.map(({ name, collectionId }) => [name, collectionId]), draft?.collectionId, summary?.library?.tokens, summary?.library?.collection, draft?.savedContent]).toEqual([[['Barrow King', 'c2'], ['Ghast', 'c2']], 'c2', 2, 'Villains', null]);
    user.does = KEEPS;
    act(() => work.book.reopen());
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

  it('changes a token imported before where it lies, without the creator', async () => {
    const { importNow, library, work, opened } = await book();
    await importNow();
    act(() => work.book.reopen());
    act(() => work.book.edit({ type: 'renameToken', id: work.store.getState().draft?.tokens[0]?.id ?? '', name: 'Barrow Wight' }));
    await importNow();
    expect([opened.length, library.updated.map(({ change }) => change.name)]).toEqual([1, ['Barrow Wight']]);
  });
});
