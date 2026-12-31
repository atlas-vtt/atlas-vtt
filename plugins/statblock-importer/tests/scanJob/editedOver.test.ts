import { describe, expect, it } from 'vitest';
import type { FieldValue } from '../../src/atlasModel/statblocks/model/templateTypes';
import { editedOver } from '../../src/scanJob/book/editedOver';
import { seeded } from '../teach/rule/seeded';

/** A list as the user edited it, laid over the list as it is read now. */
const over = (read: FieldValue, edited: FieldValue, now: FieldValue): FieldValue | undefined => editedOver({ read: { list: read }, fields: { list: edited } }, { list: now }).list;
const entry = (name: string, desc = `${name} hits.`): { name: string; desc: string } => ({ name, desc });

describe('an edit in a list', () => {
  it('stays in its slot among scores that say the same, or that nothing was read for', () => {
    const scores = [10, 10, 12, 10, null, null];
    expect(over(scores, [10, 16, 12, 10, null, 9], scores)).toEqual([10, 16, 12, 10, null, 9]);
    expect(over(scores, [10, 16, 12, 10, null, null], [10, 11, 12, 10, 8, null])).toEqual([10, 16, 12, 10, 8, null]);
  });

  it('stays on its entry of two that say the same, wherever others come or go', () => {
    const [bite, claw, tail] = [entry('Bite'), entry('Claw'), entry('Tail')];
    const mine = entry('Bite', 'Mine.');
    expect(over([bite, claw, bite], [bite, claw, mine], [bite, claw, bite])).toEqual([bite, claw, mine]);
    expect(over([bite, claw, bite], [bite, claw, mine], [tail, bite, claw, bite])).toEqual([tail, bite, claw, mine]);
    expect(over([bite, claw, tail], [mine, claw, tail], [claw, bite, claw, tail])).toEqual([claw, mine, claw, tail]);
    expect(over([bite, claw, tail], [bite, entry('Claw', 'Mine.'), tail], [claw, tail, bite])).toEqual([entry('Claw', 'Mine.'), tail, bite]);
  });

  it('stands in place of the one entry read there now, and as the user has the whole list where that is not one entry', () => {
    const [bite, claw, tail] = [entry('Bite'), entry('Claw'), entry('Tail')];
    const edited = [bite, entry('Claw', 'Mine.'), tail];
    expect(over([bite, claw, tail], edited, [bite, entry('Claw', 'Read anew.'), tail])).toEqual(edited);
    expect(over([bite, claw, tail], edited, [bite, entry('Claw', 'Read'), entry('anew', ''), tail])).toEqual(edited);
  });

  it('is there after any reading that keeps its entry, and every other entry is as read now', () => {
    const random = seeded(7);
    const some = (): string => 'ABC'[Math.floor(random() * 3)] ?? 'A';
    for (let round = 0; round < 500; round++) {
      const was = Array.from({ length: 2 + Math.floor(random() * 5) }, () => entry(some()));
      const at = Math.floor(random() * was.length);
      const added = Math.floor(random() * (was.length + 1));
      const now = random() < 0.5 ? was : [...was.slice(0, added), entry('new'), ...was.slice(added)];
      const edited = was.map((each, index) => (index === at ? entry(each.name, 'Mine.') : each));
      const merged = over(was, edited, now) as FieldValue[];
      expect(merged.filter((_, index) => index !== merged.indexOf(edited[at] ?? null))).toHaveLength(now.length - 1);
      expect(merged[now === was || added > at ? at : at + 1]).toEqual(edited[at]);
    }
  });
});

it('changes one number under a name, and the others are as read now', () => {
  expect(over({ str: 1, dex: 2 }, { str: 1, dex: 5 }, { str: 3, dex: 2 })).toEqual({ str: 3, dex: 5 });
});
