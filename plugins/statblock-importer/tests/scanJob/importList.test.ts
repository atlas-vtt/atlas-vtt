import { describe, expect, it } from 'vitest';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { importList, statblockStatus } from '../../src/scanJob/book/importList';
import { ART, BAT, book, pictures, save } from './bookSaveSupport';
import { memoryVault } from './scanFixtures';

const DAY = 86_400_000;
const apply = (draft: BookDraft, ...actions: DraftAction[]): BookDraft => actions.reduce(draftReducer, draft);
const onlyTicked = (...ids: string[]): DraftAction[] => ids.map((id) => ({ type: 'toggle', id }));
const TOKEN: DraftAction = { type: 'addToken', name: 'Cave bat', crop: BAT };

/** The book after an import at `at` of what waits in it, and its vault. */
async function imported(draft: BookDraft, at: number, vault = memoryVault()): Promise<BookDraft> {
  const { draft: written } = await save(vault, draft, pictures().draw);
  return draftReducer(written, { type: 'savedAll', from: draft, at });
}

/** The list as words: what waits, and what was imported with when. */
function listed(draft: BookDraft): readonly [readonly unknown[], readonly unknown[]] {
  const { statblocks, tokens, done } = importList(draft);
  return [
    [...statblocks.map((statblock) => statblock.fields.name), ...tokens.map((token) => token.name)],
    done.map((item) => [item.kind === 'statblock' ? item.statblock.fields.name : item.token.name, item.at]),
  ];
}

describe('a book imported over several days', () => {
  it('holds apart what waits for the next import and what earlier ones took, the last first', async () => {
    const vault = memoryVault();
    const monday = await imported(book(...onlyTicked('statblock-3', 'statblock-5'), TOKEN), DAY, vault);
    expect(listed(monday)).toEqual([[], [['Aboleth', DAY], ['Cave bat', DAY]]]);
    const friday = apply(monday, ...onlyTicked('statblock-5'));
    expect(listed(friday)).toEqual([['Ogre'], [['Aboleth', DAY], ['Cave bat', DAY]]]);
    expect(listed(await imported(friday, 5 * DAY, vault))).toEqual([[], [['Ogre', 5 * DAY], ['Aboleth', DAY], ['Cave bat', DAY]]]);
  });

  it('has what the user changes since wait again, until it is as it was or imported', async () => {
    const done = await imported(book(TOKEN), DAY);
    const [name, hp] = [done.tokens[0]?.id ?? '', done.statblocks[0]?.fields.hp];
    const changed = apply(done, { type: 'setField', id: 'statblock-1', key: 'hp', value: 3 }, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } }, { type: 'renameToken', id: name, name: 'Bat swarm' });
    expect(listed(changed)[0]).toEqual(['Aboleth', 'Goblin', 'Bat swarm']);
    expect(statblockStatus(apply(changed, { type: 'setField', id: 'statblock-1', key: 'hp', value: hp }), done.statblocks[0]!)).toBe('imported');
  });

  it('takes what was imported again only where the user asks, and lets them take that back', async () => {
    const done = await imported(book(), DAY);
    expect(listed(apply(done, { type: 'tickAll', included: false }, { type: 'tickAll', included: true }))[0]).toEqual([]);
    const again = apply(done, { type: 'again', kind: 'statblock', id: 'statblock-3' });
    expect(listed(again)[0]).toEqual(['Goblin']);
    const off = apply(again, { type: 'toggle', id: 'statblock-3' });
    expect([listed(off)[0], listed(off)[1].length]).toEqual([[], 3]);
    expect(listed(apply(off, { type: 'again', kind: 'statblock', id: 'statblock-3' }))[0]).toEqual(['Goblin']);
  });

  it('keeps what the user changed in a note, taken over from the vault, as imported', async () => {
    const done = await imported(book(), DAY);
    const path = done.saved.find((file) => file.of.kind === 'note' && file.of.id === 'statblock-1')?.path ?? '';
    const adopted = draftReducer(done, { type: 'adopt', notes: [{ id: 'statblock-1', path, properties: { ...done.saved.find((file) => file.path === path)?.base, hp: 12 }, image: null, pictured: false, asWritten: false }] });
    expect([adopted.statblocks[0]?.fields.hp, listed(adopted)[0]]).toEqual([12, []]);
  });

  it('forgets what is no longer in the book with the next import, and gives back what an undo takes back', async () => {
    const vault = memoryVault();
    const done = await imported(book(...onlyTicked('statblock-3', 'statblock-5')), DAY, vault);
    const without = apply(done, { type: 'removeStatblock', id: 'statblock-1' }, ...onlyTicked('statblock-3'));
    expect(Object.keys((await imported(without, 2 * DAY, vault)).imported)).toEqual(['statblock:statblock-3']);
    const undone = draftReducer(done, { type: 'recordUndone', saved: [], library: [], imported: {} });
    expect(listed(undone)).toEqual([['Aboleth'], []]);
  });

  it('is read back from its file, and an older file\'s records count as imported but for a token changed since', async () => {
    const done = await imported(book(TOKEN), DAY);
    const file = draftFile(done) as Record<string, unknown>;
    expect(parseDraft(JSON.stringify(file), done.pdf.sha256)?.imported).toEqual(done.imported);
    const { imported: _none, ...older } = file;
    expect(listed(parseDraft(JSON.stringify(older), done.pdf.sha256)!)).toEqual([[], [['Aboleth', null], ['Goblin', null], ['Cave bat', null], ['Ogre', null]]]);
    const moved = draftFile(apply(done, { type: 'moveToken', id: done.tokens[0]?.id ?? '', rect: [20, 20, 84, 84] })) as Record<string, unknown>;
    const { imported: _nor, ...olderMoved } = moved;
    expect(listed(parseDraft(JSON.stringify(olderMoved), done.pdf.sha256)!)[0]).toEqual(['Cave bat']);
  });
});
