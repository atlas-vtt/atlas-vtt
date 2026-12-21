import { describe, expect, it } from 'vitest';
import type { SpanId } from '../../src/pipeline/analysisTypes';
import type { FieldCandidate, RecordResult } from '../../src/textReader/fill/fillTypes';
import { gatedResult, gaveUp, mayCarry, type Carried } from '../../src/textReader/teach/fixes/carryGate';

/**
 * The gate every value a fix carries passes before it is written into another statblock, on the cases the reviews and
 * the bench runs found: a value read whole cut back by a drag inside it, a value typed over another field's digits
 * that would empty that field, a label's words carried into another field, a field that ran on into the value carried.
 */

const candidate = (key: string, value: FieldCandidate['value'], sources: readonly SpanId[], status: FieldCandidate['status'] = 'ok'): FieldCandidate => ({ key, value, sourceText: typeof value === 'string' ? value : JSON.stringify(value), sources, origin: 'label', status, confidence: 1, factors: [] });
const record = (fields: readonly FieldCandidate[]): RecordResult => ({ record: 'r', key: 'k', variant: 'a', name: 'Fen Wisp', fields: Object.fromEntries(fields.map((field) => [field.key, field])), unmapped: [], unmappedText: [], leftOut: [], confidence: 1, attention: [], bucket: 'ready' });
const carried = (value: string | undefined, over: Partial<Carried> = {}): Carried => ({ value, text: value ?? '', sources: ['p0:s9'], fits: true, misnamed: false, ...over });
const carry = (keys: readonly string[], unbound = false, misnamed = false): Parameters<typeof gatedResult>[2] => ({ keys: new Set(keys), unbound: () => unbound, misnamed: () => misnamed });

describe('the gate a carried value passes', () => {
  it('fills a field the statblock held nothing in, where the field takes the value and no other value holds its words', () => {
    expect(mayCarry(carried('Cold'), null, [{ text: 'Sylvan', sources: ['p0:s4'] }])).toBe(true);
    expect(mayCarry(carried('Cold', { fits: false }), null, [])).toBe(false);
    expect(mayCarry(carried('Cold', { misnamed: true }), null, [])).toBe(false);
  });

  it('takes no words of another value, nor runs over one', () => {
    expect(mayCarry(carried('Sylvan', { sources: ['p0:s4'] }), null, [{ text: 'Sylvan', sources: ['p0:s4'] }])).toBe(false);
    expect(mayCarry(carried('2x Initiative +14', { sources: ['p0:s4', 'p0:s5'] }), null, [{ text: '+14', sources: ['p0:s5'] }])).toBe(false);
    expect(mayCarry(carried('2', { sources: ['p0:s7'] }), null, [{ text: 'Stealth +2', sources: ['p0:s3'] }])).toBe(true);
  });

  it('keeps a value read whole where the fixes did not move its field: a drag inside a wrapped list cuts no other statblock\'s list back', () => {
    const before = record([candidate('damage_immunities', 'Poison; Poisoned', ['p0:s1'])]);
    const after = record([candidate('damage_immunities', 'Poison;', ['p0:s1'])]);
    expect(gatedResult(before, after, carry(['damage_immunities'])).fields.damage_immunities?.value).toBe('Poison; Poisoned');
    expect(gatedResult(before, after, carry(['damage_immunities'], true)).fields.damage_immunities?.value).toBe('Poison;');
  });

  it('leaves a value the rules read as before as it was read, its doubt with it: a fix about another statblock settles nothing here', () => {
    const before = record([candidate('damage_immunities', 'Fire', ['p0:s1'], 'check')]);
    const after = record([candidate('damage_immunities', 'Fire', ['p0:s1'])]);
    expect(gatedResult(before, after, carry(['damage_immunities'])).fields.damage_immunities?.status).toBe('check');
  });

  it('never empties a value that fits its field: a value typed over another field\'s digits takes nothing from it', () => {
    const before = record([candidate('type', 'Beast', ['p0:s1']), candidate('cr', '8', ['p0:s2'])]);
    const after = record([candidate('type', '8', ['p0:s2'])]);
    const shown = gatedResult(before, after, carry(['type'], false, true));
    expect([shown.fields.type?.value, shown.fields.cr?.value]).toEqual(['Beast', '8']);
    expect(mayCarry(carried(undefined), { fits: true, unbound: true }, [])).toBe(false);
  });

  it('empties a value that does not fit only where its place no longer reads the field, not where rules read nothing of its text there', () => {
    expect(mayCarry(carried(undefined), { fits: false, unbound: true }, [])).toBe(true);
    expect(mayCarry(carried(undefined), { fits: false, unbound: false }, [])).toBe(false);
  });

  it('lets a field give up only the label and words it ran on into', () => {
    expect(gaveUp({ text: 'Fire Gear Reed Spear, Net (1)', sources: [] }, { text: 'Fire', sources: [] }, { text: 'Reed Spear, Net (1)', sources: [] })).toBe(true);
    expect(gaveUp({ text: 'Sylvan', sources: [] }, null, { text: 'Sylvan', sources: [] })).toBe(false);
    expect(gaveUp({ text: 'Small Fey, Neutral', sources: [] }, { text: 'Small', sources: [] }, { text: 'Fey, Neutral', sources: [] })).toBe(false);
    const before = record([candidate('damage_immunities', 'Fire Gear Reed Spear, Net (1)', ['p0:s1', 'p0:s2'])]);
    const after = record([candidate('damage_immunities', 'Fire', ['p0:s1']), candidate('gear', 'Reed Spear, Net (1)', ['p0:s2'])]);
    const shown = gatedResult(before, after, carry(['gear']));
    expect([shown.fields.damage_immunities?.value, shown.fields.gear?.value]).toEqual(['Fire', 'Reed Spear, Net (1)']);
  });
});
