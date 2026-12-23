import { describe, expect, it } from 'vitest';
import type { FieldValue } from '../../../../src/app/statblocks/model/templateTypes';
import type { MovePatch } from '../../../../src/app/statblocks/notes/patchTypes';
import { patched, readAsObsidian, set } from './patchTestKit';

/** A character's note is written for months: a change of one thing leaves every other line, comment and quote of a list as it stands. */

const CLEAVE = `  - name: "Cleave"   # from the old campaign
    # house rule: not with a dagger
    desc: >-
      Hits twice,
      once each.
    counter: { max: 2, used: 0, reset: short } # ask me first
`;
const PARRY = `  # borrowed from Mira
  - {name: Parry, desc: 'Not today.'}
`;
const STRIKE = `  - desc: |
      A blow.

      Another.
    name:   Strike
    # that's all of it
`;
const LIGHT = `- text: It glows.
  name: 'Light'
`;
const note = (actions: string, spells: string): string => `---
# Brannoch, level 5
name: Brannoch
actions: # sorted by use
${actions}spells:${spells}
speed: 30
---
Body.
`;
const NOTE = note(CLEAVE + PARRY + STRIKE, `\n${LIGHT}`);

const list = (text: string, key: string): FieldValue[] => readAsObsidian(text)[key] as FieldValue[];
const move = (text: string, from: string, at: number, to: string, after: number | null, more: Partial<MovePatch> = {}): MovePatch => {
  const anchor = after === null ? null : list(text, to)[after]!;
  return { op: 'move', list: from, item: list(text, from)[at]!, at, to, after: anchor, ...(after !== null && { afterAt: after }), ...more };
};

describe('a list written with one thing changed', () => {
  it('writes the one number of a list set whole, whatever stands around it', () => {
    const next = list(NOTE, 'actions').map((item, index) => (index === 0 ? { ...(item as object), counter: { max: 2, used: 1, reset: 'short' } } : item)) as FieldValue;
    expect(patched(NOTE, [set(['actions'], list(NOTE, 'actions'), next)]).text).toBe(NOTE.replace('used: 0', 'used: 1'));
  });

  it('adds and takes away keys and items in place', () => {
    const [cleave, parry, strike] = list(NOTE, 'actions') as Record<string, FieldValue>[];
    const { desc: _desc, ...bare } = cleave!;
    const text = patched(NOTE, [set(['actions'], [cleave!, parry!, strike!], [bare, { ...parry!, page: 7 }, strike!])]).text;
    expect(text).toContain('  - name: "Cleave"   # from the old campaign\n    # house rule: not with a dagger\n    counter: { max: 2, used: 0, reset: short } # ask me first\n');
    expect(text).toContain('page: 7');
    expect(text).toContain(STRIKE);
    expect(patched(NOTE, [set(['actions'], [cleave!, parry!, strike!], [cleave!, strike!])]).text).toContain(CLEAVE);
    expect(patched(NOTE, [set(['actions'], [cleave!, parry!, strike!], [cleave!, parry!, { name: 'New' }, strike!])]).text).toContain(`${PARRY}  - name: New\n${STRIKE}`);
  });
});

describe('an item moved', () => {
  it('goes within its list with its own lines, and back', () => {
    const first = patched(NOTE, [move(NOTE, 'actions', 2, 'actions', null)]).text;
    expect(first).toBe(note(STRIKE + CLEAVE + PARRY, `\n${LIGHT}`));
    expect(patched(first, [move(first, 'actions', 0, 'actions', 2)]).text).toBe(NOTE);
    const last = patched(NOTE, [move(NOTE, 'actions', 1, 'actions', 2)]).text;
    expect(last).toBe(note(CLEAVE + STRIKE + PARRY, `\n${LIGHT}`));
  });

  it('goes to another list at that list\'s column, its keys named as there', () => {
    const { text } = patched(NOTE, [move(NOTE, 'actions', 0, 'spells', 0, { renamed: { desc: 'text' } })]);
    const there = CLEAVE.replaceAll(/^ {2}/gm, '').replace('desc:', 'text:');
    expect(text).toBe(note(PARRY + STRIKE, `\n${LIGHT}${there}`));
  });

  it.each([
    ['a key with nothing under it', '', '\n'],
    ['a key with a comment', ' # none yet', ' # none yet\n'],
    ['an empty list', ' [] # none yet', ' # none yet\n'],
  ])('goes to %s', (_what, held, left) => {
    const text = note(CLEAVE + STRIKE, held);
    expect(patched(text, [move(text, 'actions', 1, 'spells', null)]).text).toBe(note(CLEAVE, `${left}${STRIKE.slice(0, -1)}`));
  });

  it('goes to a list the note has not, and leaves its own list empty where it was the last', () => {
    const text = note(STRIKE, '');
    const moved = patched(text, [move(text, 'actions', 0, 'traits', null)]).text;
    expect(moved).toBe(`---\n# Brannoch, level 5\nname: Brannoch\nactions: [] # sorted by use\nspells:\nspeed: 30\ntraits:\n${STRIKE}---\nBody.\n`);
  });

  it('is written from its values where a list stands on one line', () => {
    const text = note(CLEAVE, ' [{name: Light}]');
    const moved = patched(text, [move(text, 'actions', 0, 'spells', 0)]).text;
    expect(list(moved, 'actions')).toEqual([]);
    expect(list(moved, 'spells')).toEqual([{ name: 'Light' }, list(text, 'actions')[0]]);
  });

  it('keeps both of two equal ones, whichever goes and wherever it goes', () => {
    const twins = note('  - name: Strike # mine\n  - name: Strike # hers\n', '\n  - name: Strike # its\n');
    const moved = patched(twins, [move(twins, 'actions', 1, 'spells', null)]).text;
    expect(moved).toBe(note('  - name: Strike # mine\n', '\n  - name: Strike # hers\n  - name: Strike # its\n'));
    expect(patched(twins, [move(twins, 'actions', 0, 'spells', 0)]).text).toBe(note('  - name: Strike # hers\n', '\n  - name: Strike # its\n  - name: Strike # mine\n'));
  });

  it('is refused whole where it, or the one before it, is another by now', () => {
    const patch = move(NOTE, 'actions', 0, 'spells', 0);
    for (const changed of [NOTE.replace('once each', 'thrice'), NOTE.replace(CLEAVE, ''), NOTE.replace('It glows.', 'It glows brightly.')]) {
      expect(patched(changed, [patch])).toMatchObject({ text: changed, applied: [], conflicts: [patch] });
    }
  });

  it('is refused where the other list already has one of its names', () => {
    const text = note("  - {name: A, desc: x, text: y}\n", '');
    expect(patched(text, [move(text, 'actions', 0, 'spells', null, { renamed: { desc: 'text' } })]).applied).toEqual([]);
  });

  it('keeps the line breaks of a note from Windows', () => {
    const text = NOTE.replaceAll('\n', '\r\n');
    expect(patched(text, [move(text, 'actions', 2, 'actions', null)]).text).toBe(note(STRIKE + CLEAVE + PARRY, `\n${LIGHT}`).replaceAll('\n', '\r\n'));
  });
});
