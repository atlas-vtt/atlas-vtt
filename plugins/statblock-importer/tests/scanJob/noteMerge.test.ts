import { describe, expect, it } from 'vitest';
import { mergeNote, type NoteMerge } from '../../src/scanJob/book/noteMerge';
import type { NoteProperties } from '../../src/scanJob/noteText';
import { noteFrontmatter, tidyProperties } from '../../src/scanJob/noteText';

interface Case {
  readonly name: string;
  readonly base: NoteProperties;
  readonly ours: NoteProperties;
  readonly theirs: NoteProperties;
  readonly merged: NoteMerge;
}

const NOTHING = { set: {}, remove: [], kept: [] };

const CASES: readonly Case[] = [
  { name: 'a value only the book changed is written', base: { hp: 150 }, ours: { hp: 160 }, theirs: { hp: 150 }, merged: { set: { hp: 160 }, remove: [], kept: [], nextBase: { hp: 160 } } },
  { name: 'a value only the note changed stays the note\'s', base: { hp: 150 }, ours: { hp: 150 }, theirs: { hp: 7 }, merged: { ...NOTHING, nextBase: { hp: 150 } } },
  { name: 'a value both changed alike is agreed', base: { hp: 150 }, ours: { hp: 7 }, theirs: { hp: 7 }, merged: { ...NOTHING, nextBase: { hp: 7 } } },
  { name: 'a value both changed otherwise stays the note\'s and is told', base: { hp: 150 }, ours: { hp: 160 }, theirs: { hp: 7 }, merged: { set: {}, remove: [], kept: ['hp'], nextBase: { hp: 150 } } },
  { name: 'a key the book added is written', base: {}, ours: { ac: 17 }, theirs: {}, merged: { set: { ac: 17 }, remove: [], kept: [], nextBase: { ac: 17 } } },
  { name: 'a key the book took out goes', base: { ac: 17 }, ours: {}, theirs: { ac: 17 }, merged: { set: {}, remove: ['ac'], kept: [], nextBase: {} } },
  { name: 'a key the note added stays and is no base', base: {}, ours: {}, theirs: { lair: 'The flooded vault' }, merged: { ...NOTHING, nextBase: {} } },
  { name: 'a key the note took out stays out', base: { ac: 17 }, ours: { ac: 17 }, theirs: {}, merged: { ...NOTHING, nextBase: { ac: 17 } } },
  { name: 'a key the note took out and the book changed stays out and is told', base: { ac: 17 }, ours: { ac: 18 }, theirs: {}, merged: { set: {}, remove: [], kept: ['ac'], nextBase: { ac: 17 } } },
  { name: 'a key the book took out and the note changed stays the note\'s', base: { ac: 17 }, ours: {}, theirs: { ac: 19 }, merged: { set: {}, remove: [], kept: ['ac'], nextBase: { ac: 17 } } },
  { name: 'records whose keys come in another order are alike', base: { saves: { con: 6, int: 8 } }, ours: { saves: { int: 8, con: 6 } }, theirs: { saves: { con: 6, int: 8 } }, merged: { ...NOTHING, nextBase: { saves: { con: 6, int: 8 } } } },
];

describe('a note the user changed, merged with the book key by key', () => {
  it.each(CASES)('$name', ({ base, ours, theirs, merged }) => {
    expect(mergeNote(base, ours, theirs)).toEqual(merged);
  });

  it('changes nothing when merged again with what the first merge left', () => {
    const base = { hp: 150, ac: 17, cr: '10' };
    const ours = { hp: 160, cr: '11' };
    const theirs = { hp: 150, ac: 17, cr: '12', lair: 'The flooded vault' };
    const first = mergeNote(base, ours, theirs);
    const note = Object.fromEntries(Object.entries({ ...theirs, ...first.set }).filter(([key]) => !first.remove.includes(key)));
    expect(mergeNote(first.nextBase, ours, note)).toEqual({ set: {}, remove: [], kept: ['cr'], nextBase: first.nextBase });
  });
});

describe('a note\'s properties as a save compares them', () => {
  it('leave out the picture, empty values and empty items of lists of words, and keep places of numbers', () => {
    const frontmatter = noteFrontmatter('---\nname: Aboleth\nimage: Art/Aboleth.png\nhp: 150\nac: ""\nstats: [21, null, 15]\ntraits: ["", Amphibious]\n---\nMy own lines.\n');
    expect(frontmatter && tidyProperties(frontmatter)).toEqual({ name: 'Aboleth', hp: 150, stats: [21, null, 15], traits: ['Amphibious'] });
  });

  it('are none where the note has no properties or they cannot be read', () => {
    expect(noteFrontmatter('No properties.')).toBeNull();
    expect(noteFrontmatter('---\nname: [Aboleth\n---\n')).toBeNull();
    expect(noteFrontmatter('---\n---\n')).toEqual({});
  });
});
