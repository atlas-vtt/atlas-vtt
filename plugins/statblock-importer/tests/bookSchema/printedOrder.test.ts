import { describe, expect, it } from 'vitest';
import type { StatblockTemplate, TemplateBlock } from '../../src/atlasModel/statblocks/model/templateTypes';
import { bookTemplates, type BookTemplates } from '../../src/bookSchema/bookTemplates';
import { commonOrder, keptInOrder } from '../../src/bookSchema/commonOrder';
import type { ItemKind, SchemaBlock, SchemaItem } from '../../src/bookSchema/schemaTypes';
import { tokensOf } from '../../src/bookSchema/tokenValues';

/** A statblock as it was read, in short: `Label: value`, `# HEADING`, `* Name: text` for an entry, anything else a line of text. */
function read(name: string, ...lines: readonly string[]): SchemaBlock {
  const item = (kind: ItemKind, property: string, label: string | null, value: string, heading: string | null = null): SchemaItem => ({ kind, property, label, value, parts: [], heading, doubt: null, places: [] });
  let [anchor, nth, heading] = ['name', 0, null as string | null];
  const items = lines.map((line): SchemaItem => {
    const [, mark = '', label = '', value = ''] = /^(\* )?([^:]+): ?(.*)$/.exec(line) ?? [];
    if (line.startsWith('# ')) {
      heading = line.slice(2);
      [anchor, nth] = [`heading:${heading.toLowerCase()}`, 0];
      return item('heading', anchor, null, heading);
    }
    if (mark) return item('entry', `entries:${heading?.toLowerCase() ?? ''}`, label, value, heading);
    if (!label) return item('text', `text:${anchor}:${nth++}`, null, line, heading);
    [anchor, nth] = [`label:${label.toLowerCase()}`, 0];
    return item('value', anchor, label, value, heading);
  });
  return { items: [item('name', 'name', null, name), ...items] };
}

const written = (...blocks: readonly SchemaBlock[]): BookTemplates => bookTemplates('Book', blocks, {}, () => 0.5);

/** The sheet's words from top to bottom, one line for each block that shows. */
function sheet({ templates, statblocks }: BookTemplates, at: number): string[] {
  const own = statblocks[at];
  const template = templates[own?.template ?? 0] as StatblockTemplate;
  const valueOf = (key: string): unknown => own?.fields[key];
  const linesOf = (block: TemplateBlock): string[] => {
    if (block.showWhen && valueOf(block.showWhen.field) === undefined) return [];
    if (block.type === 'heading') return [block.text];
    if (!('field' in block) || block.field === undefined || valueOf(block.field) === undefined) return [];
    const label = template.fields.find((field) => field.key === block.field)?.label ?? '';
    const value = valueOf(block.field);
    if (block.type === 'entries') return [...(block.heading ? [block.heading] : []), ...(value as { name?: string; desc: string }[]).map((entry) => `${entry.name ?? ''} ${entry.desc}`.trim())];
    if (block.type === 'text') return [...(block.heading ? [block.heading] : []), ...String(value).split('\n')];
    if (block.type === 'pairs') return [`${label} ${(value as Record<string, number>[]).flatMap((pair) => Object.entries(pair).map(([name, number]) => `${name} ${number}`)).join(', ')}`];
    return [`${label} ${String(value)}`];
  };
  return template.layout.blocks.flatMap(linesOf);
}

