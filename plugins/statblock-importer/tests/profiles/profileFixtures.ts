import { PROFILE_FORMAT, PROFILE_VERSION, type ProfileVariant, type ReadingProfile } from '../../src/profiles/profileTypes';

/** A small, valid reading profile for the profile tests; every word invented or a label word. */

export function variantFixture(over: Partial<ProfileVariant> = {}): ProfileVariant {
  return {
    id: 'a',
    shape: 'block',
    start: 'Display-Bold~50|14|8c2220',
    signature: ['difficulty', 'hp', 'stress'],
    labels: [{ label: 'stress', target: null }],
    slots: [{ look: 'Slab-BoldItalic|0|bi', nth: 0, reader: { pattern: 'Tier {0} {1}', fields: [{ label: 'tier', type: 'number' }, { label: 'type', type: 'text' }] } }],
    entries: [{ head: 'features', target: { label: 'features', type: 'entries' } }],
    rareLabels: [],
    descriptionLook: 'Sans-LightItalic|0|i',
    entryLook: null,
    rest: null,
    freeText: null,
    besideLabels: false,
    skipped: false,
    ...over,
  };
}

export function profileFixture(over: Partial<ReadingProfile> = {}): ReadingProfile {
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    id: 'moss-layout-k7m2qa',
    name: 'Moss layout',
    recognise: { fonts: ['Display-Bold~50', 'Sans-Bold'], labels: ['difficulty', 'hp', 'stress'], minScore: 0.75 },
    glyphs: [{ font: 'Slab-BoldItalic', code: 0xe541, text: '1' }],
    variants: [variantFixture()],
    fieldOrder: [{ variant: 'a', labels: ['difficulty', 'hp', 'stress'] }],
    meaningHints: [{ label: 'hp', meaning: 'hit-points' }],
    art: { placements: ['above'], tolerance: 24 },
    ...over,
  };
}
