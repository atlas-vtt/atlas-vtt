import { describe, expect, it } from 'vitest';
import type { TokenLibrary } from '../../src/atlas/atlasLibrary';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { importList, statblockStatus } from '../../src/scanJob/book/importList';
import { planBook } from '../../src/scanJob/book/bookPlan';
import { ART, BAT, book, everythingIn, NAMES, pictures, propertiesOf, save } from './bookSaveSupport';
import { memoryVault, tokenLibrary } from './scanFixtures';
import { withCreator } from '../tokens/creatorStandIn';

const DAY = 86_400_000;
const apply = (draft: BookDraft, ...actions: DraftAction[]): BookDraft => actions.reduce(draftReducer, draft);
const onlyTicked = (...ids: string[]): DraftAction[] => ids.map((id) => ({ type: 'toggle', id }));
const TOKEN: DraftAction = { type: 'addToken', name: 'Cave bat', crop: BAT };

/** The book after an import at `at` of what waits in it, and its vault. */
async function imported(draft: BookDraft, at: number, vault = memoryVault(), tokens: TokenLibrary | null = null): Promise<BookDraft> {
  const { draft: written, finished } = await save(vault, draft, pictures().draw, 'with', tokens);
  return draftReducer(written, { type: 'imported', from: draft, finished, at });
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
    const { imports: _none, ...older } = file;
    // A picture file does not say what its token was called: that one is asked for once more.
    expect(listed(parseDraft(JSON.stringify(older), done.pdf.sha256)!)).toEqual([['Cave bat'], [['Aboleth', null], ['Goblin', null], ['Ogre', null]]]);
  });
});

