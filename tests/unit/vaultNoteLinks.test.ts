import { describe, expect, it, vi } from 'vitest';
import { questBody } from '../../src/app/campaigns/quests/questText';
import { vaultNoteLinks } from '../../src/app/plugin/vaultNoteLinks';
import { MAX_QUEST_IMAGES, parseNoteLinkMessage } from '../../src/app/online/protocol/index.ts';
import { readPinNote } from '../../src/app/online/gm/pins/foundNotes';
import type { NoteLinkGate } from '../../src/app/online/gm/book/noteLinkGate.ts';
import { png } from './online/gm/fakeTable.ts';
import { fakeStoring } from './online/gm/fakeStoring';
import { FakeNotes } from './online/gm/fakeNotes.ts';

const NOTES = {
  'Party/Ana.md': '---\nstatblock: true\n---\nWhat only the GM reads.\n# Backstory\nBorn at sea.\n# For the GM\nShe is the heir.',
  'Party/Spells/Fireball.md': '---\ngm-notes: x\n---\nA bright streak.\n# Higher levels\nMore dice. See [[GM/Baron Orlok|the baron]] and [[Burning]].\n%%\n# Hidden plan\nThe baron dies.\n%%\n# Lore\nOld.',
  'Party/Burning.md': 'Takes fire damage. Back to [[Fireball]].',
  'Party/Old Mill.md': '---\natlas-type: quest\nstatus: open\n---\nThe miller did it.',
  'Party/Familiar.md': '---\nstatblock: inline\n---\nAn owl.',
  'Party/Cave.atlasmap': '{}',
  'GM/Baron Orlok.md': 'A vampire.',
  'GM/Boss.md': 'Strahd.',
  'Loose.md': 'At the root.',
};

const setUp = (open: readonly string[] = ['Party']): { vault: FakeNotes; gate: NoteLinkGate; folders: { open: readonly string[] } } => {
  const vault = new FakeNotes(NOTES);
  const folders = { open };
  return { vault, folders, gate: vaultNoteLinks(vault.app, { now: () => folders.open, onChange: () => () => undefined }) };
};
const body = async (gate: NoteLinkGate, path: string, heading: string | null = null): Promise<string | undefined> => (await gate.read({ path, heading }, undefined))?.note.body;

describe('where a link leads', () => {
  const { gate } = setUp();

  it('finds a note in an open folder by its name, by its path and by a heading it has', () => {
    expect(gate.placeOf('Fireball', '')).toEqual({ path: 'Party/Spells/Fireball.md', heading: null });
    expect(gate.placeOf('Party/Spells/Fireball', 'GM/Boss.md')).toEqual({ path: 'Party/Spells/Fireball.md', heading: null });
    expect(gate.placeOf('Fireball#Higher levels', '')).toEqual({ path: 'Party/Spells/Fireball.md', heading: 'Higher levels' });
    expect(gate.placeOf('#Backstory', 'Party/Ana.md')).toEqual({ path: 'Party/Ana.md', heading: 'Backstory' });
  });

  it.each([
    ['a note that is not there', 'Icestorm', ''],
    ['a note outside the open folders', 'Baron Orlok', ''],
    ['its path', 'GM/Baron Orlok.md', ''],
    ['its heading', 'Loose#Any', ''],
    ['a way out of an open folder', 'Party/../GM/Boss', ''],
    ['a heading the note lacks', 'Fireball#Damage', ''],
    ['a block of a note', 'Fireball#^abc', ''],
    ['a quest, which players get where the GM shows it', 'Old Mill', ''],
    ['a scene', 'Party/Cave.atlasmap', ''],
    ['the whole of a statblock\'s note', 'Ana', 'Party/Burning.md'],
    ['the whole of one, from itself', 'Ana', 'Party/Ana.md'],
    ['the whole of a note with a statblock inline', 'Familiar', ''],
    ['a heading of no note', '#Backstory', ''],
  ])('leads nowhere for %s', (_, target, source) => {
    expect(gate.placeOf(target, source)).toBeNull();
  });

  it('leads nowhere while no folder is open', () => {
    expect(setUp([]).gate.placeOf('Fireball', '')).toBeNull();
  });
});

