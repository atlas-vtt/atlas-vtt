import { describe, expect, it } from 'vitest';
import type { FieldValue, TemplateField } from '../../../src/app/statblocks/model/templateTypes';
import { restOutcome } from '../../../src/app/recovery/restOutcome';
import { restPlan } from '../../../src/app/recovery/restPlan';
import type { RecoveryButton } from '../../../src/app/recovery/recoveryTypes';
import type { RestCharacter } from '../../../src/app/recovery/restTypes';
import { button, character, roller } from './restFixtures';

const ABILITIES: TemplateField = { key: 'actions', label: 'Actions', type: 'entries', entry: { counters: true } };
const uses = (name: string, used: number, reset: string, more = {}): FieldValue => ({ name, desc: 'x', counter: { max: 2, used, reset, ...more } });

/** Mira with these abilities. */
function mira(actions: FieldValue[], field = ABILITIES): RestCharacter {
  const held = character({ note: { actions, uses: [{ name: 'Ki', max: 3, used: 2, reset: 'short' }] } });
  return { ...held, fields: new Map([...held.fields, [field.key, field]]) };
}

/** What a rest leaves of each ability's spent uses, and what it says it changed. */
function rested(rest: RecoveryButton, who: RestCharacter, ...totals: number[]): { left: unknown; told: string[] } {
  const outcome = restOutcome(restPlan(rest, who), who, { picks: [], spends: new Map() }, roller(...totals));
  const next = outcome.byCharacter.get('mira')?.counters.get('actions')?.next as { counter: { used: number } }[] | undefined;
  return { left: next?.map((each) => each.counter.used), told: outcome.changes.map((change) => `${change.label} ${change.from}→${change.to}`) };
}

describe('uses an ability carries on a rest', () => {
  const abilities = [uses('Action Surge', 2, 'short'), uses('Rage', 1, 'long'), uses('Wand', 2, 'short', { regain: '1d4' })];

  it('come back after the rest they name, without a rule for them, by the ability\'s name', () => {
    expect(rested(button([], 'Short rest', 'short'), mira(abilities), 1)).toEqual({ left: [0, 1, 1], told: ['Action Surge 0→2', 'Wand 0→1'] });
  });

  it('come back after a longer rest that gives back the shorter one\'s counters', () => {
    const long = button([{ target: { kind: 'counters', field: 'uses', rows: ['long', 'short'] }, does: 'full' }]);
    expect(rested(long, mira(abilities), 2).left).toEqual([0, 0, 0]);
    expect(rested(button([]), mira(abilities)).left).toEqual([2, 0, 2]);
  });

  it('are left to a rule that names their list', () => {
    const rule = button([{ target: { kind: 'counters', field: 'actions', rows: 'all' }, does: 'amount', formula: '1' }], 'Short rest', 'short');
    expect(rested(rule, mira(abilities)).left).toEqual([1, 0, 1]);
  });

  it('do nothing where none is spent, or the list has none', () => {
    expect(restPlan(button([], 'Short rest', 'short'), mira([uses('Action Surge', 0, 'short')])).rules).toEqual([]);
    expect(restPlan(button([], 'Short rest', 'short'), mira(abilities, { ...ABILITIES, entry: {} })).rules).toEqual([]);
  });
});
