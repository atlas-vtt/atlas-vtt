import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGmMessage, sheetBase, sheetItemKeys, sheetFields, type BookStatblock } from '../../../../src/app/online/protocol/index.ts';
import { BOOK_POLL_MS, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { withCommentsKept } from '../../../../src/app/online/gm/book/playerAccess.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { valueForPlayers } from '../../../../src/app/online/gm/book/valueForPlayers.ts';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, cave, openTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { propertiesOf, StatblockNotes, templateOf } from './statblockNotes.ts';
import type { PageMessage } from './playerPages.ts';
import { resolvedOf } from './statblockSheet/sheetKit';

// The GM's marks draw with PIXI over Atlas's canvas, which a table of books has no use for.
vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];
const PATH = 'Characters/Brannoch.md';
const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'speed', label: 'Speed', type: 'text' },
  { key: 'gear', label: 'Gear', type: 'text' },
  { key: 'ac', label: 'AC', type: 'number' },
  { key: 'story', label: 'Story', type: 'markdown', formerKeys: ['bio'] },
  { key: 'tags', label: 'Tags', type: 'list' },
  { key: 'skills', label: 'Skills', type: 'pairs' },
  { key: 'stats', label: 'Abilities', type: 'scores', slots: ['STR', 'DEX'] },
  { key: 'uses', label: 'Uses', type: 'counters' },
  { key: 'actions', label: 'Actions', type: 'entries', entry: { extras: [{ key: 'cost', label: 'Cost', type: 'text' }] } },
  { key: 'traits', label: 'Traits', type: 'entries' },
  { key: 'spells', label: 'Spells', type: 'spells' },
];
const BLOCKS: TemplateBlock[] = [
  { id: 'speed001', type: 'stat', field: 'speed', look: 'run-in' },
  { id: 'gear0001', type: 'stat', field: 'gear', look: 'run-in' },
  { id: 'line0001', type: 'line', fields: ['speed', 'gear'] },
  { id: 'metric01', type: 'metric', fields: ['ac'] },
  { id: 'story001', type: 'text', field: 'story' },
  { id: 'words001', type: 'text', text: 'Rest well. %%SECRET of the template%%' },
  { id: 'tags0001', type: 'tags', field: 'tags', look: 'chips' },
  { id: 'skills01', type: 'pairs', field: 'skills' },
  { id: 'stats001', type: 'scores', field: 'stats' },
  { id: 'uses0001', type: 'counters', field: 'uses' },
  { id: 'list0001', type: 'entries', field: 'actions' },
  { id: 'list0002', type: 'entries', field: 'traits' },
  { id: 'spells01', type: 'spells', field: 'spells' },
];
const TEMPLATE: StatblockTemplate = templateOf(FIELDS, BLOCKS);
const NOTE = `---
statblock: true
atlas-template: ${TEMPLATE.id}
name: Brannoch %%SECRET%%
speed: 30 ft.
gear: "A sword <!-- SECRET --> of old"
ac: 15 %%SECRET%%
bio: |-
  Born by the sea.

  %%
  SECRET
  %%

  A friend of all.
tags:
  - Brave
  - Heir %%SECRET%%
skills:
  "Stealth %%SECRET%%": 5
stats: [10, "12 %%SECRET%%"]
uses:
  - name: Second Wind %%SECRET%%
    max: 1
actions:
  - "%%SECRET%%"
  - name: Cleave
    desc: Hits twice. %%SECRET%%
    cost: Action %%SECRET%%
traits:
  - name: Keen
    desc: Sees well.
spells:
  - "The caster knows: %%SECRET%%"
  - Cantrips: light, mending %%SECRET%%
---
Only the GM reads this.
`;

/** The statblocks a player was sent, as the page reads them. */
function statblocks(messages: readonly PageMessage[]): (BookStatblock | null)[] {
  return messages.filter(({ t }) => t === 'book-statblock').map((body) => {
    const read = parseGmMessage(body);
    if (read?.t !== 'book-statblock') throw new Error('a statblock the page would not read');
    return read.statblock;
  });
}

const offered = (statblock: BookStatblock | null | undefined): string[] => [...new Set(statblock ? sheetFields(statblock).map(({ key }) => key) : [])].sort();

describe('a comment of the GM\'s in a statblock\'s values', () => {
  it('takes with it a row that is named by nothing else', () => {
    expect(valueForPlayers({ '%%SECRET%%': 5, 'Stealth %%SECRET%%': 3 }, 'Skills')).toEqual({ Stealth: 3 });
  });

  it('makes a field the player\'s to read alone under each key it had', () => {
    const access = (values: Record<string, unknown>): unknown => withCommentsKept(resolvedOf(TEMPLATE, values)).template?.players?.['story'];
    expect([access({ story: 'Plain', bio: 'Old %%SECRET%%' }), access({ story: 'Plain', bio: 'Old' })]).toEqual(['read', undefined]);
  });
});

