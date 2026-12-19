import { describe, expect, it } from 'vitest';
import { groupVariants, namesAnyStat, namesStats, type Candidate } from '../../src/detect/variants';

const block = (page: number, signature: readonly string[]): Candidate => ({ shape: 'block', look: 'Display|14|8c2220', page, signature: new Set(signature) });

describe('variants and the statblock rule', () => {
  it('splits records of one name style by their labels and keeps only statblock kinds', () => {
    const groups = groupVariants([
      block(1, ['difficulty', 'hp', 'stress', 'atk']), block(2, ['difficulty', 'hp', 'stress', 'atk']), block(3, ['difficulty', 'hp', 'stress']),
      block(4, ['casting time', 'range', 'duration']), block(9, ['casting time', 'range', 'duration']),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups.find((group) => group.signature.includes('hp'))?.statblock).toBe(true);
    expect(groups.find((group) => group.signature.includes('range'))?.statblock).toBe(false);
  });

  it('takes a sibling kind beside a statblock kind (environments beside adversaries)', () => {
    const groups = groupVariants([
      block(1, ['difficulty', 'hp', 'stress']), block(2, ['difficulty', 'hp', 'stress']), block(3, ['difficulty', 'hp', 'stress']),
      block(4, ['impulses', 'difficulty', 'potential adversaries']), block(5, ['impulses', 'difficulty', 'potential adversaries']),
    ]);
    const sibling = groups.find((group) => group.signature.includes('impulses'));
    expect(sibling?.statblock).toBe(true);
    expect(sibling?.sibling).toBe(true);
  });

  it('asks tables for hit points and armour', () => {
    expect(namesStats(new Set(['hp', 'atk']), 'table-row')).toBe(false);
    expect(namesStats(new Set(['hd', 'ac']), 'table-row')).toBe(true);
    expect(namesStats(new Set(['ac', 'level']), 'block')).toBe(true);
  });

  it('reads a label its kind shares by its first word, a label of one record only as it stands', () => {
    const groups = groupVariants([
      block(1, ['hits total', 'defense class', 'melee attack']), block(2, ['hits total', 'defense class', 'melee attack']),
      block(5, ['casting time', 'level spell', 'duration']), block(6, ['casting time', 'duration']), block(7, ['casting time', 'duration']),
    ]);
    expect(groups.find((group) => group.signature.includes('hits total'))?.statblock).toBe(true);
    expect(groups.find((group) => group.signature.includes('casting time'))?.statblock).toBe(false);
    expect(namesStats(new Set(['hits total']), 'block')).toBe(false);
    expect(namesStats(new Set(['hits total']), 'block', new Set(['hits total']))).toBe(true);
    expect(namesAnyStat(new Set(['level spell']), new Set(['casting time', 'duration']))).toBe(false);
    expect(namesAnyStat(new Set(['level spell']), new Set(['level spell']))).toBe(true);
  });
});
