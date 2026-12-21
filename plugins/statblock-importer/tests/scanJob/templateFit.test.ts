import { describe, expect, it } from 'vitest';
import { parseTemplate } from '../../src/atlasModel/statblocks/format/parseTemplate';
import { collectBlockIds, flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import { templateFor } from '../../src/scanJob/scanCreate';
import { extendedTemplate, fieldFor, fieldTypeOf, freshTemplate, templateFileText, valuesOf } from '../../src/scanJob/templateDraft';
import { CLOSE_SHARE, fitTemplate, keyCounts, rankTemplates, suggestedTemplate, type FitTemplate } from '../../src/scanJob/templateFit';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { ofBookTemplate } from '../../src/scanJob/scanJobTypes';
import { parseKeptReading } from '../../src/scanJob/reading/keptReading';
import { OLD_B, OLD_READING_B } from '../store/oldInstallFiles';
import { fiveE, statblock } from './scanFixtures';

const FIVE_E = 'builtin:5e-2024-monster';
const builtIns = templatesFrom([]);
const fiveETemplate = builtIns.find((template) => template.id === FIVE_E) as FitTemplate;

/** A source of "random" numbers that walks through the digits, so ids are the same every run. */
function steps(): () => number {
  let at = 0;
  return () => ((at++ * 7) % 36) / 36;
}

describe('the keys statblocks carry', () => {
  it('are counted without empty values, in the order the statblocks hold them', () => {
    const counts = keyCounts([
      statblock(0, { name: 'A', ac: 12, speed: '', traits: [] }),
      statblock(1, { name: 'B', size: 'Small', ac: 13, cr: '1/4' }),
      statblock(2, { name: 'C', ac: 9, statblock: true, layout: 'x' }),
    ]);
    expect(counts).toEqual([{ key: 'name', statblocks: 3 }, { key: 'size', statblocks: 1 }, { key: 'ac', statblocks: 3 }, { key: 'cr', statblocks: 1 }]);
  });
});

describe('the fit of a template', () => {
  it('fits when every key has its field', () => {
    const statblocks = Array.from({ length: 502 }, (_, index) => fiveE(index, `Creature ${index}`));
    const fits = rankTemplates(keyCounts(statblocks), builtIns, FIVE_E);
    expect(suggestedTemplate(fits)).toBe(FIVE_E);
    expect(fits.find((fit) => fit.templateId === FIVE_E)).toMatchObject({ share: 1, lacks: [] });
  });

  it('is close when a template lacks a few keys, and says how many statblocks carry each', () => {
    const statblocks = Array.from({ length: 100 }, (_, index) => fiveE(index, `Creature ${index}`, {
      ...(index < 31 ? { lair_xp: 2300 } : {}),
      ...(index < 12 ? { habitat: 'Underdark' } : {}),
    }));
    const fit = fitTemplate(keyCounts(statblocks), fiveETemplate);
    expect(fit.lacks).toEqual([{ key: 'lair_xp', statblocks: 31 }, { key: 'habitat', statblocks: 12 }]);
    expect(fit.share).toBeGreaterThan(CLOSE_SHARE);
    expect(fit.share).toBeLessThan(1);
    expect(suggestedTemplate(rankTemplates(keyCounts(statblocks), builtIns, FIVE_E))).toBe(FIVE_E);
  });

  it('asks for a new template when nothing holds enough', () => {
    const statblocks = Array.from({ length: 20 }, (_, index) => statblock(index, { name: `Thing ${index}`, hull: 4, crew: '2d6', cargo: ['ore'], drives: [{ name: 'Jump', desc: 'Leaves.' }] }));
    const fits = rankTemplates(keyCounts(statblocks), builtIns, FIVE_E);
    expect(fits[0]?.share ?? 1).toBeLessThan(CLOSE_SHARE);
    expect(suggestedTemplate(fits)).toBeNull();
  });

  it('reads a field\'s former keys, and prefers a template of the vault to an equal built-in the reader does not write for', () => {
    const own = JSON.stringify({ ...fiveETemplate.raw, id: 'my-monsters-abc123', fields: [...fiveETemplate.template.fields, { key: 'lair', label: 'Lair', type: 'number', formerKeys: ['lair_xp'] }] });
    const templates = templatesFrom([{ path: 'atlas-vtt/statblock-templates/My monsters.atlastemplate', name: 'My monsters', text: own }]);
    const statblocks = [fiveE(0, 'A', { lair_xp: 100 }), fiveE(1, 'B')];
    const fits = rankTemplates(keyCounts(statblocks), templates, FIVE_E);
    expect(fits[0]).toMatchObject({ templateId: 'my-monsters-abc123', share: 1, lacks: [] });
    const equal = templatesFrom([{ path: 'Copy.atlastemplate', name: 'Copy', text: JSON.stringify({ ...fiveETemplate.raw, id: 'copy-abc123' }) }]);
    expect(rankTemplates(keyCounts([fiveE(0, 'A')]), equal, 'builtin:5e-2014-monster')[0]?.templateId).toBe('copy-abc123');
  });

  it('prefers the template the reader writes for to a vault template that holds the statblocks as well', () => {
    // a template made for another book before made templates drew the ability table: the same keys, the scores in a plain row
    const plainRow = (blocks: readonly unknown[]): unknown[] => blocks.map((block) => (typeof block === 'object' && block !== null && 'type' in block && block.type === 'scores' ? { id: 'f5dcwje0', type: 'scores', field: 'stats', orientation: 'row' } : block));
    const layout = fiveETemplate.template.layout;
    const otherBook = JSON.stringify({ ...fiveETemplate.raw, id: 'other-book-5q0fqc', layout: { ...layout, blocks: plainRow(layout.blocks) } });
    const templates = templatesFrom([{ path: 'atlas-vtt/statblock-templates/Other book.atlastemplate', name: 'Other book', text: otherBook }]);
    const statblocks = [fiveE(0, 'A'), fiveE(1, 'B')];
    const fits = rankTemplates(keyCounts(statblocks), templates, FIVE_E);
    expect(fits.slice(0, 2).map((fit) => [fit.templateId, fit.share])).toEqual([[FIVE_E, 1], ['other-book-5q0fqc', 1]]);
    expect(suggestedTemplate(fits)).toBe(FIVE_E);
    const input = { statblocks, templates, fits, templateId: suggestedTemplate(fits), fileName: 'Deep Dwellers.pdf', unnamed: 'Unnamed statblock' };
    expect(templateFor({ ...input, mode: 'with' })).toMatchObject({ made: false, template: { id: FIVE_E } });
    // a new template is laid out like the reader's own too, its table with the modifiers and saves
    const fresh = templateFor({ ...input, templateId: null, mode: 'new' }).template.template;
    expect(fresh.derivedFrom?.templateId).toBe(FIVE_E);
    expect(flattenReadingOrder(fresh.layout.blocks).find((block) => block.type === 'scores')).toMatchObject({ orientation: 'table', columns: [{ label: 'Mod' }, { label: 'Save', field: 'saves' }] });
  });

  it('prefers the reader\'s template, for a text reading kept before its template was named, to an equal vault template', () => {
    const kept = parseKeptReading(JSON.stringify(OLD_READING_B), OLD_B);
    if (!kept) throw new Error('The old reading did not parse.');
    const copy = templatesFrom([{ path: 'atlas-vtt/statblock-templates/Copy.atlastemplate', name: 'Copy', text: JSON.stringify({ ...fiveETemplate.raw, id: 'copy-abc123' }) }]);
    const fits = rankTemplates(keyCounts(ofBookTemplate(kept.statblocks)), copy, kept.template);
    expect(fits.find((fit) => fit.templateId === 'copy-abc123')?.share).toBe(1);
    expect(fits[0]).toMatchObject({ templateId: FIVE_E, share: 1 });
  });
});

describe('the vault\'s templates', () => {
  it('are the built-ins and every file that is a template; the lower path holds a contested id', () => {
    const text = JSON.stringify({ format: 'atlas-statblock-template', version: 1, id: 'ships-k7m2qa', fields: [{ key: 'name', label: 'Name', type: 'text' }], layout: { maxColumns: 2, blocks: [] } });
    const templates = templatesFrom([
      { path: 'b/Ships.atlastemplate', name: 'Ships', text },
      { path: 'a/Boats.atlastemplate', name: 'Boats', text },
      { path: 'Broken.atlastemplate', name: 'Broken', text: '{ not json' },
      { path: 'Reserved.atlastemplate', name: 'Reserved', text: JSON.stringify({ ...fiveETemplate.raw }) },
    ]);
    expect(templates.filter((template) => !template.builtIn).map((template) => template.name)).toEqual(['Boats']);
    expect(templates.filter((template) => template.builtIn).length).toBe(builtIns.length);
  });
});

describe('fields typed from values', () => {
  it('take the type most values have', () => {
    expect(fieldTypeOf([12, 13, 9])).toBe('number');
    expect(fieldTypeOf([17, 16, '13 plus a modifier', 15, 14])).toBe('number');
    expect(fieldTypeOf(['Darkvision 60 ft.'])).toBe('text');
    expect(fieldTypeOf(['short', `${'long '.repeat(60)}`])).toBe('markdown');
    expect(fieldTypeOf([[21, 9, 15, 18, 15, 18], [10, null, 10, 10, 10, 10]])).toBe('scores');
    expect(fieldTypeOf([[{ name: 'Bite', desc: 'It bites.' }]])).toBe('entries');
    expect(fieldTypeOf([[{ wisdom: 5 }], { stealth: 4 }])).toBe('pairs');
    expect(fieldTypeOf([['ore', 'grain']])).toBe('list');
    expect(fieldTypeOf([12, 'twelve'])).toBe('text');
    expect(fieldTypeOf([])).toBe('text');
  });

  it('label a field from its key and give scores their slots', () => {
    expect(fieldFor('lair_xp', [2300])).toEqual({ key: 'lair_xp', label: 'Lair xp', type: 'number' });
    // Six scores under `stats` take the slots Atlas's own templates give that key.
    const scores = fieldFor('stats', [[21, 9, 15, 18, 15, 18]]);
    expect(scores.type).toBe('scores');
    expect(scores.slots?.map((slot) => slot.toLowerCase())).toEqual(['str', 'dex', 'con', 'int', 'wis', 'cha']);
    expect(fieldFor('gauges', [[1, 2, 3]])).toMatchObject({ type: 'scores', slots: ['1', '2', '3'] });
  });
});

describe('a template made for a book', () => {
  const statblocks = [fiveE(0, 'A', { lair_xp: 2300, habitat: 'Underdark', lair_actions: [{ name: 'Slime', desc: 'It spreads.' }] }), fiveE(1, 'B')];
  const lacks = fitTemplate(keyCounts(statblocks), fiveETemplate).lacks;
  const added = lacks.map((count) => fieldFor(count.key, valuesOf(statblocks, count.key)));

  it('copies a template with a field and a block for each missing key, and Atlas reads the copy', () => {
    const copy = extendedTemplate(fiveETemplate, '5E (2024 rules) 2', added, steps());
    const parsed = parseTemplate(templateFileText(copy));
    expect(parsed.status).toBe('ok');
    expect(parsed.problems).toEqual([]);
    const template = parsed.template;
    if (!template) throw new Error('The copy did not parse.');
    expect(template.id).toMatch(/^5e-2024-rules-2-[a-z0-9]{6}$/);
    expect(template.derivedFrom).toEqual({ templateId: FIVE_E, revision: fiveETemplate.revision });
    expect(template.source).toEqual(fiveETemplate.template.source);
    expect(template.fields.slice(0, fiveETemplate.template.fields.length)).toEqual(fiveETemplate.template.fields);
    expect(template.fields.slice(-3).map((field) => [field.key, field.type])).toEqual([['lair_xp', 'number'], ['habitat', 'text'], ['lair_actions', 'entries']]);
    const blocks = flattenReadingOrder(template.layout.blocks);
    expect(blocks.slice(-3).map((block) => block.type)).toEqual(['stat', 'stat', 'entries']);
    expect(collectBlockIds(template.layout.blocks).size).toBe(collectBlockIds(fiveETemplate.template.layout.blocks).size + 3);
    // The built-in itself is untouched.
    expect(fiveETemplate.template.fields.some((field) => field.key === 'habitat')).toBe(false);
    expect(fitTemplate(keyCounts(statblocks), { ...fiveETemplate, id: template.id, template }).lacks).toEqual([]);
  });

  it('keeps what a vault template\'s file holds that this version does not read', () => {
    const raw = { ...fiveETemplate.raw, id: 'mine-abc123', futureThing: { kept: true } };
    const [mine] = templatesFrom([{ path: 'Mine.atlastemplate', name: 'Mine', text: JSON.stringify(raw) }]).filter((template) => !template.builtIn);
    if (!mine) throw new Error('The template was not read.');
    const copy = extendedTemplate(mine, 'Mine 2', added, steps());
    expect(copy.futureThing).toEqual({ kept: true });
    expect(copy.derivedFrom).toEqual({ templateId: 'mine-abc123' });
    expect(parseTemplate(copy).status).toBe('ok');
  });

  it('makes a new template with a field per key found, typed from the values', () => {
    const ships = [statblock(0, { name: 'Sloop', hull: 4, crew: '2d6', cargo: ['ore'], gauges: [1, 2, 3], drives: [{ name: 'Jump', desc: 'Leaves.' }], bonuses: { speed: 2 } })];
    const fields = keyCounts(ships).map((count) => fieldFor(count.key, valuesOf(ships, count.key)));
    const template = freshTemplate('Star Ships', fields, steps());
    const parsed = parseTemplate(templateFileText(template));
    expect(parsed.status).toBe('ok');
    expect(parsed.problems).toEqual([]);
    expect(parsed.template?.id).toMatch(/^star-ships-[a-z0-9]{6}$/);
    expect(parsed.template?.fields.map((field) => [field.key, field.type])).toEqual([
      ['name', 'text'], ['image', 'image'], ['hull', 'number'], ['crew', 'text'], ['cargo', 'list'], ['gauges', 'scores'], ['drives', 'entries'], ['bonuses', 'pairs'],
    ]);
    const shown = flattenReadingOrder(parsed.template?.layout.blocks ?? []).map((block) => block.type);
    expect(shown).toEqual(['row', 'section', 'title', 'image', 'divider', 'stat', 'stat', 'tags', 'scores', 'entries', 'pairs']);
  });

  it('draws a new template’s scores as Atlas’s own templates draw them, with their modifiers and saves', () => {
    const beasts = [statblock(0, { name: 'Marsh Hound', stats: [14, 19, 16, 18, 11, 17], saves: [{ dexterity: 7 }], skillsaves: [{ stealth: 7 }] })];
    const fields = keyCounts(beasts).map((count) => fieldFor(count.key, valuesOf(beasts, count.key)));
    const parsed = parseTemplate(templateFileText(freshTemplate('Marsh Book', fields, steps())));
    expect(parsed.problems).toEqual([]);
    const blocks = flattenReadingOrder(parsed.template?.layout.blocks ?? []);
    const scores = blocks.find((block) => block.type === 'scores');
    expect(scores).toMatchObject({ field: 'stats', orientation: 'table', columns: [{ label: 'Mod' }, { label: 'Save', field: 'saves' }] });
    // The saves stand in the table; the skills, which no table shows, keep a line of their own.
    expect(blocks.filter((block) => block.type === 'pairs').map((block) => block.field)).toEqual(['skillsaves']);
    // Without a field of saves the column still stands, worked out from the score.
    const bare = fields.filter((field) => field.key !== 'saves');
    const plain = flattenReadingOrder(freshTemplate('Marsh Book', bare, steps()).layout.blocks).find((block) => block.type === 'scores');
    expect(plain).toMatchObject({ columns: [{ label: 'Mod' }, { label: 'Save' }] });
    expect(plain && 'columns' in plain ? plain.columns?.every((column) => column.field === undefined) : false).toBe(true);
  });

  it('puts a value the template lacks where the statblocks hold it', () => {
    const book = [statblock(0, {
      name: 'A', ac: 17, speed: '30 ft.', habitat: 'Underdark', stats: [21, 9, 15, 18, 15, 18], cr: '10', lair_xp: 2300,
      actions: [{ name: 'Bite', desc: 'It bites.' }], lair_actions: [{ name: 'Slime', desc: 'It spreads.' }],
    })];
    const counts = keyCounts(book);
    const fields = fitTemplate(counts, fiveETemplate).lacks.map((count) => fieldFor(count.key, valuesOf(book, count.key)));
    const copy = extendedTemplate(fiveETemplate, 'Deep Dwellers', fields, steps(), counts.map((count) => count.key));
    const parsed = parseTemplate(copy);
    expect(parsed.problems).toEqual([]);
    const shown = (parsed.template?.layout.blocks ?? []).map((block) => ('field' in block ? block.field : block.type));
    expect(shown.slice(shown.indexOf('speed'), shown.indexOf('speed') + 3)).toEqual(['speed', 'habitat', 'stats']);
    expect(shown.slice(shown.indexOf('cr'), shown.indexOf('cr') + 2)).toEqual(['cr', 'lair_xp']);
    expect(shown.slice(shown.indexOf('actions'), shown.indexOf('actions') + 2)).toEqual(['actions', 'lair_actions']);
  });

  it('picks the template each way of creating asks for', () => {
    const fits = rankTemplates(keyCounts(statblocks), builtIns, FIVE_E);
    const input = { statblocks, templates: builtIns, fits, templateId: FIVE_E, fileName: 'Deep Dwellers.pdf', unnamed: 'Unnamed statblock' };
    expect(templateFor({ ...input, mode: 'with' })).toMatchObject({ made: false, template: { id: FIVE_E } });
    const extended = templateFor({ ...input, mode: 'extended' });
    expect(extended.made).toBe(true);
    expect(extended.template.name).toBe('5E (2024 rules) 2');
    expect(extended.template.template.fields.map((field) => field.key)).toEqual(expect.arrayContaining(['habitat', 'lair_xp', 'lair_actions']));
    const fresh = templateFor({ ...input, mode: 'new' });
    expect(fresh).toMatchObject({ made: true, template: { name: 'Deep Dwellers', builtIn: false } });
    expect(fitTemplate(keyCounts(statblocks), fresh.template).lacks).toEqual([]);
    // It is laid out like the template that holds the statblocks best: the book's own lines, not one per key.
    expect(fresh.template.template.derivedFrom?.templateId).toBe(FIVE_E);
    const lines = flattenReadingOrder(fresh.template.template.layout.blocks);
    expect(lines.find((block) => block.type === 'line')).toMatchObject({ fields: ['size', 'type', 'subtype', 'alignment'] });
    expect(lines.find((block) => block.type === 'stat' && block.field === 'initiative')).toMatchObject({ pattern: '{initiative|signed} ({=initiative + 10})' });
    expect(lines.find((block) => block.type === 'scores')).toMatchObject({ orientation: 'table', columns: [{ label: 'Mod' }, { label: 'Save', field: 'saves' }] });
    // Without a chosen template a new one is made, whatever was asked.
    expect(templateFor({ ...input, templateId: null, mode: 'with' }).made).toBe(true);
  });
});
