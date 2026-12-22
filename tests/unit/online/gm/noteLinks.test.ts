import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abilityLinkTarget, parseGmMessage, sheetBase, sheetItemKeys, type LinkedNote, type NoteLinks as SentLinks } from '../../../../src/app/online/protocol/index.ts';
import { BOOK_POLL_MS, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { setNoteLinkGate } from '../../../../src/app/online/gm/book/noteLinkGate.ts';
import { PLAYER_LINKS_KEY } from '../../../../src/app/online/gm/book/playerLinks.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { vaultNoteLinks } from '../../../../src/app/plugin/vaultNoteLinks';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { FakeNotes } from './fakeNotes.ts';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, cave, openTable, traffic, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { propertiesOf, StatblockNotes, templateOf } from './statblockNotes.ts';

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
const SECRET = 'Orlok is the true heir.';
const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'gear', label: 'Gear', type: 'text' },
  { key: 'story', label: 'Story', type: 'markdown' },
  { key: 'patron', label: 'Patron', type: 'text' },
  { key: 'tags', label: 'Tags', type: 'list' },
  { key: 'plot', label: 'Plot', type: 'text' },
  { key: 'actions', label: 'Actions', type: 'entries', entry: {} },
];
const BLOCKS: TemplateBlock[] = [
  { id: 'gear0001', type: 'stat', field: 'gear', look: 'run-in' },
  { id: 'story001', type: 'text', field: 'story' },
  // The template itself makes a link of whatever the player writes here
  { id: 'patron01', type: 'line', fields: ['patron'], pattern: 'Serves \\[\\[{patron}\\]\\]' },
  { id: 'patron02', type: 'stat', field: 'patron', look: 'run-in' },
  { id: 'tags0001', type: 'tags', field: 'tags', look: 'comma' },
  { id: 'plot0001', type: 'stat', field: 'plot', look: 'run-in' },
  { id: 'list0001', type: 'entries', field: 'actions' },
];
const TEMPLATE: StatblockTemplate = { ...templateOf(FIELDS, BLOCKS), players: { plot: 'hidden' } };
const NOTE = `---\nstatblock: true\natlas-template: ${TEMPLATE.id}\nname: Brannoch\ngear: "[[Fireball|a wand]]"\nstory: Quiet.\npatron: The Crown\ntags:\n  - Brave\nplot: "[[Orlok]]"\nactions:\n  - name: "[[Burning Hands]]"\n---\nBody.\n`;

