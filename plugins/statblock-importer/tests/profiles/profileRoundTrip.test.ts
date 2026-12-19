import { describe, expect, it } from 'vitest';
import type { StatblockTemplate, TemplateBlock } from '../../src/atlasModel/statblocks/model/templateTypes';
import { BookReader } from '../../src/textReader/bookReader';
import { applyProfile } from '../../src/textReader/profile/applyProfile';
import { factsFromDetection } from '../../src/textReader/profile/bookFacts';
import { matchProfiles } from '../../src/textReader/profile/profileMatch';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import { parseProfile } from '../../src/profiles/profileValidation';
import { adversaryBook } from '../support/adversaryBook';
import { adversaryTemplate } from '../support/templates';

/**
 * A profile saved from one reading reads the same book with another template: its rules carry no
 * template, only field hints, which find the renamed fields of the other template.
 */

/** The test template with other keys and without the tier line's pattern, which the profile then supplies. */
function renamedTemplate(): StatblockTemplate {
  const template = adversaryTemplate();
  const keys: Record<string, string> = { tier: 'rank', type: 'kind', stress: 'strain', feats: 'abilities' };
  return {
    ...template,
    id: 'other-adversary-q1w2e3',
    fields: template.fields.map((field) => ({ ...field, key: keys[field.key] ?? field.key })),
    layout: {
      ...template.layout,
      blocks: template.layout.blocks.flatMap((block): TemplateBlock[] => {
        if (block.id === 'tierline') return [];
        if (block.type === 'stat' && block.field === 'stress') return [{ ...block, field: 'strain' }];
        if (block.type === 'entries') return [{ ...block, field: 'abilities' }];
        return [block];
      }),
    },
  };
}

/** A profile saved from the book's reading, with a pattern taught for its tier line and "stress" read into no field. */
const SAVED: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'invented-layout-a1b2c3',
  name: 'Invented layout',
  recognise: {
    fonts: ['Sans-Bold', 'Sans-BoldItalic', 'Sans-Light', 'Sans-LightItalic', 'Slab-BoldItalic'],
    labels: ['atk', 'difficulty', 'hp', 'motives tactics', 'stress', 'thresholds'],
    minScore: 0.75,
  },
  glyphs: [],
  variants: [
    {
      id: 'a',
      shape: 'block',
      start: 'Display-Bold|14|8c2220',
      signature: ['atk', 'difficulty', 'hp', 'motives tactics', 'stress', 'thresholds'],
      labels: [
        {
          label: 'stress',
          target: null,
        },
      ],
      slots: [
        {
          look: 'Slab-BoldItalic|0|bi',
          nth: 0,
          reader: {
            pattern: 'Tier {0} {1}',
            fields: [
              {
                label: 'tier',
                type: 'number',
              },
              {
                label: 'type',
                type: 'text',
              },
            ],
          },
        },
      ],
      entries: [],
      rareLabels: [],
      descriptionLook: 'Sans-LightItalic|0|i',
      entryLook: 'Sans-BoldItalic#0',
      rest: null,
      freeText: null,
      besideLabels: false,
      skipped: false,
    },
  ],
  fieldOrder: [
    {
      variant: 'a',
      labels: ['motives tactics', 'difficulty', 'thresholds', 'hp', 'stress', 'atk'],
    },
  ],
  meaningHints: [
    {
      label: 'hp',
      meaning: 'hit-points',
    },
  ],
  art: null,
};

describe('a saved profile read with another template', () => {
  it('validates', () => {
    expect(parseProfile(SAVED).problems).toEqual([]);
  });

  it('is recognised in the book, with its reasons, and reads it into the other template without teaching', () => {
    const profile = SAVED;
    const { book, detection } = adversaryBook();
    const reader = new BookReader(book.lines, detection);
    const other = renamedTemplate();
    reader.setTemplate(other);
    const derived = reader.derive(() => other.id);
    const before = reader.apply(derived)[0];
    expect(before?.fields.rank?.value).toBeUndefined();

    const result = matchProfiles([profile], factsFromDetection(book.lines, detection));
    expect(result.best?.profileId).toBe(profile.id);
    expect(result.best?.score).toBeGreaterThan(0.9);
    expect(result.best?.reasons.map((reason) => reason.sentence)).toContain('The book prints 100 % of the layout\'s labels in its order.');
    const best = result.best;
    if (!best) throw new Error('Not recognised.');

    const { mapping, applied } = applyProfile(derived, profile, best, (id) => reader.templatePartsOf(id));
    expect(applied.variants[0]?.rules).toBeGreaterThan(0);
    const first = reader.apply(mapping)[0];
    expect(first?.fields.rank?.value).toBe(1);
    expect(first?.fields.kind?.value).toBe('Skulk');
    expect(first?.fields.strain?.value).toBeUndefined();
    expect(first?.fields.abilities?.value).toHaveLength(2);
    expect(mapping.variants[0]?.labels.find((rule) => rule.label === 'stress')).toMatchObject({ field: null, source: 'profile' });
  });

  it('is not recognised in a book set in other fonts', () => {
    const profile = SAVED;
    const { book, detection } = adversaryBook();
    const facts = factsFromDetection(book.lines, detection);
    const result = matchProfiles([{ ...profile, recognise: { ...profile.recognise, fonts: ['Garamond~40', 'Futura~52'] } }], facts);
    expect(result.best).toBeNull();
    expect(result.all[0]?.reasons[0]?.sentence).toBe('0 of 2 fonts of this layout are in the book.');
  });
});