describe('what an import did not finish', () => {
  const ONE: DraftAction[] = onlyTicked('statblock-3', 'statblock-5');
  const HP = (value: number): DraftAction => ({ type: 'setField', id: 'statblock-1', key: 'hp', value });
  const DRAWN: DraftAction = { type: 'addToken', name: 'Aboleth', statblock: 'statblock-1', crop: BAT };
  const IN_C1: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };

  it('holds a value put back after an import that failed partway: the note has the other one', async () => {
    const vault = memoryVault();
    const first = await imported(book(...ONE), DAY, vault);
    const [was, asked] = [first.statblocks[0]?.fields.hp, apply(first, HP(9876), TOKEN)];
    const partly = await save(vault, asked, pictures([BAT]).draw);
    expect([partly.failed, partly.finished]).toEqual([1, { statblocks: ['statblock-1'], tokens: [], begun: [] }]);
    const after = draftReducer(partly.draft, { type: 'imported', from: asked, finished: partly.finished, at: 2 * DAY });
    expect(listed(after)[0]).toEqual(['Cave bat']);
    expect(listed(apply(after, { type: 'setField', id: 'statblock-1', key: 'hp', value: was }))[0]).toEqual(['Aboleth', 'Cave bat']);
  });

  it('is a statblock whose picture the user left out in the token creator, and a token asked for again they left out', async () => {
    const [library, user] = [tokenLibrary(), { does: () => ({ names: { Goblin: 'Goblin' } }) }];
    const creator = withCreator(library, user, []);
    const draft = book(IN_C1, { type: 'toggle', id: 'statblock-5' }, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: BAT } });
    expect((await save(memoryVault(), draft, pictures().draw, 'with', creator)).finished.statblocks).toEqual(['statblock-3']);
  });

  it('forgets a statblock taken out of the book though that import failed: the same place framed again is another creature', async () => {
    const vault = memoryVault();
    const first = await imported(book(...ONE), DAY, vault);
    const { draft, failed } = await save(vault, apply(first, { type: 'removeStatblock', id: 'statblock-1' }, TOKEN), pictures([BAT]).draw);
    expect([failed, draft.imported]).toEqual([1, {}]);
  });

  it('never takes away a picture a note still names, and has that note follow its token into Atlas\'s library', async () => {
    const vault = memoryVault();
    const first = await imported(book(...ONE, DRAWN), DAY, vault);
    const [token] = first.tokens;
    const alone = apply(first, IN_C1, { type: 'moveToken', id: token?.id ?? '', rect: [11, 11, 75, 75] }, { type: 'chooseScope', scope: 'tokens' });
    const library = tokenLibrary();
    await save(vault, alone, pictures().draw, 'with', library);
    expect(vault.trashed).toEqual([]);
    const both = await save(vault, apply(alone, { type: 'chooseScope', scope: 'ticked' }), pictures().draw, 'with', library);
    expect(propertiesOf(vault.files.get('Bestiary/Aboleth.md')).image).toBe(both.draft.library.find(({ of }) => of.kind === 'token')?.imagePath);
  });

  it('makes no token anew that the user took out of the vault as the values of its statblock change', async () => {
    const first = await imported(book(...ONE, DRAWN, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), DAY);
    const plan = planBook(apply(first, HP(100)), { notes: [], art: [], tokens: [] }, NAMES);
    expect([plan.notes.length, plan.tokens]).toEqual([1, []]);
  });

  it('shows a token drawn later for a statblock already imported on that statblock, which waits again for it', async () => {
    const first = await imported(book(...ONE), DAY);
    const drawn = apply(first, DRAWN);
    expect(importList(drawn).waiting.map((item) => (item.kind === 'statblock' ? [item.statblock.id, item.worn?.name] : item.token.name))).toEqual([['statblock-1', 'Aboleth']]);
    // Off the list, its token still waits, and shows by itself.
    expect(importList(apply(drawn, ...onlyTicked('statblock-1'))).waiting.map((item) => item.kind)).toEqual(['token']);
  });

  it('is not what was read again with its values in another order', async () => {
    const done = await imported(book(...ONE), DAY);
    const [aboleth] = done.statblocks;
    const turned = Object.fromEntries(Object.entries(aboleth?.fields ?? {}).reverse());
    expect(listed(apply(done, { type: 'setFields', id: 'statblock-1', values: { ...turned, hp: 1 } }, { type: 'setFields', id: 'statblock-1', values: turned }))[0]).toEqual([]);
  });

  it('keeps what an older version was given to change, but not what it left as it was', async () => {
    const reopened = (draft: BookDraft): BookDraft => {
      const { imports: _none, ...older } = draftFile(draft) as Record<string, unknown>;
      return parseDraft(JSON.stringify(older), draft.pdf.sha256)!;
    };
    const done = await imported(book(...ONE, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, IN_C1, { type: 'addToken', name: 'Bat', crop: BAT }), DAY, memoryVault(), tokenLibrary());
    expect(listed(reopened(done))[0]).toEqual([]);
    expect(listed(reopened(apply(done, { type: 'setArt', id: 'statblock-1', art: null })))[0]).toEqual(['Aboleth']);
    expect(listed(reopened(apply(done, { type: 'chooseTemplate', id: 'statblock-1', templateId: 'builtin:cairn-creature' })))[0]).toEqual(['Aboleth']);
    expect(listed(reopened(apply(done, { type: 'renameToken', id: 't1', name: 'Wolf' })))[0]).toEqual(['Wolf']);
    expect(listed(reopened(apply(done, HP(9876))))[0]).toEqual(['Aboleth']);
    expect(listed(reopened(apply(done, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: { ...ART, page: 3 } } })))[0]).toEqual(['Aboleth']);
  });

  it('is a note written without its new picture: put back as it was, it is still another than the one imported', async () => {
    const vault = memoryVault();
    const first = await imported(book(...ONE), DAY, vault);
    const asked = apply(first, HP(9876), { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } });
    const partly = await save(vault, asked, pictures([ART]).draw);
    const after = draftReducer(partly.draft, { type: 'imported', from: asked, finished: partly.finished, at: 2 * DAY });
    expect(listed(apply(after, { type: 'resetField', id: 'statblock-1', key: 'hp' }, { type: 'setArt', id: 'statblock-1', art: null }))[0]).toEqual(['Aboleth']);
  });

  it('is a note or a picture the user changed otherwise, which keeps theirs', async () => {
    const vault = memoryVault();
    const first = await imported(book(...ONE, TOKEN), DAY, vault);
    await vault.replace('Bestiary/Aboleth.md', '---\nname: [\n---\nbody');
    await vault.replaceBinary('Bestiary/tokens/Cave bat.png', new ArrayBuffer(4));
    const next = await imported(apply(first, HP(9876), { type: 'moveToken', id: 't1', rect: [20, 20, 80, 80] }), 2 * DAY, vault);
    expect(listed(next)[0]).toEqual(['Aboleth', 'Cave bat']);
  });

  it('is a note whose picture was moved in the vault', async () => {
    const vault = memoryVault();
    const pictured = await imported(book(...ONE, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), DAY, vault);
    expect(listed(apply(pictured, { type: 'moved', from: 'Bestiary/art/Aboleth.png', to: 'Bestiary/art/old/Aboleth.png' }))[0]).toEqual(['Aboleth']);
  });

  it('is one whose old picture could not be taken away, which the next import tries again', async () => {
    const vault = memoryVault();
    const pictured = await imported(book(...ONE, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), DAY, vault);
    const locked = { ...vault, trash: () => Promise.reject(new Error('locked')) };
    const after = await imported(apply(pictured, { type: 'setArt', id: 'statblock-1', art: null }), 2 * DAY, locked);
    expect(listed(after)[0]).toEqual(['Aboleth']);
  });

  it('keeps the picture another note names from the same import, and the day of a token nothing changed', async () => {
    const vault = memoryVault();
    const pictured = await imported(book(...ONE, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), DAY, vault);
    await imported(apply(pictured, { type: 'setArt', id: 'statblock-1', art: null }, ...onlyTicked('statblock-3'), { type: 'setArt', id: 'statblock-3', art: { kind: 'vault', path: 'Bestiary/art/Aboleth.png' } }), 2 * DAY, vault);
    expect(vault.exists('Bestiary/art/Aboleth.png')).toBe(true);
    const library = tokenLibrary();
    const drawn = await imported(book(...ONE, IN_C1, DRAWN), DAY, memoryVault(), library);
    expect((await imported(apply(drawn, HP(7)), 2 * DAY, memoryVault(), library)).imported['token:t1']?.at).toBe(DAY);
  });

  it('stays asked for while its name is typed, and is taken off with all the others', async () => {
    const done = await imported(book(...ONE, IN_C1, TOKEN), DAY, memoryVault(), tokenLibrary());
    const again = apply(done, { type: 'again', kind: 'token', id: 't1' }, { type: 'renameToken', id: 't1', name: 'x' }, { type: 'renameToken', id: 't1', name: 'Cave bat' });
    expect(listed(again)[0]).toEqual(['Cave bat']);
    expect(listed(apply(done, { type: 'again', kind: 'statblock', id: 'statblock-1' }, { type: 'tickAll', included: false }, { type: 'tickAll', included: true }))[0]).toEqual(['Goblin', 'Ogre']);
  });

  it('asks for nothing again once the user took that back: all ticked, only the others wait', async () => {
    const done = await imported(book(...ONE), DAY);
    const back = apply(done, { type: 'again', kind: 'statblock', id: 'statblock-1' }, ...onlyTicked('statblock-1'), { type: 'tickAll', included: true });
    expect(listed(back)[0]).toEqual(['Goblin', 'Ogre']);
    const all = everythingIn(back);
    expect(listed(draftReducer(back, { type: 'imported', from: back, finished: all, at: 2 * DAY }))[0]).toEqual([]);
  });
});
