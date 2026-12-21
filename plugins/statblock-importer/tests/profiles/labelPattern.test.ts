import { describe, expect, it } from 'vitest';
import { compileLabelPattern, labelMatches, MAX_LABEL_PATTERN, patternOfLabel } from '../../src/profiles/labelPattern';

function matcher(source: string): (label: string) => boolean {
  const compiled = compileLabelPattern(source);
  if (!compiled.ok) throw new Error(compiled.problem);
  return (label) => compiled.matcher.test(label);
}

describe('label patterns', () => {
  it('matches whole labels: words, alternatives, digits, optional and repeated parts', () => {
    const hp = matcher('hit points|hp');
    expect(hp('hp')).toBe(true);
    expect(hp('hit points')).toBe(true);
    expect(hp('hit point')).toBe(false);
    expect(hp('hp max')).toBe(false);
    const tier = matcher('tier\\s\\d+');
    expect(tier('tier 1')).toBe(true);
    expect(tier('tier 12')).toBe(true);
    expect(tier('tier')).toBe(false);
    const armour = matcher('armou?r');
    expect(armour('armor')).toBe(true);
    expect(armour('armour')).toBe(true);
    expect(armour('armouur')).toBe(false);
  });

  it('refuses everything outside its small syntax, with a sentence', () => {
    for (const source of ['', '(hp)', 'h.p', 'hp*', 'HP', 'hp??', 'hp+?', '+hp', 'hp||ac', '\\w', 'a{2}', '[a-z]', 'x'.repeat(MAX_LABEL_PATTERN + 1), Array.from({ length: 17 }, () => 'a').join('|')]) {
      const compiled = compileLabelPattern(source);
      expect(compiled.ok, source).toBe(false);
      if (!compiled.ok) expect(compiled.problem).toMatch(/\.$/);
    }
  });

  it('runs in time linear in the label, whatever the pattern (no backtracking)', () => {
    const hostile = ['a+a+a+a+a+a+a+a+a+a+a+a+a+a+a+a+a+a+a+a+b', 'a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?aaaaaaaaaaaaaaaaaaaa', '\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+x', '\\s+\\s+\\s+\\s+\\s+\\s+\\s+\\s+\\s+\\s+x'];
    const texts = ['a'.repeat(20_000), '1'.repeat(20_000), ' '.repeat(20_000)];
    for (const source of hostile) {
      const test = matcher(source);
      const started = performance.now();
      for (const text of texts) expect(test(text)).toBe(false);
      expect(performance.now() - started, source).toBeLessThan(500);
    }
    expect(matcher('a?a?a?a?a?a?a?a?a?a?aaaaaaaaaa')('a'.repeat(10))).toBe(true);
    expect(matcher('a+a+a+b')('aaaab')).toBe(true);
  });

  it('makes a plain label its own pattern and invalid patterns match nothing', () => {
    expect(patternOfLabel('motives tactics')).toBe('motives tactics');
    expect(patternOfLabel('_rest')).toBeNull();
    expect(labelMatches('motives tactics', 'motives tactics')).toBe(true);
    expect(labelMatches('(bad', 'bad')).toBe(false);
  });
});
