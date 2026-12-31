import { describe, expect, it } from 'vitest';
import { askedValue, IDLE_TEACHING, teachReducer, type TeachEvent, type TeachState } from '../../src/teach/teachMachine';
import type { ValueCheck } from '../../src/textReader/teach/fixes/nextCheck';

const check: ValueCheck = { statblock: { parts: [{ page: 4, rect: [40, 60, 290, 400] }] }, key: 'speed', why: 'empty', certainty: 0 };
const later: ValueCheck = { statblock: { parts: [{ page: 9, rect: [320, 60, 570, 400] }] }, key: 'speed', why: 'empty', certainty: 0 };
const values = { check, toCheck: 3, unsure: [check, later] };

function after(...events: TeachEvent[]): TeachState {
  return events.reduce(teachReducer, IDLE_TEACHING);
}

describe('where teaching a book stands', () => {
  it('reads the book again after a box, and settles where no value is left unsure', () => {
    expect(after({ type: 'asked' })).toEqual({ phase: { kind: 'reading' }, step: 1, read: false, toCheck: null, unsure: [], fixes: [] });
    const settled = after({ type: 'asked' }, { type: 'read', step: 1, values: { check: null, toCheck: 0, unsure: [] } });
    expect(settled).toEqual({ phase: { kind: 'settled' }, step: 1, read: true, toCheck: 0, unsure: [], fixes: [] });
    expect(teachReducer(settled, { type: 'asked' })).toEqual({ phase: { kind: 'reading' }, step: 2, read: true, toCheck: 0, unsure: [], fixes: [] });
  });

  it('asks about the value it is least sure of, and says how many fields and which values are left and what became of the fixes', () => {
    const fixes = [{ fix: 0, reach: 'kind' as const, contradicts: [] }];
    const asking = after({ type: 'asked' }, { type: 'read', step: 1, values, fixes });
    expect(asking).toEqual({ phase: { kind: 'asking', question: check }, step: 1, read: true, toCheck: 3, unsure: [check, later], fixes });
    expect([askedValue(asking), askedValue(IDLE_TEACHING)]).toEqual([check, null]);
  });

  it('hears only the step under way: what an earlier one read or how it failed is passed over', () => {
    const second = after({ type: 'asked' }, { type: 'asked' });
    expect(teachReducer(second, { type: 'read', step: 1, values })).toBe(second);
    expect(teachReducer(second, { type: 'failed', step: 1, message: 'Worker gone.' })).toBe(second);
    expect(teachReducer(second, { type: 'read', step: 2, values }).phase).toEqual({ kind: 'asking', question: check });
  });

  it('says the reading again failed, keeps what was left unsure before, and reads again at the next change', () => {
    const failed = after({ type: 'asked' }, { type: 'read', step: 1, values }, { type: 'asked' }, { type: 'failed', step: 2, message: 'The PDF reader was closed.' });
    expect(failed).toEqual({ phase: { kind: 'failed', message: 'The PDF reader was closed.' }, step: 2, read: true, toCheck: 3, unsure: [check, later], fixes: [] });
    expect(teachReducer(failed, { type: 'read', step: 2 })).toBe(failed);
    expect(teachReducer(failed, { type: 'asked' }).phase).toEqual({ kind: 'reading' });
  });
});
