// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';
import { NOTE_YAML_LIMITS } from '../../../../src/app/services/noteYaml';
import { applyWrites } from '../../../../src/app/statblocks/notes/applyWrites';
import { smallestChange } from '../../../../src/app/statblocks/notes/editorWrite';
import { applyFrontmatterPatches } from '../../../../src/app/statblocks/notes/frontmatterPatch';
import { frontmatterProblem } from '../../../../src/app/statblocks/notes/frontmatterProblem';
import type { NotePatch } from '../../../../src/app/statblocks/notes/patchTypes';
import { frontmatterOfText } from '../../../../src/app/statblocks/notes/statblockSource';
import { WriteQueue } from '../../../../src/app/statblocks/notes/writeQueue';

describe('frontmatterProblem', () => {
  it('finds nothing wrong with a sound note, or one without properties', () => {
    expect(frontmatterProblem('---\nhp: 3\n---\nBody')).toBeNull();
    expect(frontmatterProblem('Just prose.')).toBeNull();
    expect(frontmatterProblem('---\n---\n')).toBeNull();
  });

  it('names the note line of a YAML error', () => {
    expect(frontmatterProblem('---\nname: Warden\nhp: [14\n---\n')).toEqual({ line: 3, message: 'The note\'s properties have a YAML error on line 3.' });
    expect(frontmatterProblem('---\nname: Warden\nname: Other\n---\n')?.message).toMatch(/YAML error/);
  });

  it('refuses properties not written one key per line, and a closing line Obsidian reads two ways', () => {
    expect(frontmatterProblem('---\n{hp: 3}\n---\n')?.message).toBe('The note\'s properties are not written as one key per line.');
    expect(frontmatterProblem('---\nhp: 3\n--- \nBody')).toMatchObject({ line: 3 });
  });

  it('refuses properties beyond what Atlas reads as YAML, and the patcher leaves such a note alone', () => {
    const long = `---\nhp: 3\ndesc: ${'a'.repeat(NOTE_YAML_LIMITS.characters)}\n---\nBody`;
    const aliases = Array.from({ length: NOTE_YAML_LIMITS.aliases + 1 }, (_, index) => `b${index}: *a`).join('\n');
    const repeating = `---\nhp: 3\na: &a [x, x, x]\n${aliases}\n---\nBody`;
    for (const text of [long, repeating]) {
      expect(frontmatterProblem(text)).toEqual({
        line: 2,
        message: 'The note\'s properties are too long, or repeat too much through YAML aliases, for Atlas to read.',
      });
      const result = applyFrontmatterPatches(text, [{ op: 'set', path: ['hp'], base: 3, next: 4 }]);
      expect(result.text).toBe(text);
      expect(result.applied).toEqual([]);
    }
  });
});

describe('a long character sheet', () => {
  /** About 500 characters each, as a spell with its text takes. */
  const spell = (name: string): { name: string; range: string; desc: string } => ({ name, range: '60 ft', desc: 'A bright streak flashes to a point you choose. '.repeat(10).trim() });
  const sheet = (spells: number): string => `---\n${stringify({ statblock: true, name: 'Druid', spells: Array.from({ length: spells }, (_, at) => spell(`Spell ${at}`)) }, { lineWidth: 0 })}---\nBody\n`;

  it('takes another spell where a spellcaster has the full text of a hundred', () => {
    const text = sheet(100);
    const { text: after, results } = applyWrites(text, [{ patches: [{ op: 'insert', list: 'spells', after: spell('Spell 99'), item: spell('Wish') }] }]);
    expect(results[0]).toMatchObject({ conflicts: [], problem: null });
    expect(frontmatterOfText(after)?.spells).toHaveLength(101);
  });

  it('says the properties are too long, not that the note changed, where a write would pass the limit', () => {
    const fits = sheet(Math.floor(NOTE_YAML_LIMITS.characters / (sheet(2).length - sheet(1).length)) - 1);
    const long: NotePatch = { op: 'insert', list: 'spells', after: null, item: { name: 'Wish', desc: 'x'.repeat(2000) } };
    const short: NotePatch = { op: 'set', path: ['name'], base: 'Druid', next: 'Bard' };
    const { text, results } = applyWrites(fits, [{ patches: [long, short] }]);
    expect(results[0]).toEqual({
      applied: [short], conflicts: [long],
      problem: 'The note\'s properties are too long, or repeat too much through YAML aliases, for Atlas to read.',
    });
    expect(frontmatterOfText(text)?.name).toBe('Bard');
    const changed = applyWrites(fits, [{ patches: [{ op: 'set', path: ['name'], base: 'Wizard', next: 'Bard' }] }]);
    expect(changed.results[0]).toMatchObject({ problem: null, conflicts: [{ op: 'set' }] });
  });
});

describe('a note with as many keys as Atlas reads', () => {
  it('says the properties would be too long for one key more', () => {
    const keys = Array.from({ length: NOTE_YAML_LIMITS.keys }, (_, index) => `key${index}: value\n`).join('');
    const patch: NotePatch = { op: 'set', path: ['extra'], base: undefined, next: 1 };
    expect(applyWrites(`---\n${keys}---\n`, [{ patches: [patch] }]).results[0]).toMatchObject({ applied: [], problem: expect.stringMatching(/too long/) });
  });
});

