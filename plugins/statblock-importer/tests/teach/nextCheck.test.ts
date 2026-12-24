import { describe, expect, it } from 'vitest';
import type { StatRecord } from '../../src/detect/detectTypes';
import type { FieldCandidate, FieldStatus, RecordResult } from '../../src/textReader/fill/fillTypes';
import { nextCheck, type CheckedStatblock } from '../../src/textReader/teach/fixes/nextCheck';
import { detailDoubt } from '../../src/scanJob/doubtKind';

const frame = (page: number): CheckedStatblock['frame'] => ({ parts: [{ page, rect: [40, 40, 300, 400] }] });
const record = (id: string, variant = 'v1'): StatRecord => ({ id, key: id, variant, nameLines: [], lines: [] }) as unknown as StatRecord;

function field(key: string, status: FieldStatus, confidence: number, value: unknown = status === 'missing' ? undefined : 'x'): FieldCandidate {
  return { key, value: value as FieldCandidate['value'], sourceText: '', sources: [], origin: 'label', status, confidence, factors: [] };
}

function statblock(page: number, fields: readonly FieldCandidate[]): CheckedStatblock {
  const result = { record: `r${page}`, key: `r${page}`, variant: 'v1', name: '', fields: Object.fromEntries(fields.map((each) => [each.key, each])), unmapped: [], unmappedText: [], leftOut: [], confidence: 1, attention: [], bucket: 'ready' } satisfies RecordResult;
  const shown = Object.fromEntries(fields.flatMap((each) => (each.value === undefined ? [] : [[each.key, 'x']])));
  return { frame: frame(page), record: record(`r${page}`), result, shown: { id: `s${page}`, page, rect: [40, 40, 300, 400], fields: shown, doubts: [] } };
}

const kind = (): string => 'monster';

