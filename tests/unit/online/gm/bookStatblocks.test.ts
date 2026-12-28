import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGmMessage, TEXT_MIME_TYPE, type BookStatblock } from '../../../../src/app/online/protocol/index.ts';
import { BOOK_POLL_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { workspace } from './fakeTable.ts';
import { storedRef } from './fakeStoring.ts';
import { ANA, BEN, BRANNOCH, CAL, cave, MIRA, MIRA_ART, openTable, traffic } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes, templateOf } from './statblockNotes.ts';
import type { Heard } from './playerPages.ts';

vi.mock('obsidian', () => ({ Notice: class {}, normalizePath: (path: string) => path, requestUrl: () => Promise.resolve({ status: 201, json: null }), PluginSettingTab: class {}, Setting: class {}, Platform: { isMacOS: false } }));
// The GM's marks draw with PIXI over Atlas's canvas, which a table of books has no use for.
// Node has no tile worker: a map's pyramid is still being cut for as long as the test runs, as on a slow device.
vi.mock('../../../../src/app/pixi/mosaicCanvas/prebuildMosaicCanvas', async (original) => ({ ...(await original<typeof import('../../../../src/app/pixi/mosaicCanvas/prebuildMosaicCanvas')>()), buildMapPyramid: () => new Promise(() => undefined) }));
vi.mock('../../../../src/app/pixi/mosaicCanvas/TesseraDecoderClient', async (original) => ({
  ...(await original<typeof import('../../../../src/app/pixi/mosaicCanvas/TesseraDecoderClient')>()),
  TesseraDecoderClient: { forApp: () => ({ levelReady: () => new Promise(() => undefined), tesseraBlobs: () => Promise.resolve([]) }), release: () => undefined },
}));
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
/** The campaign also has Cal, who joins the table later. */
const WITH_CAL = [...PLAYERS, { id: CAL, name: 'Cal' }];
const BRANNOCH_NOTE = 'Characters/Brannoch.md';
const MIRA_NOTE = 'Characters/Mira.md';
const SECRET = 'The idol lies under the altar';
const BODY = 'What only the GM reads of Brannoch.';
const STORY = `Brannoch grew up by the sea. ${'He sailed, and he fought, and he sailed again. '.repeat(20)}The end.`;

const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'image', label: 'Token art', type: 'image' },
  { key: 'speed', label: 'Speed', type: 'text' },
  { key: 'story', label: 'Story', type: 'markdown' },
  { key: 'secret', label: 'Secret', type: 'text' },
  { key: 'actions', label: 'Actions', type: 'entries', entry: { extras: [{ key: 'cost', label: 'Cost', type: 'choice', options: ['Action', 'Bonus action'] }] } },
];
const BLOCKS: TemplateBlock[] = [
  { id: 'speed001', type: 'stat', field: 'speed', look: 'run-in' },
  { id: 'story001', type: 'text', field: 'story' },
  { id: 'secret01', type: 'stat', field: 'secret', look: 'run-in' },
  { id: 'list0001', type: 'entries', field: 'actions' },
];
const TEMPLATE: StatblockTemplate = { ...templateOf(FIELDS, BLOCKS), players: { secret: 'hidden' } };

const note = (name: string, speed: string): string => [
  '---', 'statblock: true', `atlas-template: ${TEMPLATE.id}`, `name: ${name}`, `speed: ${speed}`, `story: ${JSON.stringify(STORY)}`, `secret: ${SECRET}`,
  'actions:', '  - name: Cleave', '    desc: Hits twice.', '    cost: Action', '---', BODY, '',
].join('\n');

/** The statblocks a player's page was sent, as it reads them, in order: null where one cleared it. */
function statblocks(heard: Heard, player: string): (BookStatblock | null)[] {
  return (heard[player] ?? []).filter(({ t }) => t === 'book-statblock').map((body) => {
    const read = parseGmMessage(body);
    if (read?.t !== 'book-statblock') throw new Error('a statblock the page would not read');
    return read.statblock;
  });
}

/** The speed a statblock shows. */
const speedOf = (statblock: BookStatblock | null | undefined): string | undefined => {
  const node = statblock?.blocks.find((block) => block.k === 'value' && block.value.label === 'Speed');
  return node?.k === 'value' ? node.value.text.opening : undefined;
};

