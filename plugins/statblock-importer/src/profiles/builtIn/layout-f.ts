// SPDX-License-Identifier: AGPL-3.0-only
import type { ReadingProfile } from '../profileTypes';

/**
 * A known layout (plan §4.4): fonts, label words in book order, looks and the rules of one layout's
 * statblocks, made from a reading of the corpus after one seed per kind. Layout facts only, never
 * the book's text. Made by `tests/corpus/profiles.corpus.test.ts`; review before committing.
 */
export const LAYOUT_F: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'builtin:layout-f',
  name: 'Known layout F',
  recognise: {
    fonts: ['Alverata-Bold', 'TheAntiquaB-W5Plain', 'TheAntiquaB-W7Bold'],
    labels: ['ac', 'att', 'hp', 'level', 'morale', 'saves', 'speed', 'xp', 'speech'],
    minScore: 0.75,
  },
  glyphs: [],
  variants: [
    {
      id: 'a',
      shape: 'block',
      start: 'TheAntiquaB-W9Black|10|d2232a',
      signature: ['ac', 'att', 'hp', 'level', 'morale', 'saves', 'speed', 'xp'],
      labels: [],
      slots: [
        {
          look: 'Alverata-Bold|6566434|b',
          nth: 0,
          target: { label: 'kind', type: 'text', meaning: 'creature-type' },
          shape: 'title|words|—',
          tail: { after: '—', target: { label: 'alignment', type: 'text' } },
        },
      ],
      entries: [{ head: null, target: { label: 'traits', type: 'entries' } }],
      rareLabels: [],
      descriptionLook: 'TheAntiquaB-W5Plain|0|',
      entryLook: 'TheAntiquaB-W7Bold#0',
      rest: null,
      freeText: null,
      besideLabels: false,
      skipped: false,
    },
    {
      id: 'b',
      shape: 'block',
      start: 'Alverata-Bold|19|dd6d54',
      signature: ['ac', 'hp', 'level', 'morale', 'saves', 'speech', 'speed', 'xp'],
      labels: [],
      slots: [],
      entries: [{ head: 'combat stats', target: { label: 'traits', type: 'entries' } }],
      rareLabels: [],
      descriptionLook: 'TheAntiquaB-W5Plain|0|',
      entryLook: null,
      rest: null,
      freeText: null,
      besideLabels: false,
      skipped: false,
    },
  ],
  fieldOrder: [
    {
      variant: 'a',
      labels: ['level', 'speech', 'ac', 'hp', 'possessions', 'saves', 'att', 'speed', 'morale', 'xp'],
    },
    { variant: 'b', labels: ['speech', 'level', 'ac', 'hp', 'saves', 'speed', 'morale', 'xp'] },
  ],
  meaningHints: [
    { label: 'level', meaning: 'rating' },
    { label: 'ac', meaning: 'armor' },
    { label: 'hp', meaning: 'hit-points' },
  ],
  art: null,
};
