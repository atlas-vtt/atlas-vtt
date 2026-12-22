import { describe, expect, it } from 'vitest';
import { vaultNoteLinks } from '../../src/app/plugin/vaultNoteLinks';
import { playerText, withoutPluginBlocks } from '../../src/app/plugin/linkedNoteText';
import { FakeNotes } from './online/gm/fakeNotes.ts';

const FIREBALL = [
  '---', 'gm-notes: only the GM', '---', 'A bright streak. %%The cult %% knows it.', '%%', '# Hidden plan', 'The baron dies.', '%%', '',
  '# Higher levels', 'More dice. See [[NPCs/Baron Orlok|the baron]] and [[Burning]].', '<!-- fix this -->', '```statblock', 'hp: 99', 'secret: weak to cold', '```', '# Lore', 'Old.',
].join('\n');

const vault = (): FakeNotes => new FakeNotes({
  'Characters/Ana.md': '---\nstatblock: true\n---\n# Backstory\nBorn at sea.\n# For the GM\nShe is the heir.',
  'Spells/Fireball.md': FIREBALL,
  'Rules/Burning.md': 'Takes fire damage. Back to [[Fireball]].',
  'Quests/Old Mill.md': '---\natlas-type: quest\nstatus: open\n---\nThe miller did it.',
  'Maps/Cave.atlasmap': '{}',
});

describe('where a link leads', () => {
  const gate = vaultNoteLinks(vault().app);

  it('finds a note by its name, by its path and by a heading it has', () => {
    expect(gate.placeOf('Fireball', '')).toEqual({ path: 'Spells/Fireball.md', heading: null });
    expect(gate.placeOf('Spells/Fireball', 'Characters/Ana.md')).toEqual({ path: 'Spells/Fireball.md', heading: null });
    expect(gate.placeOf('Fireball#Higher levels', '')).toEqual({ path: 'Spells/Fireball.md', heading: 'Higher levels' });
    expect(gate.placeOf('#Backstory', 'Characters/Ana.md')).toEqual({ path: 'Characters/Ana.md', heading: 'Backstory' });
  });

  it.each([
    ['a note that is not there', 'Icestorm', ''],
    ['a heading the note lacks', 'Fireball#Damage', ''],
    ['a block of a note', 'Fireball#^abc', ''],
    ['a quest, which players get where the GM shows it', 'Old Mill', ''],
    ['a scene', 'Maps/Cave.atlasmap', ''],
    ['the whole of the character\'s own note', 'Ana', 'Characters/Ana.md'],
    ['a heading of no note', '#Backstory', ''],
  ])('leads nowhere for %s', (_, target, source) => {
    expect(gate.placeOf(target, source)).toBeNull();
  });
});

describe('what a player reads of a linked note', () => {
  const read = async (heading: string | null): Promise<{ title: string; body: string; links: [string, unknown][] }> => {
    const reading = await vaultNoteLinks(vault().app).read({ path: 'Spells/Fireball.md', heading }, undefined);
    if (reading === null) throw new Error('not read');
    return { title: reading.note.title, body: reading.note.body, links: [...reading.links] };
  };

  it('leaves out the properties, the comments and the statblock, and names no file of the vault', async () => {
    const { title, body } = await read(null);
    expect(title).toBe('Fireball');
    expect(body).toContain('A bright streak.');
    for (const secret of ['only the GM', 'cult', 'baron dies', 'fix this', 'weak to cold', 'hp: 99', 'NPCs', 'Orlok', 'Rules']) expect(body).not.toContain(secret);
  });

  it('keeps the words of a link that leads nowhere, and marks one that opens further', async () => {
    const { body, links } = await read('Higher levels');
    expect(body).toBe('More dice. See the baron and [[#1|Burning]].');
    expect(links).toEqual([['#1', { path: 'Rules/Burning.md', heading: null }]]);
  });

  it('reads no part of a comment that opens before the heading and closes after it', async () => {
    const notes = new FakeNotes({ 'A.md': '# One\n%% secret\n# Two\nstill secret %%\nshown\n' });
    const reading = await vaultNoteLinks(notes.app).read({ path: 'A.md', heading: 'Two' }, undefined);
    expect(reading?.note.body).toBe('shown');
  });

  it('is gone with the note, and once the note became a quest', async () => {
    const notes = vault();
    const gate = vaultNoteLinks(notes.app);
    notes.put('Rules/Burning.md', '---\natlas-type: quest\n---\nNow a secret quest.');
    expect(await gate.read({ path: 'Rules/Burning.md', heading: null }, undefined)).toBeNull();
    notes.remove('Rules/Burning.md');
    expect(await gate.read({ path: 'Rules/Burning.md', heading: null }, undefined)).toBeNull();
  });
});

describe('a text rewritten for a player', () => {
  const place = { path: 'X.md', heading: null };
  const openX = (target: string): typeof place | null => (target === 'X' || target === 'dir/X' ? place : null);

  it('marks links of both kinds and embedded notes, one mark a note, and leaves out an embed it may not show', () => {
    const { text, links } = playerText('[[X]] [[dir/X|x]] [ex](dir/X.md) ![[X]] ![[Secret plans]] [web](https://a.b/c)', openX);
    expect(text).toBe('[[#1|X]] [[#1|x]] [[#1|ex]] ![[#1]]  [web](https://a.b/c)');
    expect([...links.keys()]).toEqual(['#1']);
  });

  it('gives images names that say nothing of the vault', () => {
    const { text, images } = playerText('![[gm/traitor.png|300]] ![a|40](gm/traitor.png)', () => null);
    expect(text).not.toContain('traitor');
    expect(text).toContain('![[image-1|300]]');
    expect([...images.values()]).toEqual(['gm/traitor.png', 'gm/traitor.png']);
  });

  it('shows a note and its heading by name for a link without words of its own, and leaves code as it is', () => {
    expect(playerText('[[secret/dir/Y#Rage]] and `[[Z]]`', () => null).text).toBe('Y > Rage and `[[Z]]`');
  });

  it('drops blocks a plugin reads to their end, one never closed too, and keeps plain code', () => {
    expect(withoutPluginBlocks('a\n````statblock\nx\n```\ny\n````\nb\n```\ncode\n```\nc\n~~~dataview\nz')).toBe('a\nb\n```\ncode\n```\nc');
  });
});
