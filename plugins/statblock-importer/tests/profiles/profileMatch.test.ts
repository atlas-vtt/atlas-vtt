import { describe, expect, it } from 'vitest';
import { factsFromStyles, type BookFacts, type VariantFacts } from '../../src/textReader/profile/bookFacts';
import { matchProfiles, matchVariants } from '../../src/textReader/profile/profileMatch';
import { profileFixture, variantFixture } from './profileFixtures';

function variantFacts(over: Partial<VariantFacts>): VariantFacts {
  return { id: 'v1', shape: 'block', start: 'Display-Bold~50|14|8c2220', signature: ['difficulty', 'hp', 'stress'], records: 12, statblock: true, order: ['difficulty', 'hp', 'stress'], counts: new Map(), faces: new Map(), ...over };
}

function facts(variants: readonly VariantFacts[], faces: readonly string[] = ['Display-Bold~50', 'Display-Bold', 'Sans-Bold']): BookFacts {
  return { faces: new Set(faces), labels: new Set(variants.flatMap((variant) => variant.signature)), variants, stage: 'full' };
}

describe('recognising a layout', () => {
  it('compares fonts by family and advance fingerprint before detection', () => {
    const profile = profileFixture();
    const same = matchProfiles([profile], factsFromStyles([{ family: 'Display-Bold', advance: 50 }, { family: 'Sans-Bold', advance: 41 }]));
    expect(same.best).toMatchObject({ profileId: profile.id, stage: 'fonts', score: 1, matched: true });
    // The same name with other glyph widths is another font.
    const renamed = matchProfiles([profile], factsFromStyles([{ family: 'Display-Bold', advance: 61 }, { family: 'Sans-Bold', advance: 41 }]));
    expect(renamed.best).toBeNull();
    expect(renamed.all[0]?.reasons[0]?.sentence).toBe('1 of 2 fonts of this layout are in the book.');
  });

  it('pairs each detected kind with the profile kind whose signature it holds', () => {
    const profile = profileFixture({ variants: [variantFixture(), variantFixture({ id: 'b', signature: ['difficulty', 'impulses'] })] });
    const pairs = matchVariants(profile, facts([
      variantFacts({ id: 'v1', signature: ['difficulty', 'hp', 'stress', 'atk'] }),
      variantFacts({ id: 'v2', signature: ['difficulty', 'impulses', 'potential adversaries'] }),
      variantFacts({ id: 'v3', start: 'Other~30|20|000000', signature: ['difficulty', 'hp'] }),
      variantFacts({ id: 'v4', shape: 'table-row', signature: ['difficulty', 'hp', 'stress'] }),
    ]));
    expect(pairs).toEqual([{ variant: 'v1', profileVariant: 'a', score: 1 }, { variant: 'v2', profileVariant: 'b', score: 1 }]);
  });

  it('scores fonts, labels and field order alike, each with its sentence', () => {
    const profile = profileFixture();
    const result = matchProfiles([profile], facts([variantFacts({ order: ['stress', 'hp', 'difficulty'] })]));
    expect(result.all[0]?.reasons.map((reason) => reason.sentence)).toEqual([
      '2 of 2 fonts of this layout are in the book.',
      '3 of 3 labels of this layout are in the book.',
      'The book prints 0 % of the layout\'s labels in its order.',
      '1 kind of statblock in the book reads as this layout\'s.',
    ]);
    expect(result.all[0]?.score).toBeCloseTo(2 / 3);
    expect(result.best).toBeNull();
  });

  it('prefers the GM\'s own profile over a shipped one that scores the same', () => {
    const own = profileFixture();
    const shipped = profileFixture({ id: 'builtin:layout-z', name: 'Known layout Z' });
    expect(matchProfiles([shipped, own], facts([variantFacts({})])).best?.profileId).toBe(own.id);
  });
});
