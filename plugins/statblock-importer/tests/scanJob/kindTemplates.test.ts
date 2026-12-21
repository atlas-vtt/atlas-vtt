import { describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { kindTemplatesOf } from '../../src/scanJob/kindTemplates';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';

const HAZARD = 'builtin:generic-hazard';
const templates = templatesFrom([]);
const hazard = (name: string, fields: Record<string, string>, templateId: string | undefined = HAZARD): ReadStatblock => ({ id: name, page: 1, rect: [0, 0, 10, 10], fields: { name, ...fields }, doubts: [], ...(templateId ? { templateId } : {}) });
const book = [hazard('Goblin', {}, undefined), hazard('Spiked pit', { omen: 'A faint click' }), hazard('Rockfall', { omen: 'Dust' })];

describe('the templates of the kinds a book prints beside its main one', () => {
  it('copies a kind\'s template with the fields it lacks where the book\'s takes them, and names what it lacks either way', () => {
    const extended = kindTemplatesOf(book, templates, 'extended', 'x')[HAZARD];
    expect(extended?.made).toBe(true);
    expect(extended?.lacks).toEqual([{ key: 'omen', statblocks: 2 }]);
    expect(extended?.template.template.fields.some((field) => field.key === 'omen')).toBe(true);
    const plain = kindTemplatesOf(book, templates, 'with', 'x')[HAZARD];
    expect([plain?.made, plain?.template.id, plain?.lacks.length]).toEqual([false, HAZARD, 1]);
  });

  it('takes no fields into a kind\'s template where the book\'s is made from the book, and leaves out a kind whose template is gone', () => {
    expect(kindTemplatesOf(book, templates, 'new', 'x')[HAZARD]?.made).toBe(false);
    expect(kindTemplatesOf([hazard('Odd', {}, 'a-template-since-deleted')], templates, 'extended', 'x')).toEqual({});
  });

  it('names a copy apart from a template made for the book already', () => {
    const first = kindTemplatesOf(book, templates, 'extended', 'x')[HAZARD]!;
    const second = kindTemplatesOf(book, templates, 'extended', 'x', [first.template])[HAZARD]!;
    expect(second.template.name).not.toBe(first.template.name);
  });
});