describe('the value to check next', () => {
  it('asks about the field the most statblocks of a kind hold unsure, on the statblock read least surely, and counts the fields left', () => {
    const statblocks = [
      statblock(1, [field('speed', 'missing', 0), field('armour', 'check', 0.6)]),
      statblock(2, [field('speed', 'missing', 0), field('armour', 'ok', 1)]),
      statblock(3, [field('speed', 'ok', 1), field('armour', 'check', 0.4)]),
      statblock(4, [field('speed', 'missing', 0), field('armour', 'ok', 1)]),
    ];
    const state = nextCheck(statblocks, [], kind, new Set());
    expect(state.check).toMatchObject({ key: 'speed', why: 'empty', certainty: 0, statblock: frame(1) });
    expect(state.toCheck).toBe(2);
  });

  it('lists every value it holds unsure in the order it asks: the field the most statblocks of a kind hold unsure, empty values first, then the least sure', () => {
    const statblocks = [
      statblock(1, [field('speed', 'missing', 0), field('armour', 'check', 0.6)]),
      statblock(2, [field('speed', 'missing', 0), field('armour', 'ok', 1)]),
      statblock(3, [field('speed', 'ok', 1), field('armour', 'check', 0.4)]),
      statblock(4, [field('speed', 'missing', 0), field('armour', 'ok', 1)]),
    ];
    const { check, unsure } = nextCheck(statblocks, [], kind, new Set());
    expect(unsure.map((each) => [each.statblock.parts[0]?.page, each.key, each.why])).toEqual([[1, 'speed', 'empty'], [2, 'speed', 'empty'], [4, 'speed', 'empty'], [3, 'armour', 'doubt'], [1, 'armour', 'doubt']]);
    expect(check).toBe(unsure[0]);
  });

  it('counts a field checked for the whole kind only where a fix changed the kind\'s rule for it, and a field a fix filled as no longer empty', () => {
    const statblocks = [statblock(1, [field('speed', 'missing', 0), field('armour', 'check', 0.4)])];
    const elsewhere = [{ fix: { statblock: frame(9), key: 'speed', value: { kind: 'right' } as const }, record: record('r9') }];
    expect(nextCheck(statblocks, elsewhere, kind, new Set([0]))).toEqual({ check: { statblock: frame(1), key: 'armour', why: 'doubt', certainty: 0.4 }, toCheck: 1, unsure: [{ statblock: frame(1), key: 'armour', why: 'doubt', certainty: 0.4 }] });
    const speed = { statblock: frame(1), key: 'speed', why: 'empty', certainty: 0 };
    expect(nextCheck(statblocks, elsewhere, kind, new Set())).toEqual({ check: speed, toCheck: 2, unsure: [speed, { statblock: frame(1), key: 'armour', why: 'doubt', certainty: 0.4 }] });
    const [only] = statblocks;
    if (!only) throw new Error('no statblock');
    const filled = [{ ...only, shown: { ...only.shown, fields: { ...only.shown.fields, speed: '30 ft.' } } }];
    expect(nextCheck(filled, [], kind, new Set())).toEqual({ check: { statblock: frame(1), key: 'armour', why: 'doubt', certainty: 0.4 }, toCheck: 1, unsure: [{ statblock: frame(1), key: 'armour', why: 'doubt', certainty: 0.4 }] });
  });

  it('counts a fix of one statblock as checking that statblock\'s field only, and a value carried with a doubt as unsure', () => {
    const statblocks = [statblock(1, [field('speed', 'missing', 0)]), statblock(2, [field('speed', 'missing', 0)])];
    const typed = [{ fix: { statblock: frame(1), key: 'speed', value: { kind: 'typed', text: '30 ft.' } as const }, record: record('r1') }];
    expect(nextCheck(statblocks, typed, kind, new Set())).toEqual({ check: { statblock: frame(2), key: 'speed', why: 'empty', certainty: 0 }, toCheck: 1, unsure: [{ statblock: frame(2), key: 'speed', why: 'empty', certainty: 0 }] });
    const [, second] = statblocks;
    if (!second) throw new Error('no statblock');
    const carried = [statblocks[0], { ...second, shown: { ...second.shown, fields: { speed: '40 ft.' }, doubts: [detailDoubt('field-check', 'speed')] } }].flatMap((each) => each ?? []);
    expect(nextCheck(carried, typed, kind, new Set())).toEqual({ check: { statblock: frame(2), key: 'speed', why: 'doubt', certainty: 0 }, toCheck: 1, unsure: [{ statblock: frame(2), key: 'speed', why: 'doubt', certainty: 0 }] });
  });

  it('asks about empty values before doubts: two empty weigh more than three doubtful, and an empty value comes before a doubtful one of its field', () => {
    const statblocks = [
      statblock(1, [field('speed', 'missing', 0), field('armour', 'check', 0.2)]),
      statblock(2, [field('speed', 'missing', 0), field('armour', 'check', 0.3)]),
      statblock(3, [field('speed', 'ok', 1), field('armour', 'check', 0.3)]),
    ];
    expect(nextCheck(statblocks, [], kind, new Set()).check).toMatchObject({ key: 'speed', why: 'empty', statblock: frame(1) });
    const mixed = [statblock(1, [field('speed', 'check', 0.1)]), statblock(2, [field('speed', 'missing', 0)])];
    expect(nextCheck(mixed, [], kind, new Set()).check).toMatchObject({ key: 'speed', why: 'empty', statblock: frame(2) });
  });

  it('checks a field a fix ruled for the statblocks of the fixed statblock\'s detection kind only, and counts a value shown with a field-check doubt as unsure', () => {
    const other = (page: number, fields: readonly FieldCandidate[]): CheckedStatblock => ({ ...statblock(page, fields), record: record(`r${page}`, 'v2') });
    const statblocks = [statblock(1, [field('speed', 'missing', 0)]), other(2, [field('speed', 'missing', 0)])];
    const ruled = [{ fix: { statblock: frame(9), key: 'speed', value: { kind: 'region', words: [] } as const }, record: record('r9') }];
    expect(nextCheck(statblocks, ruled, kind, new Set([0]))).toEqual({ check: { statblock: frame(2), key: 'speed', why: 'empty', certainty: 0 }, toCheck: 1, unsure: [{ statblock: frame(2), key: 'speed', why: 'empty', certainty: 0 }] });
    const [first] = statblocks;
    if (!first) throw new Error('no statblock');
    const read = other(3, [field('speed', 'ok', 1)]);
    const carried = [first, { ...read, shown: { ...read.shown, doubts: [detailDoubt('field-check', 'speed')] } }];
    expect(nextCheck(carried, ruled, kind, new Set([0]))).toEqual({ check: { statblock: frame(3), key: 'speed', why: 'doubt', certainty: 1 }, toCheck: 1, unsure: [{ statblock: frame(3), key: 'speed', why: 'doubt', certainty: 1 }] });
  });
});
