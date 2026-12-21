import { describe, expect, it } from 'vitest';
import { allBuiltInTemplates } from '../../src/atlasModel/statblocks/library/builtInTemplates';
import { sameValue } from '../../src/scanJob/book/fieldChanges';
import { editorFor, jsonOrText, listedFields, numberOrText, pairRows, pairsValue, textOf, wordList } from '../../src/ui/scan/book/fieldValues';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { lackList, templateQuestion } from '../../src/ui/scan/book/templateQuestion';

describe('the keys a chosen template lacks, in the import options', () => {
  const templates = templatesFrom([]);
  const fit = (templateId: string, share: number, lacks: readonly [string, number][]): Parameters<typeof templateQuestion>[2][number] => ({
    templateId, has: [], unused: 0, share, lacks: lacks.map(([key, statblocks]) => ({ key, statblocks })),
  });

  it('ask about the keys the chosen template lacks, say nothing where it lacks none, and name the template another system\'s is laid out like', () => {
    const fits = [fit('builtin:5e-2024-monster', 0.9, [['lair_xp', 31]]), fit('builtin:cairn-creature', 0.4, [['ac', 40]])];
    expect(templateQuestion({ templateId: 'builtin:5e-2024-monster' }, templates, fits, {})).toEqual({ kind: 'lacks', lacking: [{ template: '5E (2024 rules)', lacks: [{ key: 'lair_xp', statblocks: 31 }] }] });
    expect(templateQuestion({ templateId: 'builtin:5e-2024-monster' }, templates, [fit('builtin:5e-2024-monster', 1, [])], {})).toBeNull();
    expect(templateQuestion({ templateId: null }, templates, fits, {})).toEqual({ kind: 'made', like: '5E (2024 rules)' });
    expect(templateQuestion({ templateId: null }, templates, [fit('builtin:cairn-creature', 0.4, [])], {})).toEqual({ kind: 'made', like: null });
    expect(templateQuestion({ templateId: 'a-template-since-deleted-x1y2z3' }, templates, [], {})).toEqual({ kind: 'made', like: null });
  });

  it('ask about every kind\'s template that lacks keys, the book\'s first, also where the book\'s lacks none', () => {
    const hazard = templates.find((template) => template.id === 'builtin:generic-hazard')!;
    const kind = (lacks: readonly [string, number][]) => ({ made: false, template: hazard, name: 'Hazard', lacks: lacks.map(([key, statblocks]) => ({ key, statblocks })) });
    const book = fit('builtin:5e-2024-monster', 0.9, [['lair_xp', 31]]);
    expect(templateQuestion({ templateId: 'builtin:5e-2024-monster' }, templates, [book], { [hazard.id]: kind([['trigger', 4]]) })).toEqual({
      kind: 'lacks',
      lacking: [{ template: '5E (2024 rules)', lacks: [{ key: 'lair_xp', statblocks: 31 }] }, { template: 'Hazard', lacks: [{ key: 'trigger', statblocks: 4 }] }],
    });
    expect(templateQuestion({ templateId: 'builtin:5e-2024-monster' }, templates, [fit('builtin:5e-2024-monster', 1, [])], { [hazard.id]: kind([['trigger', 4]]) })).toEqual({ kind: 'lacks', lacking: [{ template: 'Hazard', lacks: [{ key: 'trigger', statblocks: 4 }] }] });
    expect(templateQuestion({ templateId: 'builtin:5e-2024-monster' }, templates, [fit('builtin:5e-2024-monster', 1, [])], { [hazard.id]: kind([]) })).toBeNull();
  });

  it('name the keys most statblocks carry and count the rest', () => {
    expect(lackList([['a', 1], ['b', 5], ['c', 3], ['d', 2]].map(([key, statblocks]) => ({ key: String(key), statblocks: Number(statblocks) }))))
      .toBe('B (5 statblocks), C (3), D (2), and A (1)');
    expect(lackList([['a', 1], ['b', 5], ['c', 3], ['d', 2], ['e', 9]].map(([key, statblocks]) => ({ key: String(key), statblocks: Number(statblocks) }))))
      .toBe('E (9 statblocks), B (5), C (3), and 2 more');
    expect(lackList([{ key: 'gear', statblocks: 1 }])).toBe('Gear (1 statblock)');
  });
});

describe('a statblock\'s values in the strip', () => {
  const fiveE = allBuiltInTemplates().find((template) => template.id === 'builtin:5e-2024-monster')?.template.fields ?? [];

  it('list the template\'s fields in its order without the picture, then every other value', () => {
    const listed = listedFields(fiveE, { name: 'Aboleth', ac: 17, lair: 'A grotto' }, { name: 'Aboleth', ac: 16, crew_size: '' });
    const keys = listed.map((entry) => entry.key);
    expect(keys[0]).toBe('name');
    expect(keys).not.toContain('image');
    expect(keys.slice(-2)).toEqual(['lair', 'crew_size']);
    expect(listed.find((entry) => entry.key === 'ac')?.label).toBe(fiveE.find((field) => field.key === 'ac')?.label);
    expect(listed.find((entry) => entry.key === 'lair')).toMatchObject({ label: 'Lair', field: null });
  });

  it('take the editor their shape asks for, else their field\'s', () => {
    expect(editorFor('text', 17)).toBe('number');
    expect(editorFor('number', 'AC 13 plus your Wisdom modifier')).toBe('text');
    expect(editorFor('text', 'x'.repeat(200))).toBe('paragraphs');
    expect(editorFor(null, [10, null, 12])).toBe('scores');
    expect(editorFor(null, [{ name: 'Bite', desc: 'It bites.' }])).toBe('entries');
    expect(editorFor(null, [{ constitution: 6 }])).toBe('pairs');
    expect(editorFor(null, ['Common', 'Deep Speech'])).toBe('list');
    expect(editorFor(null, [{ level: [1, 2] }])).toBe('json');
    expect(editorFor('entries', undefined)).toBe('entries');
    expect(editorFor('scores', [null, null])).toBe('scores');
  });

  it('read a typed text as the value it stands for', () => {
    expect([numberOrText('17'), numberOrText(' -2 '), numberOrText('−1'), numberOrText(''), numberOrText('1d6')]).toEqual([17, -2, -1, null, '1d6']);
    expect(wordList('Common, Deep Speech,')).toEqual(['Common', 'Deep Speech']);
    expect([jsonOrText('[1,2]'), jsonOrText('{oops')]).toEqual([[1, 2], '{oops']);
    expect([textOf(['a', 'b']), textOf(null), textOf(3)]).toEqual(['a, b', '', '3']);
  });

  it('keep the shape of keys with values', () => {
    const rows = pairRows([{ constitution: 6 }, { wisdom: 3 }]);
    expect(rows).toEqual([{ key: 'constitution', value: 6 }, { key: 'wisdom', value: 3 }]);
    expect(pairsValue(rows, [])).toEqual([{ constitution: 6 }, { wisdom: 3 }]);
    expect(pairsValue(pairRows({ speed: 2 }), { speed: 2 })).toEqual({ speed: 2 });
  });

  it('count empty values as the same', () => {
    expect(sameValue(undefined, '')).toBe(true);
    expect(sameValue(null, [null, null])).toBe(true);
    expect(sameValue([1, 2], [1, 2])).toBe(true);
    expect(sameValue(17, '17')).toBe(false);
  });
});
