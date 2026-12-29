import { describe, expect, it } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { findMatches, noteCandidates, type CollectionToken, type ExistingPlaces, type FolderNote } from '../../src/scanJob/book/existingMatches';
import { ART, BAT, book, NAMES, WITH_INITIALS } from './bookSaveSupport';

const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };

function note(name: string, image: string | null = null): FolderNote {
  return { path: `Bestiary/${name}.md`, properties: { statblock: true, name }, image, pictured: image !== null };
}

function token(id: string, name: string, statblockPath: string | null = null, linksNote = statblockPath !== null): CollectionToken {
  return { id, name, imagePath: `Atlas/tokens/${id}.webp`, statblockPath, linksNote };
}

function places(notes: readonly FolderNote[], tokens: readonly CollectionToken[] | null = null, others: readonly string[] = []): ExistingPlaces {
  return { folderNames: [...notes.map((each) => each.path.slice('Bestiary/'.length, -3)), ...others], notes, tokens };
}

function found(draft: BookDraft, where: ExistingPlaces): unknown[] {
  return findMatches(draft, NAMES, where).map((match) => ({ id: match.id, note: match.kind === 'statblock' ? match.note?.path ?? null : undefined, token: match.token?.id ?? null }));
}

describe('notes and tokens an earlier import made, found before a save', () => {
  it('finds a statblock\'s note by the name the save would give it, passing over a file that is no statblock note', () => {
    const draft = book();
    const where = places([note('Aboleth'), note('Goblin 2')], null, ['Goblin', 'Lair']);
    expect(found(draft, where)).toEqual([
      { id: 'statblock-1', note: 'Bestiary/Aboleth.md', token: null },
      { id: 'statblock-3', note: 'Bestiary/Goblin 2.md', token: null },
    ]);
    expect(noteCandidates(draft, NAMES, where.folderNames).sort()).toEqual(['Bestiary/Aboleth.md', 'Bestiary/Goblin 2.md', 'Bestiary/Goblin.md']);
  });

  it('gives two statblocks of one name the notes the save gave them, one each', () => {
    const draft = book({ type: 'setField', id: 'statblock-5', key: 'name', value: 'Goblin' });
    expect(found(draft, places([note('Goblin 2'), note('Goblin')]))).toEqual([
      { id: 'statblock-3', note: 'Bestiary/Goblin.md', token: null },
      { id: 'statblock-5', note: 'Bestiary/Goblin 2.md', token: null },
    ]);
  });

  it('finds a token linked to the statblock\'s note before one of its name, and never one linked to another note the vault holds', () => {
    const draft = book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'setArt', id: 'statblock-5', art: { kind: 'crop', crop: ART } });
    const tokens = [
      token('named', 'Aboleth'),
      token('linked', 'Elder aboleth', 'Bestiary/Aboleth.md'),
      token('other note', 'Ogre', 'Hills/Ogre.md'),
      token('dead link', 'Ogre', 'Gone/Ogre.md', false),
    ];
    expect(found(draft, places([note('Aboleth')], tokens))).toEqual([
      { id: 'statblock-1', note: 'Bestiary/Aboleth.md', token: 'linked' },
      { id: 'statblock-5', note: null, token: 'dead link' },
    ]);
  });

  it('finds a token linked to the note a statblock\'s new note would be', () => {
    const draft = book(IN_MONSTERS, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } });
    expect(found(draft, places([], [token('linked', 'Goblin boss', 'Bestiary/Goblin.md', false)]))).toEqual([{ id: 'statblock-3', note: null, token: 'linked' }]);
  });

  it('finds a token for a statblock without art only where its note names a picture', () => {
    const draft = book(IN_MONSTERS);
    const tokens = [token('aboleth', 'Aboleth', 'Bestiary/Aboleth.md'), token('goblin', 'Goblin', 'Bestiary/Goblin.md')];
    expect(found(draft, places([note('Aboleth', 'Atlas/tokens/aboleth.webp'), note('Goblin')], tokens))).toEqual([
      { id: 'statblock-1', note: 'Bestiary/Aboleth.md', token: 'aboleth' },
      { id: 'statblock-3', note: 'Bestiary/Goblin.md', token: null },
    ]);
  });

  it('finds a statblock without art its token by the note it was linked to, never one of the user\'s own or a starter by its name', () => {
    const draft = book(IN_MONSTERS, WITH_INITIALS);
    const tokens = [token('starter', 'Aboleth'), token('own goblin', 'Goblin'), token('linked', 'Goblin', 'Bestiary/Goblin.md'), token('note gone', 'Ogre', 'Gone/Ogre.md', false)];
    expect(found(draft, places([note('Goblin')], tokens))).toEqual([
      { id: 'statblock-3', note: 'Bestiary/Goblin.md', token: 'linked' },
      { id: 'statblock-5', note: null, token: 'note gone' },
    ]);
    const drawn = draftReducer(draft, { type: 'addToken', name: 'Ogre', crop: BAT });
    expect(found(drawn, places([note('Goblin')], tokens)).map((each) => (each as { id: string }).id)).toEqual(['statblock-3']);
  });

  it('finds no token drawn on the pages, though the collection has one of its name: that is another book\'s or the user\'s own', () => {
    const draft = book(IN_MONSTERS, { type: 'addToken', name: 'Cave bat', crop: BAT }, { type: 'addToken', name: 'Torch', crop: BAT });
    expect(found(draft, places([], [token('bat', 'Cave bat'), token('rat', 'Rat')]))).toEqual([]);
  });

  it('finds nothing for statblocks and tokens the draft records, nor a token it records for another', () => {
    const recorded = draftReducer(book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'addToken', name: 'Cave bat', crop: BAT }), {
      type: 'recordSaved',
      saved: [{ of: { kind: 'note', id: 'statblock-1' }, path: 'Bestiary/Aboleth.md', written: 'w', made: 'm' }],
      library: [
        { of: { kind: 'art', id: 'statblock-1' }, tokenId: 'aboleth', imagePath: 'Atlas/tokens/aboleth.webp', made: { art: '', name: 'Aboleth', statblockPath: 'Bestiary/Aboleth.md' } },
        { of: { kind: 'token', id: 't1' }, tokenId: 'bat', imagePath: 'Atlas/tokens/bat.webp', made: { art: '', name: 'Cave bat', statblockPath: null } },
      ],
    });
    const goblinArt = draftReducer(recorded, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } });
    expect(found(goblinArt, places([note('Aboleth')], [token('aboleth', 'Goblin'), token('bat', 'Cave bat')]))).toEqual([]);
    expect(noteCandidates(goblinArt, NAMES, ['Aboleth'])).toEqual([]);
  });

  it('looks only at the statblocks this save writes', () => {
    const draft = book({ type: 'toggle', id: 'statblock-1' }, { type: 'chooseScope', scope: 'art' }, { type: 'setArt', id: 'statblock-5', art: { kind: 'crop', crop: ART } });
    expect(found(draft, places([note('Aboleth'), note('Goblin'), note('Ogre')]))).toEqual([{ id: 'statblock-5', note: 'Bestiary/Ogre.md', token: null }]);
  });
});