describe('the notes a player opens by the links on their sheet', () => {
  let notes: StatblockNotes;
  let vault: FakeNotes;
  let open: boolean;
  let table: OpenTable;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    open = true;
    vault = new FakeNotes({
      [PATH]: NOTE, 'Fireball.md': 'Boom. See [[Burning]].', 'Burning.md': 'It burns. Also [[Smoke]].', 'Smoke.md': 'Grey.', 'Burning Hands.md': 'A sheet of flames.', 'Orlok.md': SECRET, 'Strahd, the Count.md': SECRET,
    });
    setNoteLinkGate({ ...vaultNoteLinks(vault.app), open: () => open });
    notes = new StatblockNotes().install();
    notes.put(PATH, TEMPLATE, NOTE);
    table = await openTable(new BookShelf(), PLAYERS);
    table.tab.store.set(cave({ brannoch: { statblockPath: PATH } }));
    await advance(REFUSAL_BOOK_MS);
  });

  afterEach(() => {
    table.online.stop();
    setNoteLinkGate(null);
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const sentTo = (player: string): ReturnType<OpenTable['pages']['of']> => table.pages.of(player);
  const linksOf = (player = ANA): SentLinks => {
    const last = sentTo(player).all().filter(({ t }) => t === 'book-links').at(-1);
    const read = last === undefined ? null : parseGmMessage(last);
    return read?.t === 'book-links' ? read.links : {};
  };
  const targets = (): string[] => (linksOf().sheet ?? []).map((link) => link.target).sort();
  const idOf = (target: string): string => linksOf().sheet?.find((link) => link.target === target)?.id ?? '';

  /** What the GM's Atlas answers a player who asks for a note: the note, null for a refusal, undefined for silence. */
  async function ask(id: string, player = ANA): Promise<LinkedNote | null | undefined> {
    const since = table.pages.mark();
    table.from(player, { t: 'note-ask', id });
    await advance(20);
    const answer = sentTo(player).since(since).map((body) => parseGmMessage(body)).find((body) => body?.t === 'linked-note');
    return answer?.t === 'linked-note' ? answer.note : undefined;
  }

  const setField = async (key: string, was: string, value: string): Promise<void> => {
    table.from(ANA, { t: 'book-field', key, base: sheetBase(was), value });
    await advance(BOOK_POLL_MS * 2);
  };
  const ownLinks = (): unknown => propertiesOf(notes.text(PATH))?.[PLAYER_LINKS_KEY];

  it('opens what the GM linked, and what that note links in turn', async () => {
    const note = await ask(idOf('Fireball'));
    expect(note).toMatchObject({ title: 'Fireball', body: 'Boom. See [[#1|Burning]].' });
    const burning = await ask(note?.links?.[0]?.id ?? '');
    expect(burning).toMatchObject({ title: 'Burning', body: 'It burns. Also [[#1|Smoke]].' });
    expect(await ask(burning?.links?.[0]?.id ?? '')).toMatchObject({ title: 'Smoke', body: 'Grey.' });
  });

  it('opens the note an ability is named with, without naming it beside the ability', async () => {
    const key = sheetItemKeys([{ name: '[[Burning Hands]]' }])[0] ?? '';
    expect(await ask(idOf(abilityLinkTarget('actions', key)))).toMatchObject({ body: 'A sheet of flames.' });
  });

  it('tells nothing and opens nothing while the GM has not let players open notes', async () => {
    const id = idOf('Fireball');
    open = false;
    expect(await ask(id)).toBeNull();
    vault.put('Other.md', '');
    await advance(400);
    expect(linksOf()).toEqual({});
  });

  it('opens nothing for a name, a path, an id of nobody\'s, or another player\'s id', async () => {
    for (const id of ['Orlok', 'Orlok.md', '0123456789abcdef01234567']) expect((await ask(id)) ?? null).toBeNull();
    expect(await ask(idOf('Fireball'), BEN)).toBeNull();
    expect(traffic(sentTo(BEN).all())).not.toContain('Boom');
  });

  it('never names a link in a value hidden from the player', () => {
    expect(targets()).not.toContain('Orlok');
    expect(traffic(sentTo(ANA).all())).not.toContain('Orlok');
  });

  it.each([
    ['a link', '[[Orlok]]', 'Orlok'],
    ['a link under other words', '[[Orlok|my friend]]', 'Orlok'],
    ['a link in other letters', '[[ORLOK]]', 'ORLOK'],
    ['an embed', '![[Orlok]]', 'Orlok'],
    ['a Markdown link', '[friend](Orlok.md)', 'Orlok'],
    ['a link a bestiary encodes', '<STATBLOCK-WIKI-LINK>Orlok|x<STATBLOCK-WIKI-LINK>', 'Orlok'],
  ])('keeps %s the player writes as their own, and opens nothing by it', async (_, written, target) => {
    await setField('gear', '[[Fireball|a wand]]', `${written} and [[Fireball|a wand]]`);
    expect(propertiesOf(notes.text(PATH))?.gear).toBe(`${written} and [[Fireball|a wand]]`);
    expect(ownLinks()).toEqual([`[[${target}]]`]);
    expect(targets()).toContain('Fireball');
    expect(targets()).not.toContain(target);
    expect(traffic(sentTo(ANA).all())).not.toContain(SECRET);
  });

  it('does not open a link the player wrote before its note was there, nor one they wrote to a note renamed since', async () => {
    await setField('story', 'Quiet.', 'I serve [[Nobody]].');
    vault.rename('Orlok.md', 'Nobody.md');
    await advance(400);
    expect(targets()).not.toContain('Nobody');
  });

  it('counts a link two entries make together as the player\'s', async () => {
    notes.edit(PATH, NOTE.replace('tags:\n  - Brave', 'tags: Brave'));
    await advance(BOOK_POLL_MS * 2);
    table.from(ANA, { t: 'book-list', op: 'add', key: 'tags', item: '[[Strahd' });
    await advance(BOOK_POLL_MS * 2);
    table.from(ANA, { t: 'book-list', op: 'add', key: 'tags', item: 'the Count]]' });
    await advance(BOOK_POLL_MS * 2);
    expect(targets().filter((target) => target.includes('Strahd'))).toEqual([]);
  });

  it('does not open what the template makes a link of the player\'s words', async () => {
    await setField('patron', 'The Crown', 'Orlok');
    expect(traffic(sentTo(ANA).all())).toContain('Serves [[Orlok]]');
    expect(targets()).not.toContain('Orlok');
  });

  it('refuses a link as the name of an ability, and records one in its text', async () => {
    table.from(ANA, { t: 'book-ability', op: 'add', list: 'actions', after: null, entry: { name: '[[Orlok]]', text: '', parts: {} } });
    table.from(ANA, { t: 'book-ability', op: 'add', list: 'actions', after: null, entry: { name: 'Pray', text: 'To [[Orlok]].', parts: {} } });
    await advance(BOOK_POLL_MS * 2);
    expect(ownLinks()).toEqual(['[[Orlok]]']);
    expect(targets()).not.toContain('Orlok');
    expect(notes.text(PATH)).not.toContain('name: "[[Orlok]]"');
  });

  it('leaves a link of the GM\'s the GM\'s where the player moves it, and closes it once it is gone from the sheet', async () => {
    const id = idOf('Fireball');
    await setField('story', 'Quiet.', 'I carry [[Fireball|a wand]].');
    await setField('gear', '[[Fireball|a wand]]', 'nothing');
    expect(ownLinks()).toBeUndefined();
    expect(await ask(id)).toMatchObject({ title: 'Fireball' });
    await setField('story', 'I carry [[Fireball|a wand]].', 'I carry nothing.');
    expect(await ask(id)).toBeNull();
  });

  it('takes a link off the player\'s list once their text holds it no more', async () => {
    await setField('story', 'Quiet.', 'I serve [[Smoke]].');
    expect(ownLinks()).toEqual(['[[Smoke]]']);
    await setField('story', 'I serve [[Smoke]].', 'I serve nobody.');
    expect(ownLinks()).toBeUndefined();
  });

  it('opens a link the GM writes later', async () => {
    notes.edit(PATH, NOTE.replace('story: Quiet.', 'story: Ask [[Smoke]].'));
    await advance(BOOK_POLL_MS * 2);
    expect(await ask(idOf('Smoke'))).toMatchObject({ body: 'Grey.' });
  });
});
