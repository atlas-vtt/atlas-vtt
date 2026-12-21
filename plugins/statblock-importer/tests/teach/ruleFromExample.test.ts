import { describe, expect, it } from 'vitest';
import { FIVE_E_2024_MONSTER } from '../../src/atlasModel/statblocks/presets/fiveE2024';
import type { BookMapping, VariantMapping } from '../../src/textReader/model/bookMapping';
import { layoutRead, readLayout, rulesReading } from '../../src/textReader/readLayout';
import { ruleFromExample } from '../../src/textReader/teach/ruleFromExample';
import { patternFromExample } from '../../src/textReader/template/examplePatterns';
import { adversaryBook } from '../support/adversaryBook';
import { adversaryTemplate } from '../support/templates';

/** Teaching a kind of statblock from one the user confirmed, on the invented bestiary. */

function only(mapping: BookMapping, change: (variant: VariantMapping) => VariantMapping): BookMapping {
  return { variants: mapping.variants.map(change) };
}

describe('teaching from one confirmed statblock', () => {
  it('builds a pattern from a confirmed line, never with numbers left in its text', () => {
    const fields = new Map(FIVE_E_2024_MONSTER.template.fields.map((field) => [field.key, field]));
    expect(patternFromExample('Large Aberration, Lawful Evil', { size: 'Large', type: 'Aberration', alignment: 'Lawful Evil' }, fields)).toBe('{size} {type}\\, {alignment}');
    expect(patternFromExample('1 (XP 200; PB +2)', { cr: '1' }, fields)).toBeNull();
  });

  it('reads the lines and labels the rules could not into every statblock of the kind', () => {
    const { reader, detection, templateId } = adversaryBook();
    const bare = only(reader.derive(() => templateId), (variant) => ({ ...variant, slots: [], rareLabels: [] }));
    const before = reader.apply(bare).find((result) => result.name === 'Reed Witch');
    expect(before?.fields.tier?.value).toBeUndefined();
    const variant = bare.variants[0];
    const record = detection.records[0];
    const reading = variant && record ? reader.readingsOf(variant)?.readings.find((entry) => entry.record === record.id) : undefined;
    const parts = reader.templatePartsOf(templateId);
    if (!variant || !reading || !parts) throw new Error('The invented bestiary has no first statblock.');
    const values = { name: 'Moss Lurker', tier: 1, type: 'Skulk', atk: '+1', attack: 'Claws', range: 'Melee', damage: '1d8+1 phy', hp: 4 };
    const taught = { variants: [ruleFromExample(variant, { reading, values }, parts)] };
    const after = reader.apply(taught).find((result) => result.name === 'Reed Witch');
    expect(after?.fields.tier?.value).toBe(2);
    expect(after?.fields.type?.value).toBe('Support');
    expect(after?.fields.attack?.value).toBe('Staff');
    expect(after?.fields.damage?.value).toBe('1d8+1 phy');
  });

  it('moves a label to the one field its confirmed value names, and leaves it where the example says nothing', () => {
    const { reader, detection, templateId } = adversaryBook();
    const unmapped = only(reader.derive(() => templateId), (variant) => ({ ...variant, labels: variant.labels.map((rule) => (rule.label === 'stress' ? { ...rule, field: null } : rule)) }));
    const variant = unmapped.variants[0];
    const record = detection.records[0];
    const reading = variant && record ? reader.readingsOf(variant)?.readings.find((entry) => entry.record === record.id) : undefined;
    const parts = reader.templatePartsOf(templateId);
    if (!variant || !reading || !parts) throw new Error('The invented bestiary has no first statblock.');
    const silent = { variants: [ruleFromExample(variant, { reading, values: { name: 'Moss Lurker' } }, parts)] };
    expect(reader.apply(silent).find((result) => result.name === 'Bog Warden')?.fields.stress?.value).toBeUndefined();
    const shown = { variants: [ruleFromExample(variant, { reading, values: { name: 'Moss Lurker', stress: 3 } }, parts)] };
    expect(reader.apply(shown).find((result) => result.name === 'Bog Warden')?.fields.stress?.value).toBe(5);
  });
});

describe('a Book no profile knows', () => {
  const { book } = adversaryBook();
  const templates = [{ json: adversaryTemplate() }];

  it('is read by the rules alone into every statblock', () => {
    const read = layoutRead(rulesReading(book.lines, templates));
    expect(readLayout(book.lines, [], templates)).toEqual(read);
    expect(read.template).toBe(adversaryTemplate().id);
    expect(read.statblocks.map((statblock) => statblock.fields.name)).toEqual(['Moss Lurker', 'Reed Witch', 'Ash Hound', 'Salt Giant', 'Glass Moth', 'Bog Warden']);
    expect(read.statblocks[1]?.fields.hp).toBe(5);
  });
});
