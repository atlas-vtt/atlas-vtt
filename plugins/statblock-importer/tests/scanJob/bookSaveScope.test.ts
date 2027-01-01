import { describe, expect, it } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { planBook } from '../../src/scanJob/book/bookPlan';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { saveStateOf } from '../../src/scanJob/book/saveState';
import { ART, BAT, book, bytesOf, NAMES, pictures, propertiesOf, save, WITH_INITIALS, everythingIn } from './bookSaveSupport';
import { memoryVault, tokenLibrary } from './scanFixtures';

const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };
const NO_NAMES = { notes: [], art: [], tokens: [] };

function apply(draft: BookDraft, ...actions: DraftAction[]): BookDraft {
  return actions.reduce(draftReducer, draft);
}

/** The draft after an import of what waited in it, whose records `draft` holds. */
const taken = (draft: BookDraft, at = 1): BookDraft => draftReducer(draft, { type: 'imported', from: draft, finished: everythingIn(draft), at });

describe('what an import takes', () => {
  it('is every ticked statblock not imported as it stands: an import later takes only what is new or changed', async () => {
    const vault = memoryVault();
    const first = await save(vault, book({ type: 'toggle', id: 'statblock-5' }), pictures().draw);
    expect([...vault.files.keys()].sort()).toEqual(['Bestiary/Aboleth.md', 'Bestiary/Goblin.md']);
    const next = apply(taken(first.draft), { type: 'toggle', id: 'statblock-5' }, { type: 'setField', id: 'statblock-1', key: 'hp', value: 99 });
    expect(planBook(next, NO_NAMES, NAMES).notes.map((note) => note.id)).toEqual(['statblock-1', 'statblock-5']);
    // A note the user took out of the vault since stays out.
    vault.files.delete('Bestiary/Goblin.md');
    const second = await save(vault, next, pictures().draw);
    expect([second.failed, [...vault.files.keys()].sort()]).toEqual([0, ['Bestiary/Aboleth.md', 'Bestiary/Ogre.md']]);
    // Asked for again, it is written once more.
    await save(vault, apply(taken(second.draft), { type: 'again', kind: 'statblock', id: 'statblock-3' }), pictures().draw);
    expect([...vault.files.keys()].sort()).toEqual(['Bestiary/Aboleth.md', 'Bestiary/Goblin.md', 'Bestiary/Ogre.md']);
  });

  it('leaves the library token of a statblock imported before, ticked or not', () => {
    const recorded = apply(book(IN_MONSTERS), {
      type: 'recordSaved',
      saved: ['statblock-1', 'statblock-3', 'statblock-5'].map((id) => ({ of: { kind: 'note', id }, path: `Bestiary/${id}.md`, written: 'w', made: 'm' })),
      library: [{ of: { kind: 'art', id: 'statblock-1' }, tokenId: 't1', imagePath: 'Atlas/tokens/Aboleth.png', made: { art: 'a', name: 'Aboleth', statblockPath: 'Bestiary/statblock-1.md' } }],
    });
    const draft = taken(recorded);
    for (const each of [draft, apply(draft, WITH_INITIALS), apply(draft, { type: 'tickAll', included: false })]) {
      const { notes, tokens, initials, stale } = planBook(each, NO_NAMES, NAMES, 'c1');
      expect([notes, tokens, initials, stale]).toEqual([[], [], [], []]);
    }
  });

  it('names the token drawn for a statblock in its note though that token was imported alone before', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const drawn: DraftAction = { type: 'addToken', name: 'Goblin', crop: BAT, statblock: 'statblock-3' };
    const alone = await save(vault, book(IN_MONSTERS, drawn, { type: 'chooseScope', scope: 'tokens' }), pictures().draw, 'with', library);
    const [token] = alone.draft.library;
    const after = draftReducer(alone.draft, { type: 'imported', from: alone.draft, finished: alone.finished, at: 1 });
    await save(vault, apply(after, { type: 'chooseScope', scope: 'ticked' }), pictures().draw, 'with', library);
    expect([library.made.length, propertiesOf(vault.files.get('Bestiary/Goblin.md')).image]).toEqual([1, token?.imagePath]);
    expect(library.updated).toEqual([{ id: token?.tokenId, change: { statblockPath: 'Bestiary/Goblin.md' } }]);
  });
});