describe('a linked note as it is read', () => {
  it('is its section with the links that open further from there, and names no other note', async () => {
    const reading = await setUp().gate.read({ path: 'Party/Spells/Fireball.md', heading: 'Higher levels' }, undefined);
    expect(reading?.text).toBe('More dice. See the baron and [[#1|Burning]].');
    expect([...reading?.links ?? []]).toEqual([['#1', { path: 'Party/Burning.md', heading: null }]]);
    expect(JSON.stringify(reading?.note)).not.toContain('Orlok');
  });

  it('shows as many images as a page reads, each size of one once, and stays a note the page can read', async () => {
    const { vault, gate } = setUp();
    const names = Array.from({ length: MAX_QUEST_IMAGES + 6 }, (_, index) => `GM/art ${index}.png`);
    for (const name of names) vault.put(name, '');
    const bytes = new Uint8Array(png(4, 4));
    vault.app.vault.readBinary = () => Promise.resolve(bytes.slice().buffer);
    vault.put('Party/Gallery.md', ['![[GM/art 0.png]]', ...names.map((name) => `![[${name}]]`), '![[GM/art 0.png|80]]', 'End.'].join('\n'));
    const reading = await gate.read({ path: 'Party/Gallery.md', heading: null }, fakeStoring(undefined, () => bytes));
    expect(reading?.note.images).toHaveLength(MAX_QUEST_IMAGES);
    const read = parseNoteLinkMessage({ t: 'linked-note', id: 'a'.repeat(24), note: JSON.parse(JSON.stringify(reading?.note)) as unknown });
    expect(read).toMatchObject({ note: { title: 'Gallery' } });
    expect(reading?.text).toMatch(/!\[\[image-64\]\]\s+End\.$/);
    expect(JSON.stringify(reading?.note)).not.toContain('art');
  });

  it('opens no section whose heading the GM\'s comments hold', async () => {
    expect(await body(setUp().gate, 'Party/Spells/Fireball.md', 'Hidden plan')).toBeUndefined();
  });

  it.each<[string, (set: ReturnType<typeof setUp>) => void]>([
    ['it was moved out of the open folders', ({ vault }) => vault.rename('Party/Burning.md', 'GM/Burning.md')],
    ['it was renamed: the id was for that place', ({ vault }) => vault.rename('Party/Burning.md', 'Party/Fire.md')],
    ['its folder was closed', ({ folders }) => { folders.open = ['Party/Spells']; }],
    ['it became a quest', ({ vault }) => vault.put('Party/Burning.md', '---\natlas-type: quest\n---\nNow secret.')],
    ['it became a statblock', ({ vault }) => vault.put('Party/Burning.md', '---\nstatblock: true\n---\nNow secret.')],
    ['it is gone', ({ vault }) => vault.remove('Party/Burning.md')],
  ])('is not read once %s', async (_, change) => {
    const set = setUp();
    expect(await body(set.gate, 'Party/Burning.md')).toContain('Takes fire damage');
    change(set);
    expect(await body(set.gate, 'Party/Burning.md')).toBeUndefined();
  });

  it('is not read, and nothing of it is stored, where its folder is closed while it is being read', async () => {
    const { vault, gate, folders } = setUp();
    vault.put('Party/Burning.md', 'It burns. '.repeat(500));
    const stored = vi.fn(() => false);
    const reading = gate.read({ path: 'Party/Burning.md', heading: null }, fakeStoring(stored));
    folders.open = [];
    expect(await reading).toBeNull();
    expect(stored).not.toHaveBeenCalled();
  });

  it('is the same section where the vault keeps Windows\' line breaks, without the blocks plugins read', async () => {
    const { vault, gate } = setUp();
    vault.put('Party/Burning.md', '---\r\na: b\r\n---\r\nFirst.\r\n# Lore\r\nIt burns.\r\n```statblock\r\nhp: 9\r\n```\r\nOn.\r\n# Last\r\nend');
    expect(await body(gate, 'Party/Burning.md', 'Lore')).toBe('It burns.\n\nOn.');
    expect((await readPinNote(vault.app, 'Party/Burning.md#Lore', 'x.atlasmap'))?.body).toBe('It burns.\n\nOn.');
    expect(questBody('---\r\na: b\r\n---\r\nFirst.\r\n```dataview\r\nLIST\r\n```\r\nOn.', 'Q.md')).toBe('First.\n\nOn.');
  });

  it('is without what HTML hides and the addresses set apart in it, at a pin as by a link', async () => {
    const { vault, gate } = setUp();
    vault.put('Party/Burning.md', 'Go <span hidden>SECRET</span><style>SECRET</style>north to [the inn][1].\n\n[1]: GM/SECRET/Inn.md "SECRET"');
    expect(await body(gate, 'Party/Burning.md')).toBe('Go north to the inn.');
    expect((await readPinNote(vault.app, 'Party/Burning.md', 'x.atlasmap'))?.body).toBe('Go north to [the inn][1].');
  });
});