/** The order of book and statblock messages a player was sent. */
const kinds = (heard: Heard, player: string): string[] => (heard[player] ?? []).filter(({ t }) => t === 'book' || t === 'book-statblock').map(({ t }) => t);

describe('a player\'s own character\'s statblock at a running table', () => {
  let notes: StatblockNotes;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    notes = new StatblockNotes().install();
    notes.put(BRANNOCH_NOTE, TEMPLATE, note('Brannoch', '30 ft.'));
  });

  afterEach(async () => {
    await advance(0);
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A table where Brannoch's token links his note. */
  async function linkedTable(): Promise<Awaited<ReturnType<typeof openTable>>> {
    const table = await openTable(new BookShelf(), PLAYERS);
    table.tab.store.set(cave({ brannoch: { statblockPath: BRANNOCH_NOTE } }));
    await advance(BOOK_POLL_MS);
    return table;
  }

  it('is sent to the character\'s player alone, after their book, with nothing of what players may not see', async () => {
    const { online, pages, relay } = await linkedTable();
    const all = pages.heard();
    // The first book is of a token without a note, and says that it has none: no page waits for one.
    const [none, ...ana] = statblocks(all, ANA);
    expect(none).toBeNull();
    expect(ana).toHaveLength(1);
    expect(ana[0]).toMatchObject({ editable: true, displayName: 'Brannoch', abilities: [{ name: 'Actions', tabs: [{ list: 'actions', entries: [{ name: 'Cleave' }] }] }] });
    expect(speedOf(ana[0])).toBe('30 ft.');
    // Ben plays Mira, who has no statblock: he is sent none, and nothing of Brannoch's.
    expect(statblocks(all, BEN)).toEqual([null]);
    const toBen = traffic(pages.of(BEN).inbox);
    for (const his of ['Cleave', '30 ft.', 'sailed']) expect(toBen).not.toContain(his);
    for (const secret of [SECRET, BODY, BRANNOCH_NOTE, 'atlas-template']) expect(traffic(relay.sent().map(({ body }) => body))).not.toContain(secret);
    online.stop();
  });

  it('follows a change of its note and of its template within one poll, and is cleared when its note is unlinked', async () => {
    const { online, pages, tab } = await linkedTable();
    let since = pages.mark();
    notes.edit(BRANNOCH_NOTE, note('Brannoch', '40 ft.'));
    await advance(BOOK_POLL_MS);
    let sent = statblocks(pages.since(since), ANA);
    expect(sent.map(speedOf)).toEqual(['40 ft.']);
    expect(kinds(pages.since(since), ANA)).toEqual(['book-statblock']);

    // The GM hides the speed from players in the template.
    since = pages.mark();
    const entry = notes.notes.get(BRANNOCH_NOTE);
    if (entry !== undefined) entry.template = { ...TEMPLATE, players: { secret: 'hidden', speed: 'hidden' } };
    notes.templatesChanged();
    await advance(BOOK_POLL_MS);
    sent = statblocks(pages.since(since), ANA);
    expect(sent).toHaveLength(1);
    expect(speedOf(sent[0])).toBeUndefined();
    expect(JSON.stringify(pages.since(since))).not.toContain('40 ft.');

    // Nothing changed: the poll sends nothing.
    since = pages.mark();
    await advance(BOOK_POLL_MS * 5);
    expect(pages.since(since, 'book', 'book-statblock')).toEqual({});

    // The GM unlinks the note: the page's statblock is cleared.
    tab.store.set(cave());
    await advance(BOOK_POLL_MS);
    expect(statblocks(pages.since(since), ANA)).toEqual([null]);
    online.stop();
  });

  it('reaches its player filled when the GM makes the note from the token, links it before the note is read, and fills it in after', async () => {
    const { online, pages, tab, ownership } = await openTable(new BookShelf(), PLAYERS, { [BRANNOCH]: ANA });
    // Made from Mira's token: linked at once, the note not yet read, then written with its name alone, then filled in.
    tab.store.set(cave({ mira: { statblockPath: MIRA_NOTE } }));
    await advance(BOOK_POLL_MS);
    notes.put(MIRA_NOTE, TEMPLATE, ['---', 'statblock: true', `atlas-template: ${TEMPLATE.id}`, 'name: Mira', '---', ''].join('\n'));
    await advance(BOOK_POLL_MS);
    // Then given to Ben, and filled in while he holds it.
    ownership.give([MIRA], {}, BEN);
    await advance(BOOK_POLL_MS);
    expect(statblocks(pages.heard(), BEN).at(-1)).toMatchObject({ displayName: 'Mira' });
    notes.edit(MIRA_NOTE, note('Mira', '25 ft.'));
    await advance(BOOK_POLL_MS * 2);
    expect(speedOf(statblocks(pages.heard(), BEN).at(-1))).toBe('25 ft.');
    online.stop();
  });

  it('is sent to each player of two tokens that link one note, whatever their tokens hold, and then left alone', async () => {
    // Brannoch's token holds 7 hit points and Mira's 4: one note drawn for two characters.
    const table = await openTable(new BookShelf(), PLAYERS);
    table.tab.store.set(cave({ brannoch: { statblockPath: BRANNOCH_NOTE }, mira: { statblockPath: BRANNOCH_NOTE } }));
    await advance(BOOK_POLL_MS);
    const all = table.pages.heard();
    expect(statblocks(all, ANA).map(speedOf)).toEqual([undefined, '30 ft.']);
    expect(statblocks(all, BEN).map(speedOf)).toEqual([undefined, '30 ft.']);

    // Nothing changed: neither is drawn or sent again.
    const since = table.pages.mark();
    await advance(BOOK_POLL_MS * 5);
    expect(table.pages.since(since, 'book', 'book-statblock')).toEqual({});

    // A change of the note reaches both.
    notes.edit(BRANNOCH_NOTE, note('Brannoch', '40 ft.'));
    await advance(BOOK_POLL_MS);
    const after = table.pages.since(since);
    expect(statblocks(after, ANA).map(speedOf)).toEqual(['40 ft.']);
    expect(statblocks(after, BEN).map(speedOf)).toEqual(['40 ft.']);
    table.online.stop();
  });

  it('is sent again after the book when the player comes back, and taken away when the GM gives the character to someone else', async () => {
    const { online, ownership, pages, relay } = await linkedTable();
    let since = pages.mark();
    relay.outbox.leave(ANA);
    await advance(100);
    relay.outbox.join({ id: ANA, name: 'Ana' });
    await advance(1_000);
    expect(kinds(pages.since(since), ANA)).toEqual(['book', 'book-statblock']);
    expect(speedOf(statblocks(pages.since(since), ANA)[0])).toBe('30 ft.');

    since = pages.mark();
    ownership.give([BRANNOCH], {}, BEN);
    await advance(BOOK_POLL_MS);
    const after = pages.since(since);
    // Ana's book is empty and comes without a statblock (the page clears it with every book); Ben's is Brannoch's.
    expect(kinds(after, ANA)).toEqual(['book']);
    expect(kinds(after, BEN)).toEqual(['book', 'book-statblock']);
    expect(statblocks(after, BEN)[0]).toMatchObject({ displayName: 'Brannoch' });
    online.stop();
  });

  it('is the library token\'s note where the token links none, and nothing while a player has no character', async () => {
    notes.library.set(MIRA_ART, MIRA_NOTE);
    notes.put(MIRA_NOTE, TEMPLATE, note('Mira', '25 ft.'));
    const { online, pages, relay } = await openTable(new BookShelf(), PLAYERS, undefined, WITH_CAL);
    relay.outbox.join({ id: CAL, name: 'Cal' });
    await advance(1_000);
    const all = pages.heard();
    expect(statblocks(all, BEN).map(speedOf)).toEqual(['25 ft.']);
    expect(statblocks(all, ANA)).toEqual([null]);
    expect(kinds(all, CAL)).toEqual(['book']);
    online.stop();
  });

  it('names the whole text of a long value by the id the store keeps it under, to its player alone', async () => {
    const { online, pages } = await linkedTable();
    const story = statblocks(pages.heard(), ANA).at(-1)?.blocks.find((block) => block.k === 'value' && block.value.look === 'markdown');
    const whole = story?.k === 'value' ? story.value.text.whole : undefined;
    expect(whole).toEqual(await storedRef(new TextEncoder().encode(STORY).slice(), TEXT_MIME_TYPE));
    expect(traffic(pages.of(BEN).inbox)).not.toContain(whole?.hash);
    online.stop();
  });
});