describe('saving a book again', () => {
  it('of tokens only, makes the tokens drawn on the pages and neither writes nor removes a statblock note', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book(IN_MONSTERS), pictures().draw, 'with', library);
    const notes = new Map(vault.files);
    const tokensOnly = apply(first.draft, { type: 'toggle', id: 'statblock-3' }, { type: 'setField', id: 'statblock-1', key: 'hp', value: 1 }, { type: 'addToken', name: 'Torch bearer', crop: ART }, { type: 'chooseScope', scope: 'tokens' });
    const saved = await save(vault, tokensOnly, pictures().draw, 'with', library);
    expect(saved.failed).toBe(0);
    expect(vault.files).toEqual(notes);
    expect(vault.trashed).toEqual([]);
    expect(library.made.map((token) => token.name)).toEqual(['Torch bearer']);
  });

  it('makes new art a token of the library and sets the picture of the note saved earlier', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book(IN_MONSTERS), pictures().draw, 'with', library);
    const aboleth = vault.files.get('Bestiary/Aboleth.md');
    const second = await save(vault, apply(first.draft, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } }), pictures().draw, 'with', library);
    expect(second.failed).toBe(0);
    expect(library.made.map((token) => [token.name, token.statblockPath])).toEqual([['Goblin', 'Bestiary/Goblin.md']]);
    expect(propertiesOf(vault.files.get('Bestiary/Goblin.md'))).toMatchObject({ image: 'Atlas/tokens/Goblin 1.png' });
    expect(vault.files.get('Bestiary/Aboleth.md')).toBe(aboleth);
  });

  it('says which picture files the user changed since, which stay, and leaves their tokens waiting', async () => {
    const vault = memoryVault();
    const drawn = apply(book(), { type: 'addToken', name: 'Bat', crop: ART }, { type: 'chooseScope', scope: 'tokens' });
    const first = await save(vault, drawn, pictures().draw);
    const [path] = [...vault.pictures.keys()];
    if (path === undefined) throw new Error('No picture was written.');
    vault.pictures.set(path, bytesOf('painted over'));
    const moved = apply(first.draft, { type: 'moveToken', id: first.draft.tokens[0]?.id ?? '', rect: [10, 10, 80, 80] });
    const second = await save(vault, moved, pictures().draw);
    expect([second.keptFiles, second.finished.tokens, new TextDecoder().decode(vault.pictures.get(path))]).toEqual([[path], [], 'painted over']);
  });

  it('writes into a note the user changed since only its picture and the values the book changed, and keeps the rest of it', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    const edited = (vault.files.get('Bestiary/Goblin.md') ?? '').replace('hp: 150', 'hp: 7');
    vault.files.set('Bestiary/Goblin.md', `${edited}My own lines.\n`);
    const art = apply(first.draft, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } }, { type: 'setField', id: 'statblock-3', key: 'ac', value: 30 });
    const second = await save(vault, art, pictures().draw);
    expect([second.failed, second.patched, second.conflicts]).toEqual([0, ['Bestiary/Goblin.md'], []]);
    const goblin = vault.files.get('Bestiary/Goblin.md');
    expect(propertiesOf(goblin)).toMatchObject({ image: 'Bestiary/art/Goblin.png', hp: 7, ac: 30 });
    expect(goblin).toContain('My own lines.');
    const third = await save(vault, draftReducer(second.draft, { type: 'setField', id: 'statblock-3', key: 'ac', value: 31 }), pictures().draw);
    expect([third.patched, third.conflicts, propertiesOf(vault.files.get('Bestiary/Goblin.md'))]).toMatchObject([['Bestiary/Goblin.md'], [], { hp: 7, ac: 31 }]);
    expect(vault.files.get('Bestiary/Goblin.md')).toContain('My own lines.');
  });

  it('writes nothing when saved twice in a row with nothing changed', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const draw = pictures();
    const draft = book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'addToken', name: 'Cave bat', crop: BAT });
    const first = await save(vault, draft, draw.draw, 'with', library);
    vault.files.set('Bestiary/Aboleth.md', `${vault.files.get('Bestiary/Aboleth.md') ?? ''}Notes of the table.\n`);
    const second = await save(vault, first.draft, draw.draw, 'with', library);
    const files = new Map(vault.files);
    const third = await save(vault, second.draft, draw.draw, 'with', library);
    expect([third.failed, third.patched, third.conflicts, third.keptPictures]).toEqual([0, [], [], []]);
    expect(vault.files).toEqual(files);
    expect([library.made.length, library.removed, draw.drawn.length]).toEqual([2, [], 2]);
    expect(third.draft.saved).toEqual(second.draft.saved);
    const marked = draftReducer(third.draft, { type: 'imported', from: third.draft, finished: everythingIn(third.draft), at: 1 });
    expect([saveStateOf(third.draft), saveStateOf(marked), saveStateOf(apply(marked, { type: 'setField', id: 'statblock-1', key: 'hp', value: 7 }))]).toEqual(['changed', 'saved', 'changed']);
  });
});