describe('the order of a kind', () => {
  it('is the one most statblocks print, whichever comes first', () => {
    const rows = [['b', 'a', 'c'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd']];
    expect(commonOrder(rows)).toEqual(['a', 'b', 'c', 'd']);
    expect(commonOrder([...rows].reverse())).toEqual(['a', 'b', 'c', 'd']);
  });

  it('leaves out what weighs least where a statblock prints another order', () => {
    const order = new Map([['a', 0], ['b', 1], ['c', 2]]);
    expect([...keptInOrder([{ id: 'c', weight: 5 }, { id: 'a', weight: 1 }, null, { id: 'b', weight: 1 }], order)]).toEqual([0]);
    expect([...keptInOrder([{ id: 'c', weight: 1 }, { id: 'a', weight: 1 }, null, { id: 'b', weight: 1 }], order)].sort()).toEqual([1, 3]);
  });
});

describe('a written statblock', () => {
  const usual = (name: string): SchemaBlock => read(name, 'Armour: 12', 'Speed: 30', '# ACTIONS', '* Bite: 1d6', 'Loot: none');

  it('reads as its page does where it prints something the others do not', () => {
    const odd = read('Odd', 'Armour: 14', 'Curse: cold hands', 'a line of its own', 'Speed: 20', '# LAIR', '* Mist: rises', '# ACTIONS', '* Claw: 1d8', 'Loot: gold');
    const book = written(usual('A'), usual('B'), usual('C'), odd, usual('D'));
    expect(book.templates).toHaveLength(1);
    expect(sheet(book, 3)).toEqual(['Armour 14', 'Curse cold hands', 'a line of its own', 'Speed 20', 'LAIR', 'Mist rises', 'ACTIONS', 'Claw 1d8', 'Loot gold']);
    expect(sheet(book, 0)).toEqual(['Armour 12', 'Speed 30', 'ACTIONS', 'Bite 1d6', 'Loot none']);
  });

  it('keeps a value that stands elsewhere than in the others where it was read', () => {
    const moved = read('Moved', 'Loot: a ring', 'Armour: 12', 'Speed: 30', '# ACTIONS', '* Bite: 1d6');
    const book = written(usual('A'), usual('B'), usual('C'), moved);
    expect(sheet(book, 3)).toEqual(['Loot a ring', 'Armour 12', 'Speed 30', 'ACTIONS', 'Bite 1d6']);
  });

  it('shows a heading only over what stands under it', () => {
    const [plain, headed] = [read('Plain', 'Armour: 1', 'Speed: 2'), (name: string) => read(name, 'Armour: 1', 'Speed: 2', '# SKILLS', 'Climb: 4')];
    const book = written(plain, headed('B'), headed('C'), headed('D'), headed('E'));
    expect(sheet(book, 0)).toEqual(['Armour 1', 'Speed 2']);
    expect(sheet(book, 1)).toEqual(['Armour 1', 'Speed 2', 'SKILLS', 'Climb 4']);
  });

  it('shows a label with nothing behind it', () => {
    expect(sheet(written(read('Ship', 'Mass: 6', 'SPECIFICATIONS:', 'Crew: 2')), 0)).toEqual(['Mass 6', 'SPECIFICATIONS', 'Crew 2']);
  });

  it('shows no line for an ornament', () => {
    expect(sheet(written(read('A', 'Armour: 3', '\u25c6 \ufffd', 'Speed: 4')), 0)).toEqual(['Armour 3', 'Speed 4']);
  });

  it('keeps the lines of a text apart, none of them a list to Markdown', () => {
    const { templates, statblocks } = written(read('Page', 'Armour: 3', 'first line', '1. second line', '- third line'));
    expect(statblocks[0]?.fields.after_armour).toBe('first line\n1\\. second line\n\\- third line');
    expect(templates[0]?.fields.find((field) => field.key === 'after_armour')?.type).toBe('markdown');
  });
});

describe('a name in a list', () => {
  const fieldsOf = (book: BookTemplates, at: number): Record<string, unknown> => ({ ...book.statblocks[at]?.fields });

  it('is a value under its label where the others print it too, or a number is all it says', () => {
    const one = (name: string, armour: string): SchemaBlock => read(name, '# STATS', '* Body: 18 (+4)', `* Hide: ${armour}`, '# TRAITS', '* Keen nose: It smells a trail three days old. It never loses it.');
    const book = written(one('A', 'thick fur'), one('B', 'bare skin'), one('C', 'scales'));
    expect(fieldsOf(book, 1)).toMatchObject({ body: '18 (+4)', hide: 'bare skin', traits: [{ name: 'Keen nose', desc: 'It smells a trail three days old. It never loses it.' }] });
    expect(sheet(book, 0)).toEqual(['STATS', 'Body 18 (+4)', 'Hide thick fur', 'TRAITS', 'Keen nose It smells a trail three days old. It never loses it.']);
  });

  it('stays in its list between the longer lines of an entry', () => {
    const [statblock] = written(read('A', '# ACTIONS', '* Range: five feet, one creature that can hear it', '* Hit: 13', '* Damage: 4 and the target falls down where it stands')).statblocks;
    expect(statblock?.fields.actions).toHaveLength(3);
  });
});

describe('the blocks of the sheet', () => {
  it('that hardly any statblock fills show only where one does', () => {
    const usual = (name: string): SchemaBlock => read(name, 'Armour: 12', 'Speed: 30');
    const { templates } = written(usual('A'), usual('B'), usual('C'), read('D', 'Armour: 12', 'Curse: cold', 'Speed: 30'), read('E', 'Armour: 12', 'Curse: slow', 'Speed: 30'), usual('F'));
    const shown = templates[0]?.layout.blocks.flatMap((block) => ('field' in block && block.field !== undefined ? [[block.field, block.showWhen?.field]] : []));
    expect(shown).toEqual([['ac', undefined], ['curse', 'curse'], ['speed', undefined]]);
  });

  it('hold a number without the stop that ends its sentence', () => {
    expect(written(read('A', 'Armour: 13.', 'Attack: +2.', 'Damage: 2d6+1.', 'Reach: 5 ft.')).statblocks[0]?.fields).toMatchObject({ ac: 13, attack: '+2', damage: '2d6+1', reach: '5 ft.' });
  });
});

describe('a table of scores', () => {
  const scored = (name: string, ...values: readonly string[]): SchemaBlock => ({
    items: read(name, ...['STR', 'DEX', 'CON', 'INT'].map((label, at) => `${label}: ${values[at] ?? ''}`)).items.map((item) => (item.kind === 'value' ? { ...item, table: 'str dex con int' } : item)),
  });
  /** All a statblock's fields say, whatever holds it. */
  const said = (book: BookTemplates, at: number): string => JSON.stringify(book.statblocks[at]?.fields);

  it('loses no cell that is more than a number, or written with a nought before it', () => {
    const book = written(scored('A', '12', '9', '14', '8'), scored('B', '12', '07', '14', '8'), scored('C', '10', '11', '-', '8'));
    expect(said(book, 1)).toContain('07');
    expect(sheet(book, 2)).toContain('CON -');
  });

  it('is not read into a table of another statblock where a cell does not fit it', () => {
    const odd = read('B', 'STR: 3 (', 'DEX: 11', 'CON: 2', 'INT: 8');
    expect(said(written(scored('A', '12', '9', '14', '8'), odd), 1)).toContain('3 (');
  });
});

describe('what a token takes', () => {
  /** Per statblock the stored value of the field its hit points come from. */
  const stored = ({ statblocks, keys }: BookTemplates, blocks: readonly SchemaBlock[]): unknown[] => tokensOf(blocks).map((own, at) => statblocks[at]?.fields[keys[own['hit-points']?.property ?? ''] ?? '']);

  it('has a field though no other statblock prints its label', () => {
    const others = ['A', 'B', 'C', 'D'].map((name) => read(name, 'Speed: 3', 'Morale: 7', 'Loot: none'));
    const blocks = [...others, read('Boss', 'Speed: 3', 'HP: 40', 'Morale: 7', 'Loot: none')];
    expect(stored(written(...blocks), blocks)[4]).toBe(40);
  });

  it('has a field in every statblock, in the order each prints it', () => {
    const one = (name: string): SchemaBlock => read(name, 'AC: 12', 'HP: 9', 'Speed: 30');
    const blocks = [one('A'), one('B'), one('C'), read('Turned', 'HP: 7', 'AC: 11', 'Speed: 20')];
    const book = written(...blocks);
    expect(stored(book, blocks)).toEqual([9, 9, 9, 7]);
    expect(sheet(book, 3)).toEqual(['HP 7', 'AC 11', 'Speed 20']);
  });

  it('has a field that says what it is to Atlas, also where it is one of a list', () => {
    const listed = read('A', 'Abilities: Climb 4, Health 8', 'Speed: 3');
    const [abilities] = listed.items.filter((item) => item.label === 'Abilities');
    const blocks: SchemaBlock[] = [{ items: listed.items.map((item) => (item === abilities ? { ...item, parts: [{ label: 'Climb', value: '4' }, { label: 'Health', value: '8' }] } : item)) }];
    const book = written(...blocks);
    expect(stored(book, blocks)).toEqual([8]);
    expect(book.templates[0]?.fields.find((field) => field.meaning === 'hit-points')).toMatchObject({ key: 'health', label: 'Health' });
    expect(sheet(book, 0)).toEqual(['Abilities Climb 4, Health 8', 'Speed 3']);
  });
});
