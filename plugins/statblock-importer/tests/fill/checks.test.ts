import { describe, expect, it } from 'vitest';
import { bucketOf, fieldConfidence, recordConfidence } from '../../src/textReader/fill/confidence';
import { BELOW_READY } from '../../src/rules/weights';
import type { FieldCandidate } from '../../src/textReader/fill/fillTypes';
import { joinFieldOf } from '../../src/textReader/fill/joinWords';
import { lineShape } from '../../src/textReader/fill/lineShape';
import { cutValue, hitDiceCheck, holdsLabel } from '../../src/textReader/fill/systemChecks';
import { runsOn, splitWrongly, valueShape } from '../../src/textReader/align/valueShape';

const field = (status: FieldCandidate['status'], confidence: number): FieldCandidate => ({ key: 'x', value: 1, sourceText: '1', sources: [], origin: 'label', status, confidence, factors: [] });

describe('checks that lower confidence, never values', () => {
  it('holds hit points to what the hit dice roll', () => {
    const fields = new Map([
      ['hit_dice', { key: 'hit_dice', label: 'Hit Dice', type: 'dice' as const }],
      ['hp', { key: 'hp', label: 'HP', type: 'number' as const, meaning: 'hit-points' as const }],
    ]);
    expect(hitDiceCheck(new Map<string, string | number>([['hit_dice', '6d8 + 6'], ['hp', 33]]), fields).get('hp')?.effect).toBe(1);
    expect(hitDiceCheck(new Map<string, string | number>([['hit_dice', '2d8'], ['hp', 33]]), fields).get('hp')?.effect).toBeLessThan(1);
  });

  it('finds another label inside a value', () => {
    const labels = [{ label: 'mv', printed: 'MV' }, { label: 'ac', printed: 'AC' }];
    expect(holdsLabel('near (climb), MV +2', labels)).toBe('mv');
    expect(holdsLabel('near (climb)', labels)).toBeNull();
    expect(holdsLabel('near (climb), S +2', [{ label: 's', printed: 'S' }])).toBeNull();
    expect(holdsLabel('1 bite +4 (1d8) or 1 charm, MV near (climb)', labels)).toBe('mv');
    expect(holdsLabel('1 bite +4 (1d8) or 1 charm, mv near', labels)).toBeNull();
  });

  it('flags a value cut where its sentence goes on', () => {
    expect(cutValue('2 greatclub +7 (2d8) or', false)).not.toBeNull();
    expect(cutValue('Acid Burrower, Desert Raiders (', false)).not.toBeNull();
    expect(cutValue('a single spiral horn.', true)).not.toBeNull();
    expect(cutValue('a single spiral horn.', false)).toBeNull();
    expect(cutValue('-', false)).toBeNull();
    expect(cutValue('2 greatclub +7 (2d8)', false)).toBeNull();
  });

  it('tells a run-on entry and an oddly shaped value', () => {
    expect(runsOn('It can choose to succeed instead. Magic Resistance. The unicorn has Advantage.')).toBe(true);
    expect(runsOn('It climbs walls.\n\n2 Attacking a washerwoman.')).toBe(true);
    expect(runsOn('It climbs walls. It never falls.')).toBe(false);
    expect(runsOn('Immune to magic. Dusk Bow: A longbow of dusk.', ':')).toBe(true);
    expect(runsOn('Make a save. Failure: The target falls.', '.')).toBe(false);
    expect(splitWrongly([{ name: 'Gaze', desc: 'The target must Save Versus' }, { name: 'Spell', desc: 'If the save fails, it sleeps.' }])).toBe(true);
    expect(splitWrongly([{ name: '\u25b6 Senses', desc: 'It feels heat.' }])).toBe(true);
    expect(splitWrongly([{ name: 'Gaze', desc: 'It stares.' }, { name: 'Charge', desc: 'It runs.' }])).toBe(false);
    expect(valueShape('near (climb)')).not.toBe(valueShape('near, Self. DC 14. Fly'));
    expect(lineShape('Medium Undead\u2014Sentient\u2014Chaotic')).toBe(lineShape('Large Beast\u2014Animal Intelligence\u2014Neutral'));
  });

  it('tells a lone joined part by the words the book lists under each field', () => {
    const words = new Map([['damage_immunities', new Set(['poison', 'fire'])], ['condition_immunities', new Set(['frightened', 'charmed', 'poisoned'])]]);
    expect(joinFieldOf('Frightened, Charmed', ['damage_immunities', 'condition_immunities'], words)).toBe('condition_immunities');
    expect(joinFieldOf('Fire, Frightened', ['damage_immunities', 'condition_immunities'], words)).toBeNull();
  });

  it('caps a value one reading gave below Ready, and buckets records by their weakest field', () => {
    expect(fieldConfidence([{ sentence: 'a', effect: 1 }], false)).toBe(BELOW_READY);
    expect(fieldConfidence([{ sentence: 'a', effect: 0.9 }, { sentence: 'b', effect: 0.9 }], true)).toBeCloseTo(0.81);
    expect(bucketOf(recordConfidence([field('ok', 1)], 1, false), [field('ok', 1)])).toBe('ready');
    expect(bucketOf(recordConfidence([field('check', 0.85)], 1, false), [field('check', 0.85)])).toBe('check');
    expect(bucketOf(0.95, [field('misfit', 0.3)])).toBe('needs-you');
  });
});