describe('a move in a note near the limit', () => {
  const TOO_LONG = 'The note\'s properties are too long, or repeat too much through YAML aliases, for Atlas to read.';
  /** A note whose properties take `characters`, its two lists written in flow style, so a move writes them again. */
  const note = (characters: number, entry: string): string => {
    const lists = `a: [{n: ${entry}}]\nb: [{n: z}]\n`;
    return `---\n${lists}lore: ${'x'.repeat(characters - lists.length - 'lore: \n'.length)}\n---\nBody\n`;
  };
  const move = (entry: string, renamed: Record<string, string> = {}): NotePatch => ({ op: 'move', list: 'a', item: { n: entry }, after: { n: 'z' }, to: 'b', renamed });

  it('goes in where the note fits afterwards, though the entry would not fit twice', () => {
    const entry = 'y'.repeat(500);
    const { text, results } = applyWrites(note(NOTE_YAML_LIMITS.characters - 100, entry), [{ patches: [move(entry)] }]);
    expect(results[0]).toMatchObject({ conflicts: [], problem: null });
    expect(frontmatterOfText(text)).toMatchObject({ a: [], b: [{ n: 'z' }, { n: entry }] });
  });

  it('says the properties would be too long where a longer key name passes the limit', () => {
    const patch = move('y', { n: 'name'.repeat(50) });
    const before = note(NOTE_YAML_LIMITS.characters - 20, 'y');
    expect(applyWrites(before, [{ patches: [patch] }])).toEqual({ text: before, results: [{ applied: [], conflicts: [patch], problem: TOO_LONG }] });
  });
});

describe('properties nested thousands deep', () => {
  it('are refused as too long rather than thrown on', () => {
    for (const indicator of ['- ', '? ']) {
      // The line after them is what the parser throws on.
      const deep = `---\n${indicator.repeat(NOTE_YAML_LIMITS.characters / 2 - 10)}\na: 1\n---\n`;
      expect(frontmatterProblem(deep)?.message).toMatch(/too long/);
    }
  });
});

describe('smallestChange', () => {
  it('replaces only what differs, so a caret elsewhere stays', () => {
    expect(smallestChange('hp: 14\nac: 12', 'hp: 15\nac: 12')).toEqual({ from: 5, to: 6, insert: '5' });
    expect(smallestChange('same', 'same')).toBeNull();
    expect(smallestChange('ab', 'aXb')).toEqual({ from: 1, to: 1, insert: 'X' });
  });

  it('never splits a surrogate pair', () => {
    const change = smallestChange('a😀b', 'a😁b')!;
    expect(change).toEqual({ from: 1, to: 3, insert: '😁' });
  });
});

describe('applyWrites', () => {
  it('applies requests in order and builds patches from the text each one lands in', () => {
    const { text, results } = applyWrites('---\nhp: 3\n---\n', [
      { patches: [{ op: 'set', path: ['hp'], base: 3, next: 4 }] },
      { build: (frontmatter) => [{ op: 'set', path: ['hp'], base: frontmatter?.hp, next: 5 }] },
    ]);
    expect(text).toBe('---\nhp: 5\n---\n');
    expect(results.map((result) => result.applied.length)).toEqual([1, 1]);
  });

  it('writes nothing into broken YAML and reports it', () => {
    const patches = [{ op: 'set' as const, path: ['hp'], base: 3, next: 4 }];
    const { text, results } = applyWrites('---\nhp: [3\n---\n', [{ patches }]);
    expect(text).toBe('---\nhp: [3\n---\n');
    expect(results[0]).toMatchObject({ applied: [], conflicts: patches, problem: expect.stringMatching(/YAML error/) as string });
  });
});

describe('WriteQueue', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('runs a path\'s items together once its window ends, and the window does not move', async () => {
    vi.useFakeTimers();
    const runs: string[][] = [];
    const queue = new WriteQueue<string>((_path, items) => { runs.push(items); });
    queue.add('a.md', 'one');
    queue.schedule('a.md', 300);
    await vi.advanceTimersByTimeAsync(200);
    queue.add('a.md', 'two');
    queue.schedule('a.md', 300);
    await vi.advanceTimersByTimeAsync(100);
    expect(runs).toEqual([['one', 'two']]);
  });

  it('starts a run only after the run in flight for the same path', async () => {
    const order: string[] = [];
    let finish: () => void = () => undefined;
    const queue = new WriteQueue<string>((_path, items) => {
      order.push(`start ${items.join()}`);
      if (items[0] === 'slow') return new Promise<void>((resolve) => { finish = () => { order.push('end slow'); resolve(); }; });
      return undefined;
    });
    queue.add('a.md', 'slow');
    const slow = queue.flush('a.md');
    queue.add('a.md', 'next');
    const next = queue.flush('a.md');
    expect(order).toEqual(['start slow']);
    finish();
    await Promise.all([slow, next]);
    expect(order).toEqual(['start slow', 'end slow', 'start next']);
  });

  it('moves waiting items with a renamed note', async () => {
    const runs: Array<[string, string[]]> = [];
    const queue = new WriteQueue<string>((path, items) => { runs.push([path, items]); });
    queue.add('a.md', 'one');
    queue.move('a.md', 'b.md');
    await queue.flushAll();
    expect(runs).toEqual([['b.md', ['one']]]);
  });
});
