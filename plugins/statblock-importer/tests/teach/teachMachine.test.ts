import { describe, expect, it } from 'vitest';
import { askedCandidate, askedValue, IDLE_TEACHING, teachReducer, type TeachEvent, type TeachState } from '../../src/teach/teachMachine';
import type { Candidate } from '../../src/textReader/teach/boxes/boxTypes';

const candidate: Candidate = { parts: [{ page: 4, rect: [40, 60, 290, 400] }], certainty: 0.6 };
const other: Candidate = { parts: [{ page: 9, rect: [320, 60, 570, 400] }], certainty: 0.4 };

function after(...events: TeachEvent[]): TeachState {
  return events.reduce(teachReducer, IDLE_TEACHING);
}

describe('where teaching a book stands', () => {
  it('reads the book again after a box, then asks about the look-alike it is least sure of', () => {
    expect(after({ type: 'asked' })).toEqual({ phase: { kind: 'reading' }, step: 1, found: null, toCheck: null, unsure: [], fixes: [] });
    expect(after({ type: 'asked' }, { type: 'read', step: 1, found: 12, next: candidate, settled: false })).toEqual({ phase: { kind: 'asking', question: { kind: 'statblock', candidate } }, step: 1, found: 12, toCheck: null, unsure: [], fixes: [] });
  });

  it('asks no more once it is confident, or has nothing left to ask, and reads again when the user boxes more', () => {
    const settled = after({ type: 'asked' }, { type: 'read', step: 1, found: 12, next: candidate, settled: true });
    expect(settled).toEqual({ phase: { kind: 'settled' }, step: 1, found: 12, toCheck: null, unsure: [], fixes: [] });
    expect(after({ type: 'asked' }, { type: 'read', step: 1, found: 3, next: null, settled: false }).phase).toEqual({ kind: 'settled' });
    expect(teachReducer(settled, { type: 'asked' })).toEqual({ phase: { kind: 'reading' }, step: 2, found: 12, toCheck: null, unsure: [], fixes: [] });
  });

  it('hears only the step under way: what an earlier one learnt or how it failed is passed over', () => {
    const second = after({ type: 'asked' }, { type: 'asked' });
    expect(teachReducer(second, { type: 'read', step: 1, found: 5, next: other, settled: false })).toBe(second);
    expect(teachReducer(second, { type: 'failed', step: 1, message: 'Worker gone.' })).toBe(second);
    expect(teachReducer(second, { type: 'read', step: 2, found: 7, next: candidate, settled: false })).toEqual({ phase: { kind: 'asking', question: { kind: 'statblock', candidate } }, step: 2, found: 7, toCheck: null, unsure: [], fixes: [] });
  });

  it('says the reading again failed, keeps what was found before, and reads again at the next change', () => {
    const asking = after({ type: 'asked' }, { type: 'read', step: 1, found: 12, next: candidate, settled: false }, { type: 'asked' });
    const failed = teachReducer(asking, { type: 'failed', step: 2, message: 'The PDF reader was closed.' });
    expect(failed).toEqual({ phase: { kind: 'failed', message: 'The PDF reader was closed.' }, step: 2, found: 12, toCheck: null, unsure: [], fixes: [] });
    expect(teachReducer(failed, { type: 'read', step: 2, found: 1, next: null, settled: true })).toBe(failed);
    expect(teachReducer(failed, { type: 'asked' }).phase).toEqual({ kind: 'reading' });
  });

  it('asks about values once the boxes settled, or while there is no look-alike to ask about, and says how many fields and which values are left and what became of the fixes', () => {
    const check = { statblock: { parts: candidate.parts }, key: 'speed', why: 'empty' as const, certainty: 0 };
    const later = { statblock: { parts: other.parts }, key: 'speed', why: 'empty' as const, certainty: 0 };
    const fixes = [{ fix: 0, reach: 'kind' as const, contradicts: [] }];
    const values = { check, toCheck: 3, unsure: [check, later] };
    const asking = after({ type: 'asked' }, { type: 'read', step: 1, found: 12, next: candidate, settled: true, values, fixes });
    expect(asking).toEqual({ phase: { kind: 'asking', question: { kind: 'value', ...check } }, step: 1, found: 12, toCheck: 3, unsure: [check, later], fixes });
    expect([askedCandidate(asking), askedValue(asking)]).toEqual([null, check]);
    const boxFirst = after({ type: 'asked' }, { type: 'read', step: 1, found: 12, next: other, settled: false, values, fixes });
    expect([askedCandidate(boxFirst), askedValue(boxFirst)]).toEqual([other, null]);
    expect(after({ type: 'asked' }, { type: 'read', step: 1, found: 12, next: null, settled: false, values }).phase).toEqual({ kind: 'asking', question: { kind: 'value', ...check } });
    expect(after({ type: 'asked' }, { type: 'read', step: 1, found: 12, next: null, settled: true, values: { check: null, toCheck: 0, unsure: [] } })).toMatchObject({ phase: { kind: 'settled' }, toCheck: 0, unsure: [] });
  });
});
