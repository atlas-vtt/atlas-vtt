import { describe, expect, it } from 'vitest';
import type { FieldValue, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { counterRowsOf, entryCounter, withCounterRowsUsed, withEntryCounter, withEntryPressed } from '../../../../src/app/statblocks/values/entryCounters';
import { entryItemKeys, keyedEntryItems } from '../../../../src/app/statblocks/values/entryKeys';

const field: TemplateField = { key: 'actions', label: 'Actions', type: 'entries', entry: { counters: true } };
const surge = { name: 'Action Surge', desc: 'One more action.', counter: { max: 2, used: 1, reset: 'short', source: 'PHB' } };
const list: FieldValue = [{ name: 'Cleave' }, surge, 'Only words', { name: 'Rage', counter: { max: 3 } }];
const keyOf = (name: string): string => keyedEntryItems(list).find(({ item }) => (item as { name?: string }).name === name)!.key;

describe('the uses an ability carries itself', () => {
  it('are read where the list lets them, and never made up', () => {
    expect(entryCounter(surge, field.entry)).toEqual({ name: 'Action Surge', max: 2, used: 1, reset: 'short', regain: null });
    expect(entryCounter(surge, {})).toBeNull();
    for (const counter of [{ max: 2, used: 3 }, { max: 0 }, { max: 1.5 }, 'twice', { max: 2, regain: 'some' }]) expect(entryCounter({ name: 'X', counter }, field.entry)).toBeNull();
  });

  it('are pressed as a counter\'s pips, everything else of the list as it was', () => {
    expect(withEntryPressed(field, list, keyOf('Action Surge'), { pip: 0 })).toEqual([{ name: 'Cleave' }, { ...surge, counter: { ...surge.counter, used: 2 } }, 'Only words', { name: 'Rage', counter: { max: 3 } }]);
    expect(withEntryPressed(field, list, keyOf('Rage'), { step: -1 })).toMatchObject([{}, {}, 'Only words', { counter: { max: 3, used: 1 } }]);
    expect(withEntryPressed(field, list, keyOf('Cleave'), { pip: 0 })).toBeNull();
  });

  it('do not rename the ability as they are spent, but another maximum does', () => {
    const [before] = entryItemKeys([surge]);
    expect(entryItemKeys([withEntryCounter(surge, { max: 2, used: 0, reset: 'short' })])).toEqual([before]);
    expect(entryItemKeys([withEntryCounter(surge, { max: 3, used: 1, reset: 'short' })])).not.toEqual([before]);
  });

  it('are the rows a rest reads and sets', () => {
    expect(counterRowsOf(field, list)?.map(({ name, used }) => [name, used])).toEqual([['Action Surge', 1], ['Rage', 0]]);
    expect(withCounterRowsUsed(field, list, [0, 2])).toMatchObject([{}, { counter: { used: 0, source: 'PHB' } }, 'Only words', { counter: { used: 2 } }]);
    expect(withCounterRowsUsed(field, list, [0])).toBeNull();
  });

  it('go with everything they held', () => expect(withEntryCounter(surge, null)).toEqual({ name: 'Action Surge', desc: 'One more action.' }));
});
