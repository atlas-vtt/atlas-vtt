import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGmMessage, sheetBase, sheetItemKeys, writeBase, type BookStatblock, type SheetRaw } from '../../../../src/app/online/protocol/index.ts';
import { BOOK_POLL_MS, BookShare, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, cave, openTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { propertiesOf, StatblockNotes, templateOf } from './statblockNotes.ts';
import type { PageMessage } from './playerPages.ts';

vi.mock('obsidian', () => ({ Notice: class {}, normalizePath: (path: string) => path, requestUrl: () => Promise.resolve({ status: 201, json: null }), PluginSettingTab: class {}, Setting: class {}, Platform: { isDesktopApp: true, isMobile: false, isPhone: false } }));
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
const BODY = 'What only the GM reads of Brannoch.\n';
const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'image', label: 'Token art', type: 'image' },
  { key: 'speed', label: 'Speed', type: 'text' },
  { key: 'tags', label: 'Tags', type: 'list' },
  { key: 'actions', label: 'Actions', type: 'entries', entry: { extras: [{ key: 'cost', label: 'Cost', type: 'choice', options: ['Action', 'Bonus action'] }] } },
];
const BLOCKS: TemplateBlock[] = [{ id: 'speed001', type: 'stat', field: 'speed', look: 'run-in' }, { id: 'tags0001', type: 'tags', field: 'tags', look: 'chips' }, { id: 'list0001', type: 'entries', field: 'actions' }];
const TEMPLATE: StatblockTemplate = templateOf(FIELDS, BLOCKS);
const NOTE = `---\nstatblock: true\natlas-template: ${TEMPLATE.id}\nname: Brannoch\nspeed: 30 ft.\ntags:\n  - Brave\nactions:\n  - name: Cleave\n    desc: Hits twice.\n---\n${BODY}`;

/** The statblocks a player was sent, as the page reads them. */
function statblocks(messages: readonly PageMessage[]): (BookStatblock | null)[] {
  return messages.filter(({ t }) => t === 'book-statblock').map((body) => {
    const read = parseGmMessage(body);
    if (read?.t !== 'book-statblock') throw new Error('a statblock the page would not read');
    return read.statblock;
  });
}

const speedOf = (statblock: BookStatblock | null | undefined): string | undefined => {
  const node = statblock?.blocks.find((block) => block.k === 'value' && block.value.label === 'Speed');
  return node?.k === 'value' ? node.value.text.opening : undefined;
};

const wordsOf = (statblock: BookStatblock | null | undefined): readonly string[] | undefined => {
  const node = statblock?.blocks.find((block) => block.k === 'value' && block.value.field?.key === 'tags');
  return node?.k === 'value' ? node.value.words : undefined;
};

const kinds = (messages: readonly PageMessage[]): string[] => messages.filter(({ t }) => t === 'book' || t === 'book-statblock').map(({ t }) => t);

