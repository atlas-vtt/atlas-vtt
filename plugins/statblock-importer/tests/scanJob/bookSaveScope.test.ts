import { describe, expect, it } from 'vitest';
import { fileKey, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { planBook } from '../../src/scanJob/book/bookPlan';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { saveStateOf } from '../../src/scanJob/book/saveState';
import { ART, BAT, book, NAMES, pictures, propertiesOf, save, WITH_INITIALS } from './bookSaveSupport';
import { memoryVault, tokenLibrary } from './scanFixtures';

const ONLY_ART: DraftAction = { type: 'chooseScope', scope: 'art' };
const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };
const NO_NAMES = { notes: [], art: [], tokens: [] };

function apply(draft: BookDraft, ...actions: DraftAction[]): BookDraft {
  return actions.reduce(draftReducer, draft);
}

describe('the plan of a save of only the statblocks with art', () => {
  it('plans a note for each ticked statblock with art, and leaves what earlier saves made of the others', () => {
    const draft = apply(book({ type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } }), ONLY_ART, { type: 'toggle', id: 'statblock-5' }, {
      type: 'recordSaved',
      saved: ['statblock-1', 'statblock-3', 'statblock-5'].map((id) => ({ of: { kind: 'note', id }, path: `Bestiary/${id}.md`, written: 'w', made: 'm' })),
      library: [],
    });
    const plan = planBook(draft, NO_NAMES, NAMES);
    expect(plan.notes.map((note) => note.id)).toEqual(['statblock-3']);
    // Neither the unticked statblock's note nor the one left out for having no art goes.
    expect(plan.stale.map((file) => fileKey(file.of))).toEqual([]);
    const everything = planBook(draftReducer(draft, { type: 'chooseScope', scope: 'ticked' }), NO_NAMES, NAMES);
    expect(everything.notes.map((note) => note.id)).toEqual(['statblock-1', 'statblock-3']);
  });

  it('keeps the library token of a statblock left out, ticked or not', () => {
    const draft = apply(book(IN_MONSTERS), ONLY_ART, {
      type: 'recordSaved',
      saved: [],
      library: [{ of: { kind: 'art', id: 'statblock-1' }, tokenId: 't1', imagePath: 'Atlas/tokens/Aboleth.png', made: { art: 'a', name: 'Aboleth', statblockPath: 'Bestiary/statblock-1.md' } }],
    });
    for (const each of [draft, apply(draft, WITH_INITIALS), apply(draft, { type: 'toggle', id: 'statblock-1' })]) {
      const { notes, tokens, initials } = planBook(each, NO_NAMES, NAMES, 'c1');
      expect([notes, tokens, initials]).toEqual([[], [], []]);
    }
  });
});

describe('saving a book again', () => {
  it('writes only the ticked statblocks with art, and neither writes nor removes the others', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(ONLY_ART, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), pictures().draw);
    expect([...vault.files.keys()]).toEqual(['Bestiary/Aboleth.md']);
    const everything = await save(vault, draftReducer(first.draft, { type: 'chooseScope', scope: 'ticked' }), pictures().draw);
    expect([...vault.files.keys()].sort()).toEqual(['Bestiary/Aboleth.md', 'Bestiary/Goblin.md', 'Bestiary/Ogre.md']);
    const ogre = vault.files.get('Bestiary/Ogre.md');
    const again = apply(everything.draft, ONLY_ART, { type: 'setField', id: 'statblock-5', key: 'hp', value: 99 }, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: BAT } });
    const saved = await save(vault, again, pictures().draw);
    expect(saved.failed).toBe(0);
    expect(vault.files.get('Bestiary/Ogre.md')).toBe(ogre);
    expect(vault.trashed).toEqual([]);
    expect(propertiesOf(vault.files.get('Bestiary/Goblin.md'))).toMatchObject({ image: 'Bestiary/art/Goblin.png' });
  });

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
    const second = await save(vault, apply(first.draft, ONLY_ART, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } }), pictures().draw, 'with', library);
    expect(second.failed).toBe(0);
    expect(library.made.map((token) => [token.name, token.statblockPath])).toEqual([['Goblin', 'Bestiary/Goblin.md']]);
    expect(propertiesOf(vault.files.get('Bestiary/Goblin.md'))).toMatchObject({ image: 'Atlas/tokens/Goblin 1.png' });
    expect(vault.files.get('Bestiary/Aboleth.md')).toBe(aboleth);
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
    const draft = book(IN_MONSTERS, ONLY_ART, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'addToken', name: 'Cave bat', crop: BAT });
    const first = await save(vault, draft, draw.draw, 'with', library);
    vault.files.set('Bestiary/Aboleth.md', `${vault.files.get('Bestiary/Aboleth.md') ?? ''}Notes of the table.\n`);
    const second = await save(vault, first.draft, draw.draw, 'with', library);
    const files = new Map(vault.files);
    const third = await save(vault, second.draft, draw.draw, 'with', library);
    expect([third.failed, third.patched, third.conflicts, third.keptPictures]).toEqual([0, [], [], []]);
    expect(vault.files).toEqual(files);
    expect([library.made.length, library.removed, draw.drawn.length]).toEqual([2, [], 2]);
    expect(third.draft.saved).toEqual(second.draft.saved);
    const marked = draftReducer(third.draft, { type: 'savedAll', from: third.draft });
    expect([saveStateOf(third.draft), saveStateOf(marked), saveStateOf(draftReducer(marked, { type: 'chooseScope', scope: marked.saveScope }))]).toEqual(['changed', 'saved', 'saved']);
  });
});
