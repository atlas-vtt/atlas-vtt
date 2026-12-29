import { parseYaml } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { folderPath, freeName, safeNoteName, withoutExtension } from '../../src/scanJob/noteNames';
import { bytesFingerprint, textFingerprint } from '../../src/scanJob/fingerprint';
import { noteProperties, noteText } from '../../src/scanJob/noteText';
import { ensureFolder } from '../../src/scanJob/noteWriter';
import { fiveE, memoryVault } from './scanFixtures';

const FIVE_E = 'builtin:5e-2024-monster';
const never = { pause: (): Promise<void> => Promise.resolve() };

/** The note's frontmatter, parsed as Obsidian parses it. */
function frontmatterOf(text: string): unknown {
  const match = /^---\n([\s\S]*?)\n---\n$/.exec(text);
  if (!match) throw new Error('The note has no frontmatter, or has a body.');
  return parseYaml(match[1] ?? '');
}

describe('a statblock note', () => {
  it('round-trips through YAML with numbers as numbers and lists as written', () => {
    const { fields } = fiveE(0, 'Aboleth: "Deep One"', { cr: '1/4', gear: '', bonus_actions: [], damage_immunities: 'Poison; Charmed, Frightened' });
    const text = noteText(fields, 'Aboleth: "Deep One"', FIVE_E);
    const read = frontmatterOf(text);
    expect(read).toEqual({
      statblock: true,
      'atlas-template': FIVE_E,
      name: 'Aboleth: "Deep One"',
      size: 'Large',
      type: 'Aberration',
      alignment: 'Lawful Evil',
      ac: 17,
      initiative: 7,
      hp: 150,
      hit_dice: '20d10 + 40',
      speed: '10 ft., Swim 40 ft.',
      stats: [21, 9, 15, 18, 15, 18],
      saves: [{ constitution: 6 }, { intelligence: 8 }],
      skillsaves: [{ history: 12 }],
      senses: 'Darkvision 120 ft.; Passive Perception 20',
      languages: 'Deep Speech; telepathy 120 ft.',
      cr: '1/4',
      traits: [{ name: 'Amphibious', desc: 'It can breathe air and water.' }],
      actions: [{ name: 'Multiattack', desc: 'It makes two attacks.' }],
      damage_immunities: 'Poison; Charmed, Frightened',
    });
    expect(Object.keys(read as object).slice(0, 3)).toEqual(['statblock', 'atlas-template', 'name']);
  });

  it('leaves out empty values and marker keys, keeps a score\'s place, and drops empty entries', () => {
    const properties = noteProperties({
      name: 'ignored', ac: 0, hp: null, speed: '  ', stats: [10, null, 12, null, null, 8], traits: [{ name: '', desc: '' }, { name: 'Keen', desc: 'It sees.' }],
      layout: 'Basic 5e Layout', statblock: false, tags: ['x'],
    }, 'Ghost', 'ships-k7m2qa');
    expect(properties).toEqual({ statblock: true, 'atlas-template': 'ships-k7m2qa', name: 'Ghost', ac: 0, stats: [10, null, 12, null, null, 8], traits: [{ name: 'Keen', desc: 'It sees.' }] });
  });

  it('writes the name as the sheet draws it, the user\u2019s own Markdown too', () => {
    expect(noteProperties({ name: '*Old* \\[one\\]' }, '*Old* [one]', FIVE_E).name).toBe('*Old* \\[one\\]');
    expect(noteProperties({}, 'Rat [young]', FIVE_E).name).toBe('Rat \\[young\\]');
  });

  it('names its picture by its vault path right after the name, over any picture among the values', () => {
    const properties = noteProperties({ ac: 12, image: 'elsewhere.png' }, 'Rat', FIVE_E, 'Bestiary/art/Rat.png');
    expect(Object.entries(properties).slice(2)).toEqual([['name', 'Rat'], ['image', 'Bestiary/art/Rat.png'], ['ac', 12]]);
    expect(noteProperties({ ac: 12 }, 'Rat', FIVE_E)).not.toHaveProperty('image');
  });

  it('has a fingerprint that follows its text', () => {
    const text = noteText({ ac: 12 }, 'Rat', FIVE_E);
    expect(textFingerprint(text)).toBe(textFingerprint(`${text}`));
    expect(textFingerprint(text)).not.toBe(textFingerprint(text.replace('12', '13')));
  });
});

describe('note names', () => {
  it('are safe on every file system and in links', () => {
    expect(safeNoteName('Fire/Ice: "Twin" <Drake>?', 'x')).toBe('Fire Ice Twin Drake');
    expect(safeNoteName('  ..Will-o\'-Wisp [young] #2^  ', 'x')).toBe('Will-o\'-Wisp young 2');
    expect(safeNoteName('Tab\there\u0007.', 'x')).toBe('Tab here');
    expect(safeNoteName('///', 'Unnamed statblock')).toBe('Unnamed statblock');
    expect(safeNoteName('a'.repeat(300), 'x')).toHaveLength(120);
    expect(withoutExtension('Monster Book.v2.pdf')).toBe('Monster Book.v2');
  });

  it('number a name that is taken, whatever its case', () => {
    const taken = new Set(['goblin', 'goblin 2']);
    expect(freeName('Goblin', taken)).toBe('Goblin 3');
    expect(freeName('Goblin', taken)).toBe('Goblin 4');
    expect(freeName('Orc', taken)).toBe('Orc');
    expect(folderPath(' \\Books\\Beasts ')).toBe('Books/Beasts');
  });
});

describe('writing and undoing', () => {
  it('creates the folder with those above it', async () => {
    const vault = memoryVault();
    await ensureFolder(vault, 'Books/Deep Dwellers');
    expect([...vault.folders]).toEqual(['Books', 'Books/Deep Dwellers']);
  });
});
