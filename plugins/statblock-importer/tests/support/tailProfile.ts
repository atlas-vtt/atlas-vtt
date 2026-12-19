import type { StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import { adversaryTemplate } from './templates';

/**
 * An invented layout whose line under the name ends in one more value after a separator (a kind, then a temper after
 * its last dash): the profile's slot says so. Every text is invented.
 */

export const TAIL_PROFILE: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'invented-tempers-a1b2c3',
  name: 'Invented tempers',
  recognise: { fonts: ['Sans-Bold', 'Sans-BoldItalic', 'Sans-Light', 'Sans-LightItalic', 'Slab-BoldItalic'], labels: ['atk', 'difficulty', 'hp', 'motives tactics', 'stress', 'thresholds'], minScore: 0.75 },
  glyphs: [],
  variants: [{
    id: 'a',
    shape: 'block',
    start: 'Display-Bold|14|8c2220',
    signature: ['atk', 'difficulty', 'hp', 'motives tactics', 'stress', 'thresholds'],
    labels: [],
    slots: [{ look: 'Slab-BoldItalic|0|bi', nth: 0, target: { label: 'type', type: 'text', meaning: 'creature-type' }, shape: 'title|digits|—', tail: { after: '—', target: { label: 'alignment', type: 'text' } } }],
    entries: [],
    rareLabels: [],
    descriptionLook: 'Sans-LightItalic|0|i',
    entryLook: 'Sans-BoldItalic#0',
    rest: null,
    freeText: null,
    besideLabels: false,
    skipped: false,
  }],
  fieldOrder: [{ variant: 'a', labels: ['motives tactics', 'difficulty', 'thresholds', 'hp', 'stress', 'atk'] }],
  meaningHints: [],
  art: null,
};

/** The test template without its tier line's pattern, with an alignment field where `alignment`, and its type where `type`. */
export function tailTemplate({ alignment, type }: { readonly alignment: boolean; readonly type: boolean }): StatblockTemplate {
  const base = adversaryTemplate();
  const fields = base.fields.filter((field) => type || field.key !== 'type');
  return {
    ...base,
    id: `tempers-${alignment ? 'a' : ''}${type ? 't' : ''}-q1w2e3`,
    fields: alignment ? [...fields, { key: 'alignment', label: 'Alignment', type: 'text' }] : fields,
    layout: { ...base.layout, blocks: base.layout.blocks.filter((block) => block.id !== 'tierline') },
  };
}
