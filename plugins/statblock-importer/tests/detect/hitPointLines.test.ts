import { describe, expect, it } from 'vitest';
import { hitPointLine, unusualHitPoints, type HitPointLine } from '../../src/detect/hitPointLines';

const cairn = new Set(['hp', 'str', 'dex', 'wil']);

describe('hit points on a stat line', () => {
  it('tells how a record names the hit points of its kind', () => {
    expect(hitPointLine([['hp', 'str', 'dex', 'wil'], []], cairn)).toBe('with-others');
    expect(hitPointLine([['armor', 'str'], ['hp']], cairn)).toBe('alone');
    expect(hitPointLine([['warden'], ['freya']], cairn)).toBe('none');
    // A hit-point word outside the kind's usual set is not its hit points.
    expect(hitPointLine([['hd', 'str']], cairn)).toBe('none');
  });

  it('leaves out rules examples among records that print hit points on their stat line (Cairn 2e)', () => {
    const members: HitPointLine[] = [...Array<HitPointLine>(20).fill('with-others'), 'alone', 'none'];
    expect([...unusualHitPoints(members, [...cairn])]).toEqual([20, 21]);
  });

  it('keeps hit points alone on their line where the kind prints them so (SRD "HP 10 (3d8)")', () => {
    const members: HitPointLine[] = [...Array<HitPointLine>(20).fill('alone'), 'with-others', 'none'];
    expect([...unusualHitPoints(members, ['ac', 'hp', 'speed'])]).toEqual([21]);
  });

  it('says nothing for kinds without hit points, few records, or no usual way', () => {
    expect(unusualHitPoints(Array<HitPointLine>(10).fill('none'), ['difficulty', 'impulses']).size).toBe(0);
    expect(unusualHitPoints(['with-others', 'with-others', 'none'], [...cairn]).size).toBe(0);
    const mixed: HitPointLine[] = [...Array<HitPointLine>(5).fill('with-others'), ...Array<HitPointLine>(5).fill('none')];
    expect(unusualHitPoints(mixed, [...cairn]).size).toBe(0);
  });
});