describe('a player changing their own character\'s statblock at a running table', () => {
  let notes: StatblockNotes;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    notes = new StatblockNotes().install();
    notes.put(PATH, TEMPLATE, NOTE);
  });

  afterEach(async () => {
    await advance(0);
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function table(): Promise<Awaited<ReturnType<typeof openTable>>> {
    const opened = await openTable(new BookShelf(), PLAYERS);
    opened.tab.store.set(cave({ brannoch: { statblockPath: PATH } }));
    await advance(REFUSAL_BOOK_MS);
    return opened;
  }

  it('writes a value into the note and answers with the statblock that follows, to that player alone and never into the map\'s history', async () => {
    const { online, pages, tab, from } = await table();
    const scene = tab.store.getState();
    const since = pages.mark();
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' });
    await advance(BOOK_POLL_MS);
    expect(notes.text(PATH)).toBe(NOTE.replace('speed: 30 ft.', 'speed: 40 ft.'));
    const after = pages.since(since);
    expect(kinds(after[ANA] ?? [])).toEqual(['book-statblock']);
    expect(speedOf(statblocks(after[ANA] ?? [])[0])).toBe('40 ft.');
    expect(Object.keys(after)).toEqual([ANA]);
    expect(tab.store.getState()).toBe(scene);
    online.stop();
  });

  it('sends no statblock again for an edit that sets a value to what the player was sent', async () => {
    const { online, pages, from } = await table();
    const since = pages.mark();
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '30 ft.' });
    await advance(BOOK_POLL_MS);
    expect(kinds(pages.of(ANA).since(since))).toEqual([]);
    online.stop();
  });

  describe('stamped, as every edit that waited is', () => {
    const PHONE = '0a1b2c3d';
    type Opened = Awaited<ReturnType<typeof table>>;
    const answers = ({ pages }: Opened): unknown[] => pages.of(ANA).all('book-taken').map(({ by, n, outcome }) => [by, n, outcome]);
    const on = ({ pages }: Opened, held: SheetRaw): string => writeBase((pages.of(ANA).all('book').at(-1) as { book: { character: { who: string } } }).book.character.who, held);
    const word = (item: string): object => ({ t: 'book-list', op: 'add', key: 'tags', item });
    const tags = (): unknown => propertiesOf(notes.text(PATH))?.tags;

    it('is answered before the statblock that holds it', async () => {
      const opened = await table();
      const since = opened.pages.mark();
      opened.from(ANA, { ...word('Sly'), n: 1, by: PHONE });
      await advance(BOOK_POLL_MS);
      expect(opened.pages.of(ANA).since(since).map(({ t }) => t).filter((t) => t === 'book-taken' || t === 'book-statblock')).toEqual(['book-taken', 'book-statblock']);
      opened.online.stop();
    });

    it('is written once by an Atlas that crashed after it wrote the note and before it kept what it had done', async () => {
      const first = await table();
      const before = on(first, sheetBase(['Brave']));
      first.from(ANA, { ...word('Sly'), n: 1, by: PHONE, on: before });
      await advance(BOOK_POLL_MS);
      expect(tags()).toEqual(['Brave', 'Sly']);
      first.online.stop();
      workspace.leaves = [];
      const second = await table();
      second.from(ANA, { ...word('Sly'), n: 1, by: PHONE, on: before });
      await advance(REFUSAL_BOOK_MS);
      expect(answers(second)).toEqual([[PHONE, 1, 'both']]);
      expect(tags()).toEqual(['Brave', 'Sly']);
      second.online.stop();
    });

    it('is not made on a list of abilities or a value the GM changed since', async () => {
      const opened = await table();
      const [cleave = ''] = sheetItemKeys([{ name: 'Cleave', desc: 'Hits twice.' }]);
      const add = { t: 'book-ability', op: 'add', list: 'actions', after: cleave, entry: { name: 'Roar', text: '', parts: {} } };
      opened.from(ANA, { ...add, n: 1, by: PHONE, on: on(opened, [cleave]) });
      await advance(REFUSAL_BOOK_MS);
      opened.from(ANA, { ...add, n: 2, by: PHONE, on: on(opened, [cleave]) });
      opened.from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('25 ft.'), value: '40 ft.', n: 3, by: PHONE, on: on(opened, sheetBase('25 ft.')) });
      expect(answers(opened)).toEqual([[PHONE, 1, 'taken'], [PHONE, 2, 'both'], [PHONE, 3, 'both']]);
      expect(propertiesOf(notes.text(PATH))?.actions).toHaveLength(2);
      opened.online.stop();
    });

    it('tells nothing of what its player may not change: a guess that is right is answered as any other', async () => {
      const secret: TemplateField[] = [{ key: 'dc', label: 'DC', type: 'number' }, { key: 'plots', label: 'Plots', type: 'entries', entry: {} }, { key: 'seen', label: 'Seen', type: 'text' }];
      const shows: TemplateBlock[] = [{ id: 'dc000001', type: 'stat', field: 'dc', look: 'run-in' }, { id: 'plots001', type: 'entries', field: 'plots' }, { id: 'seen0001', type: 'stat', field: 'seen', look: 'run-in' }];
      const template: StatblockTemplate = { ...templateOf([...FIELDS, ...secret], [...BLOCKS, ...shows]), players: { dc: 'hidden', plots: 'hidden', seen: 'read' } };
      notes.put(PATH, template, NOTE.replace(TEMPLATE.id, template.id).replace('tags:', 'dc: 17\nseen: Old\nplots:\n  - name: Betrayer\ntags:').replace('    desc: Hits twice.', '    desc: Hits twice.\n    curse: 3'));
      const opened = await table();
      let n = 0;
      const guess = (edit: object, held: SheetRaw): void => opened.from(ANA, { ...edit, n: (n += 1), by: PHONE, on: on(opened, held) });
      const field = (key: string, was: SheetRaw): void => guess({ t: 'book-field', key, base: sheetBase(was), value: 1 }, sheetBase(was));
      const add = (list: string, held: readonly { readonly [key: string]: SheetRaw }[]): void => guess({ t: 'book-ability', op: 'add', list, after: null, entry: { name: 'Roar', text: '', parts: {} } }, sheetItemKeys(held));
      for (const dc of [16, 17, 18]) field('dc', dc);
      for (const seen of ['Old', 'New']) field('seen', seen);
      for (const plots of [[], [{ name: 'Betrayer' }], [{ name: 'Friend' }]]) add('plots', plots);
      expect(answers(opened)).toEqual(Array.from({ length: 8 }, (_, at) => [PHONE, at + 1, 'both']));
      // The abilities they may change go by what they are shown of them: a key the sheet leaves out is no part of it.
      add('actions', [{ name: 'Cleave', desc: 'Hits twice.', curse: 3 }]);
      add('actions', [{ name: 'Cleave', desc: 'Hits twice.' }]);
      await advance(BOOK_POLL_MS);
      expect(answers(opened).slice(8)).toEqual([[PHONE, 9, 'both'], [PHONE, 10, 'taken']]);
      opened.online.stop();
    });

    it('is to come again while its note is being read anew, and then taken', async () => {
      const opened = await table();
      notes.templatesChanged();
      opened.from(ANA, { ...word('Sly'), n: 1, by: PHONE });
      expect(answers(opened)).toEqual([[PHONE, 1, 'later']]);
      await advance(REFUSAL_BOOK_MS);
      opened.from(ANA, { ...word('Sly'), n: 1, by: PHONE });
      await advance(BOOK_POLL_MS);
      expect(answers(opened).at(-1)).toEqual([PHONE, 1, 'taken']);
      expect(tags()).toEqual(['Brave', 'Sly']);
      opened.online.stop();
    });

    it('is not taken for refused where the GM changed the very place while it was being written', async () => {
      const opened = await table();
      const release = notes.hold();
      opened.from(ANA, { ...word('Sly'), n: 1, by: PHONE, on: on(opened, sheetBase(['Brave'])) });
      notes.edit(PATH, notes.text(PATH).replace('- Brave', '- Bold'));
      release();
      await advance(REFUSAL_BOOK_MS);
      expect(answers(opened)).toEqual([[PHONE, 1, 'both']]);
      expect(tags()).toEqual(['Bold']);
      opened.online.stop();
    });

    it('is under way alone of its device while the note takes long, and is answered once however often it comes', async () => {
      const opened = await table();
      const release = notes.hold();
      const slow = { ...word('Sly'), n: 1, by: PHONE };
      opened.from(ANA, slow);
      opened.from(ANA, slow);
      const coins = { t: 'book-purse', from: [], purse: [{ name: 'Gold', amount: 5 }] };
      opened.from(ANA, { ...coins, n: 2, by: PHONE });
      // Another device's coins do not wait for the note; its edit of the note does.
      opened.from(ANA, { ...coins, n: 1, by: 'ffffffff' });
      opened.from(ANA, { ...word('Kind'), n: 2, by: 'ffffffff', on: on(opened, sheetBase(['Brave'])) });
      expect(answers(opened)).toEqual([[PHONE, 2, 'later'], ['ffffffff', 1, 'taken'], ['ffffffff', 2, 'later']]);
      release();
      await advance(BOOK_POLL_MS);
      expect(answers(opened).at(-1)).toEqual([PHONE, 1, 'taken']);
      expect(answers(opened)).toHaveLength(4);
      opened.from(ANA, { ...coins, n: 2, by: PHONE });
      expect(answers(opened).at(-1)).toEqual([PHONE, 2, 'taken']);
      expect(tags()).toEqual(['Brave', 'Sly']);
      opened.online.stop();
    });
  });

  it('looks again at the editing player\'s book alone, however many players sit at the table', async () => {
    const sync = vi.spyOn(BookShare.prototype as unknown as { sync(player: string): void }, 'sync');
    const { online, from } = await table();
    sync.mockClear();
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' });
    await advance(BOOK_POLL_MS);
    const of = (player: string): number => sync.mock.calls.filter(([to]) => to === player).length;
    // Ben's book is looked at by the poll alone; Ana's by the poll and the passes her edit asked for.
    expect(of(BEN)).toBeGreaterThan(0);
    expect(of(ANA)).toBeGreaterThan(of(BEN));
    sync.mockRestore();
    online.stop();
  });

  it('takes two quick edits of one value, and an ability edited at once after it was added, before the note reads either back', async () => {
    const { online, pages, from } = await table();
    notes.lagging = true;
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' });
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('40 ft.'), value: '50 ft.' });
    await advance(BOOK_POLL_MS);
    expect(propertiesOf(notes.text(PATH))?.speed).toBe('50 ft.');

    // The page names the added ability as the GM will (`sheetItemKeys` over the list it expects).
    const added = { name: 'Healing Word', desc: 'Heals.', cost: 'Bonus action' };
    const key = sheetItemKeys([added, { name: 'Cleave', desc: 'Hits twice.' }] as SheetRaw[])[0];
    from(ANA, { t: 'book-ability', op: 'add', list: 'actions', after: null, entry: { name: 'Healing Word', text: 'Heals.', parts: { cost: 'Bonus action' } } });
    from(ANA, { t: 'book-ability', op: 'edit', list: 'actions', key, entry: { name: 'Healing Word', text: 'Heals a lot.', parts: { cost: 'Action' } } });
    await advance(BOOK_POLL_MS);
    expect(propertiesOf(notes.text(PATH))?.actions).toEqual([{ name: 'Healing Word', desc: 'Heals a lot.', cost: 'Action' }, { name: 'Cleave', desc: 'Hits twice.' }]);
    expect(notes.text(PATH).endsWith(`---\n${BODY}`)).toBe(true);
    // Shown at once: the statblock that followed holds what was written, before the cache read it.
    const shown = statblocks(pages.of(ANA).read).at(-1);
    expect(speedOf(shown)).toBe('50 ft.');
    expect(shown?.abilities[0]?.tabs[0]?.entries.map((entry) => entry.name)).toEqual(['Healing Word', 'Cleave']);
    notes.settle();
    await advance(BOOK_POLL_MS);
    expect(speedOf(statblocks(pages.of(ANA).read).at(-1))).toBe('50 ft.');
    online.stop();
  });

  it('adds and takes out words of a list, keeping what the GM wrote into it meanwhile', async () => {
    const { online, pages, from } = await table();
    // The GM adds a word where the cache has not read it yet; the player's word goes after the one they saw last.
    notes.corrupt(PATH, NOTE.replace('  - Brave\n', '  - Brave\n  - Scarred\n'));
    from(ANA, { t: 'book-list', op: 'add', key: 'tags', item: 'Lantern-bearer' });
    await advance(BOOK_POLL_MS);
    expect(propertiesOf(notes.text(PATH))?.tags).toEqual(['Brave', 'Lantern-bearer', 'Scarred']);
    // Read back, the note holds the player's word and the GM's: the statblock that follows shows both.
    expect(wordsOf(statblocks(pages.of(ANA).read).at(-1))).toEqual(['Brave', 'Lantern-bearer', 'Scarred']);

    from(ANA, { t: 'book-list', op: 'remove', key: 'tags', item: 'Brave' });
    await advance(BOOK_POLL_MS);
    expect(propertiesOf(notes.text(PATH))?.tags).toEqual(['Lantern-bearer', 'Scarred']);
    expect(notes.text(PATH).endsWith(`---\n${BODY}`)).toBe(true);

    // A word the list does not hold is refused with the whole book, and Ben, without a statblock, changes nothing.
    const since = pages.mark();
    from(ANA, { t: 'book-list', op: 'remove', key: 'tags', item: 'Brave' });
    from(BEN, { t: 'book-list', op: 'add', key: 'tags', item: 'Ben was here' });
    await advance(REFUSAL_BOOK_MS);
    expect(kinds(pages.of(ANA).since(since))).toEqual(['book', 'book-statblock']);
    expect(propertiesOf(notes.text(PATH))?.tags).toEqual(['Lantern-bearer', 'Scarred']);
    online.stop();
  });

  it('takes two quick edits while the note reads the first back, the cache keeping up', async () => {
    const { online, from } = await table();
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' });
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('40 ft.'), value: '50 ft.' });
    await advance(BOOK_POLL_MS);
    expect(notes.writes).toHaveLength(2);
    expect(propertiesOf(notes.text(PATH))?.speed).toBe('50 ft.');
    online.stop();
  });

  it('refuses an edit while the note is read again after a change from outside, and checks the next against what was read', async () => {
    const { online, pages, from } = await table();
    const edit = (value: string): void => from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value });
    // The GM hides Speed from players; the edit that arrives before the note is read again is refused.
    let since = pages.mark();
    notes.put(PATH, { ...TEMPLATE, players: { speed: 'hidden' } }, NOTE);
    edit('40 ft.');
    await advance(BOOK_POLL_MS);
    expect(notes.writes).toEqual([]);
    expect(kinds(pages.of(ANA).since(since))[0]).toBe('book');
    // Read: the template still hides it.
    await advance(REFUSAL_BOOK_MS);
    edit('40 ft.');
    await advance(REFUSAL_BOOK_MS);
    expect(notes.writes).toEqual([]);

    // Every note may read otherwise (a template saved): refused until read, taken once the template reads as before.
    notes.put(PATH, TEMPLATE, NOTE);
    await advance(REFUSAL_BOOK_MS);
    since = pages.mark();
    notes.templatesChanged();
    edit('40 ft.');
    await advance(BOOK_POLL_MS);
    expect(notes.writes).toEqual([]);
    expect(kinds(pages.of(ANA).since(since))[0]).toBe('book');
    await advance(REFUSAL_BOOK_MS);
    edit('45 ft.');
    await advance(BOOK_POLL_MS);
    expect(propertiesOf(notes.text(PATH))?.speed).toBe('45 ft.');
    online.stop();
  });

  it('answers an edit that is refused with the whole book, then the statblock as the note holds it', async () => {
    const { online, pages, from } = await table();
    let since = pages.mark();
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('25 ft.'), value: '40 ft.' });
    await advance(BOOK_POLL_MS);
    expect(kinds(pages.of(ANA).since(since))).toEqual(['book', 'book-statblock']);
    expect(speedOf(statblocks(pages.of(ANA).since(since))[0])).toBe('30 ft.');
    expect(notes.writes).toEqual([]);

    // Ben plays Mira, who has no statblock: he changes nothing of Brannoch's.
    from(BEN, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '1 ft.' });
    await advance(REFUSAL_BOOK_MS);
    expect(notes.writes).toEqual([]);
    expect(notes.text(PATH)).toBe(NOTE);

    // The note changed since the cache read it: the writer finds another value and takes nothing.
    since = pages.mark();
    notes.corrupt(PATH, NOTE.replace('30 ft.', '35 ft.'));
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' });
    await advance(BOOK_POLL_MS);
    expect(notes.writes).toHaveLength(1);
    expect(notes.text(PATH)).toBe(NOTE.replace('30 ft.', '35 ft.'));
    expect(kinds(pages.of(ANA).since(since))).toEqual(['book', 'book-statblock']);
    online.stop();
  });

  it('writes nothing into a note whose properties have errors, and nothing where the template is missing or of a newer Atlas, or the note is Fantasy Statblocks\'', async () => {
    const { online, pages, from } = await table();
    const broken = NOTE.replace('speed: 30 ft.', 'speed: 30 ft.\nspeed: 35 ft.');
    notes.corrupt(PATH, broken);
    let since = pages.mark();
    from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' });
    await advance(BOOK_POLL_MS);
    expect(notes.text(PATH)).toBe(broken);
    expect(kinds(pages.of(ANA).since(since))).toEqual(['book', 'book-statblock']);

    for (const options of [{ status: 'missing' as const }, { kind: 'fs-frontmatter' as const }]) {
      notes.put(PATH, TEMPLATE, NOTE, options);
      // The second refusal of the step before is answered with one more book, once its time has come.
      await advance(REFUSAL_BOOK_MS * 2);
      since = pages.mark();
      const writes = notes.writes.length;
      from(ANA, { t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' });
      from(ANA, { t: 'book-ability', op: 'add', list: 'actions', after: null, entry: { name: 'Dodge', text: '', parts: {} } });
      await advance(BOOK_POLL_MS);
      expect(notes.writes.length, JSON.stringify(options)).toBe(writes);
      expect(kinds(pages.of(ANA).since(since))[0]).toBe('book');
    }
    online.stop();
  });
});
