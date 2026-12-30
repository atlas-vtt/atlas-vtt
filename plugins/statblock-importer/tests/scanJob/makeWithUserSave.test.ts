import { beforeAll, expect, it, vi } from 'vitest';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { CLOSES, KEEPS, withCreator, type User } from '../tokens/creatorStandIn';
import { ART, BAT, book, bytesOf, frontmatterOf, pictures, save, WITH_INITIALS } from './bookSaveSupport';
import { bookOver, gate } from './scanBookSupport';
import { atlasWith, memoryVault, tokenLibrary } from './scanFixtures';

/** What an import leaves behind where the user makes only some of the new tokens in Atlas's token creator, or none. */

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };
const CROPPED: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } };
const drawnToken = (name: string, page = 4): DraftAction => ({ type: 'addToken', crop: { ...BAT, page }, name });
const library = (): ReturnType<typeof tokenLibrary> => tokenLibrary([{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Villains' }]);

it('keeps a picture a note names while the user left its token out', async () => {
  const [vault, tokens] = [memoryVault(), library()];
  const first = await save(vault, book(CROPPED), pictures().draw);
  expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md')).image).toContain('Bestiary/art/Aboleth.png');
  const draft = [IN_MONSTERS, drawnToken('Bat')].reduce(draftReducer, first.draft);
  await save(vault, draft, pictures().draw, 'with', withCreator(tokens, { does: () => ({ names: { Bat: 'Bat' } }) }, []));
  expect([tokens.made.map(({ name }) => name), vault.trashed, vault.pictures.has('Bestiary/art/Aboleth.png')]).toEqual([['Bat'], [], true]);
});

it('puts the tokens of initials into the collection the user chose for the others', async () => {
  const tokens = library();
  await save(memoryVault(), book(IN_MONSTERS, WITH_INITIALS, CROPPED), pictures().draw, 'with', withCreator(tokens, { does: (asked) => ({ ...KEEPS(asked), collectionId: 'c2' }) }, []));
  expect(tokens.made.map(({ name, collectionId }) => [name, collectionId]).sort()).toEqual([['Aboleth', 'c2'], ['Goblin', 'c2'], ['Ogre', 'c2']]);
});

it('writes no note, template or folder where the user makes none', async () => {
  const [vault, tokens] = [memoryVault(), library()];
  const { draft } = await save(vault, book(IN_MONSTERS, CROPPED), pictures().draw, 'with', withCreator(tokens, { does: CLOSES }, []));
  expect([[...vault.files.keys()], [...vault.pictures.keys()], tokens.made, draft.library, draft.saved]).toEqual([[], [], [], [], []]);
});

it('forgets an import the user closed, so a later undo gives back the book as the import before it found it', async () => {
  const tokens = library();
  const user: { does: User } = { does: KEEPS };
  const { book: scan, store } = bookOver(book(IN_MONSTERS, { type: 'chooseScope', scope: 'tokens' }, drawnToken('Orc')), { atlas: () => atlasWith({ tokens: withCreator(tokens, user, []) }) });
  await scan.save();
  scan.edit(drawnToken('Bat', 5));
  user.does = CLOSES;
  await scan.save();
  await scan.undo();
  user.does = KEEPS;
  await scan.save();
  await scan.undo();
  expect([store.getState().draft?.library, tokens.removed.flat()]).toEqual([[], ['t1', 't2', 't3']]);
});

/** An Atlas that keeps the keys it is handed, which says when each token was changed too. */
const keeping = (tokens: ReturnType<typeof library>): ReturnType<typeof library> => ({ ...tokens, list: async (id) => (await tokens.list(id)).map((token) => ({ ...token, modifiedAt: 1 })) });

/**
 * Imports `named` tokens, closes the book under the open creator, has the user do what `user` does there, and imports again;
 * resolves with what Atlas was asked to make in all, what the draft records by the token's name in it, and what waits.
 */
async function closedUnderCreator(tokens: ReturnType<typeof library>, named: readonly string[], user: User): Promise<{ readonly asked: readonly string[]; readonly recorded: Readonly<Record<string, string>> }> {
  const open = gate();
  const shown = vi.fn();
  const base = book(IN_MONSTERS, { type: 'chooseScope', scope: 'tokens' }, ...named.map((name, at) => drawnToken(name, at + 4)));
  const made: Promise<unknown>[] = [];
  const creator = withCreator(tokens, { does: user }, []).makeWithUser!;
  const waiting = { ...tokens, makeWithUser: async (...asked: Parameters<typeof creator>) => { shown(); await open.wait; const answer = creator(...asked); made.push(answer); return answer; } };
  const { book: scan, drafts } = bookOver(base, { atlas: () => atlasWith({ tokens: waiting }) });
  const saving = scan.save();
  await vi.waitFor(() => expect(shown).toHaveBeenCalled());
  await Promise.all([scan.close(), saving]);
  open.open();
  await vi.waitFor(() => expect(made).toHaveLength(1));
  await Promise.all(made);

  const kept = await drafts.read(base.pdf.sha256);
  const asked: string[] = [];
  const again = bookOver(kept!, { picture: async () => bytesOf('png'), atlas: () => atlasWith({ tokens: withCreator(tokens, { does: (cards) => { asked.push(...cards.map(({ name }) => name)); return KEEPS(cards); } }, []) }) });
  await again.book.save();
  const { library: recorded = [], tokens: drawn = [] } = again.store.getState().draft ?? {};
  return { asked, recorded: Object.fromEntries(recorded.map(({ of, tokenId }) => [drawn.find(({ id }) => id === of.id)?.name ?? of.id, tokenId])) };
}

it('takes in what the user made after the book closed under the open creator, and makes it no second time', async () => {
  const tokens = library();
  expect(await closedUnderCreator(tokens, ['Orc'], KEEPS)).toEqual({ asked: [], recorded: { Orc: 't1' } });
  expect(tokens.made).toHaveLength(1);
});

it('knows a token it asked for again under another name and in another collection, where Atlas keeps its key', async () => {
  const tokens = keeping(library());
  expect(await closedUnderCreator(tokens, ['Bat'], () => ({ collectionId: 'c2', names: { Bat: 'King' } }))).toEqual({ asked: [], recorded: { Bat: 't1' } });
});

it('takes a token named as another left out in the creator for what it is, and asks for that one again', async () => {
  const tokens = keeping(library());
  expect(await closedUnderCreator(tokens, ['Owl', 'Bat'], () => ({ names: { Bat: 'Owl' } }))).toEqual({ asked: ['Owl'], recorded: { Owl: 't2', Bat: 't1' } });
});