describe('a comment of the GM\'s in a character\'s statblock at a running table', () => {
  let notes: StatblockNotes;
  let stop = (): void => undefined;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    notes = new StatblockNotes().install();
  });

  afterEach(() => {
    stop();
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function table(text = NOTE, template = TEMPLATE, status: 'ok' | 'missing' = 'ok'): Promise<Awaited<ReturnType<typeof openTable>>> {
    notes.put(PATH, template, text, { status });
    const opened = await openTable(new BookShelf(), PLAYERS);
    opened.tab.store.set(cave({ brannoch: { statblockPath: PATH } }));
    await advance(REFUSAL_BOOK_MS);
    stop = () => opened.online.stop();
    return opened;
  }

  const read = Object.fromEntries(FIELDS.map(({ key }) => [key, 'read']));
  it.each([
    ['players may change all they can', TEMPLATE, 'ok'],
    ['players only read', { ...TEMPLATE, players: read }, 'ok'],
    ['is missing', TEMPLATE, 'missing'],
  ] as const)('reaches no player where the template %s, and all around it does', async (_name, template, status) => {
    const { pages } = await table(NOTE, template, status);
    const sent = pages.of(ANA).all();
    expect(JSON.stringify(pages.heard())).not.toContain('SECRET');
    const statblock = statblocks(sent).at(-1);
    const seen = JSON.stringify(statblock);
    for (const words of ['Brannoch', '30 ft.', 'A sword', 'of old', '15', 'Born by the sea.', 'A friend of all.', 'Rest well.', 'Heir', 'Stealth', '12', 'Second Wind', 'Cleave', 'Hits twice.', 'Action', 'Sees well.', 'light', 'mending']) expect(seen).toContain(words);
    // An ability that is nothing but a comment leaves no empty line
    expect(statblock?.abilities.find(({ name }) => name === 'Actions')?.tabs[0]?.entries.map(({ name }) => name)).toEqual(['Cleave']);
  });

  it('makes its value the player\'s to read alone, and leaves them every other', async () => {
    const { pages } = await table();
    const statblock = statblocks(pages.of(ANA).all()).at(-1);
    expect(offered(statblock)).toEqual(['speed']);
    expect(statblock?.abilities.map(({ name, access }) => [name, access])).toEqual([['Actions', 'read'], ['Traits', 'edit'], ['Spells', 'read']]);
  });

  it('stays in the note as it stands when the player changes a value beside it', async () => {
    const { pages, from } = await table();
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' });
    const trait = sheetItemKeys([{ name: 'Keen', desc: 'Sees well.' }])[0];
    from(ANA, { t: 'book-ability', op: 'edit', list: 'traits', key: trait, entry: { name: 'Keen', text: 'Sees far.', parts: {} } });
    await advance(BOOK_POLL_MS);
    expect(notes.text(PATH)).toBe(NOTE.replace('speed: 30 ft.', 'speed: 40 ft.').replace('Sees well.', 'Sees far.'));
    expect(JSON.stringify(pages.heard())).not.toContain('SECRET');
  });

  it('is not written over by a page that asks for it all the same', async () => {
    const { from } = await table();
    const stored = propertiesOf(NOTE) as { gear: string; bio: string; actions: [string, { name: string }] };
    const ability = sheetItemKeys(stored.actions)[1];
    for (const edit of [
      { t: 'book-field', key: 'gear', base: sheetBase(stored.gear), value: 'A bow' },
      { t: 'book-field', key: 'story', base: sheetBase(stored.bio), value: 'Mine' },
      { t: 'book-field', key: 'stats', base: sheetBase([10, '12 %%SECRET%%']), value: 9, cell: [0, 1] },
      { t: 'book-list', op: 'remove', key: 'tags', item: 'Heir %%SECRET%%' },
      { t: 'book-list', op: 'add', key: 'tags', item: 'Mine' },
      { t: 'book-ability', op: 'remove', list: 'actions', key: ability },
      { t: 'book-ability', op: 'edit', list: 'actions', key: ability, entry: { name: 'Cleave', text: 'Mine', parts: {} } },
    ]) from(ANA, edit);
    await advance(REFUSAL_BOOK_MS);
    expect(notes.text(PATH)).toBe(NOTE);
    expect(notes.writes).toEqual([]);
  });

  it('counts from the moment the GM writes it, and no longer once it is gone', async () => {
    const plain = NOTE.replace(/ ?%%SECRET%%/g, '');
    const { pages, from } = await table(plain);
    expect(offered(statblocks(pages.of(ANA).all()).at(-1))).toContain('tags');
    const noted = plain.replace('  - Brave\n', '  - Brave %%SECRET%%\n');
    notes.edit(PATH, noted);
    // The page still shows what it was sent before
    from(ANA, { t: 'book-list', op: 'remove', key: 'tags', item: 'Heir' });
    await advance(REFUSAL_BOOK_MS);
    expect(notes.text(PATH)).toBe(noted);
    expect(offered(statblocks(pages.of(ANA).all()).at(-1))).not.toContain('tags');
    notes.edit(PATH, plain);
    await advance(REFUSAL_BOOK_MS);
    expect(offered(statblocks(pages.of(ANA).all()).at(-1))).toContain('tags');
    expect(JSON.stringify(pages.heard())).not.toContain('SECRET');
  });
});
