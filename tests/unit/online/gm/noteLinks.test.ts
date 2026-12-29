import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abilityLinkTarget, parseGmMessage, sheetBase, sheetItemKeys, type BookItem, type LinkedNote, type NoteLinks as SentLinks } from '../../../../src/app/online/protocol/index.ts';
import { BOOK_POLL_MS, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { withItems } from '../../../../src/app/online/gm/book/bookHoldings.ts';
import { EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';
import { PARTY_BOOK } from '../../../../src/app/online/gm/book/partyMoves.ts';
import { setNoteLinkGate } from '../../../../src/app/online/gm/book/noteLinkGate.ts';
import { linksAsWritten, type LinkSource } from '../../../../src/app/online/gm/book/NoteLinks.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { vaultNoteLinks } from '../../../../src/app/plugin/vaultNoteLinks';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { FakeNotes } from './fakeNotes.ts';
import { workspace, stopNow } from './fakeTable.ts';
import { ANA, BEN, BRANNOCH_BOOK, MIRA_BOOK, cave, openTable, traffic, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { propertiesOf, StatblockNotes, templateOf } from './statblockNotes.ts';
import { SECRET, WRITTEN_ANEW } from '../../../helpers/commentNotes.ts';
import { SECRET_NOTES } from '../../noteText/secretNotes.ts';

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
const PLOT = 'Orlok is the true heir.';
const KEY: BookItem = { id: 'e'.repeat(24), name: 'Silver key', type: null, rarity: null, tone: null, price: null, description: 'Opens [[Smoke|the vent]].', properties: [], at: 0 };
const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'gear', label: 'Gear', type: 'text' },
  { key: 'story', label: 'Story', type: 'markdown' },
  { key: 'patron', label: 'Patron', type: 'text' },
  { key: 'tags', label: 'Tags', type: 'list' },
  { key: 'plot', label: 'Plot', type: 'text' },
  { key: 'actions', label: 'Actions', type: 'entries', entry: {} },
  { key: 'feats', label: 'Feats', type: 'entries', entry: {} },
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
  { id: 'list0002', type: 'entries', field: 'feats' },
];
const TEMPLATE: StatblockTemplate = { ...templateOf(FIELDS, BLOCKS), players: { plot: 'hidden', feats: 'read' } };
const NOTE = `---\nstatblock: true\natlas-template: ${TEMPLATE.id}\nname: Brannoch\ngear: "[[Fireball|a wand]]"\nstory: Quiet.\npatron: The Crown\ntags:\n  - Brave\nplot: "[[Orlok]]"\nactions:\n  - name: Cleave\nfeats:\n  - name: "[[Burning Hands]]"\n  - name: "[[GM/Charm|Charm]]"\n---\nBody.\n`;

describe('the notes a player opens by the links on their sheet', () => {
  let heard: () => void;
  let quests: LinkSource[];
  let notes: StatblockNotes;
  let vault: FakeNotes;
  let folders: readonly string[];
  let table: OpenTable;
  let shelf: BookShelf;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    folders = ['Party'];
    heard = () => undefined;
    vault = new FakeNotes({
      [PATH]: NOTE, 'Party/Fireball.md': 'Boom. See [[Burning]].', 'Party/Burning.md': 'It burns. Also [[Smoke]].', 'Party/Smoke.md': 'Grey.', 'Party/Burning Hands.md': 'A sheet of flames.', 'GM/Orlok.md': PLOT, 'GM/Charm.md': PLOT,
    });
    setNoteLinkGate(vaultNoteLinks(vault.app, {
      now: () => folders,
      onChange: (listener) => {
        heard = listener;
        return () => undefined;
      },
    }));
    notes = new StatblockNotes().install();
    notes.put(PATH, TEMPLATE, NOTE);
    quests = [];
    setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => quests, onChange: () => () => undefined });
    shelf = new BookShelf();
    shelf.keep(BRANNOCH_BOOK, withItems(EMPTY_BOOK, [KEY])!);
    table = await openTable(shelf, PLAYERS);
    table.tab.store.set(cave({ brannoch: { statblockPath: PATH } }));
    await advance(REFUSAL_BOOK_MS);
  });

  afterEach(() => {
    stopNow(table.online);
    setNoteLinkGate(null);
    setQuestGate(null);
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

  it('opens what the GM linked, and what that note links in turn', async () => {
    const note = await ask(idOf('Fireball'));
    expect(note).toMatchObject({ title: 'Fireball', body: 'Boom. See [[#1|Burning]].' });
    const burning = await ask(note?.links?.[0]?.id ?? '');
    expect(burning).toMatchObject({ title: 'Burning', body: 'It burns. Also [[#1|Smoke]].' });
    expect(await ask(burning?.links?.[0]?.id ?? '')).toMatchObject({ title: 'Smoke', body: 'Grey.' });
  });

  it('opens the note an ability is named with, and names it to nobody', async () => {
    // An ability they only read goes by the words it shows.
    const [hands = '', charm = ''] = sheetItemKeys([{ name: 'Burning Hands' }, { name: 'Charm' }]);
    expect(await ask(idOf(abilityLinkTarget('feats', hands)))).toMatchObject({ body: 'A sheet of flames.' });
    expect(idOf(abilityLinkTarget('feats', charm))).toBe('');
    expect(targets()).toEqual(['Fireball', abilityLinkTarget('feats', hands)]);
    expect(traffic(sentTo(ANA).all())).not.toContain('GM/Charm');
  });

  it('posts a spell that is a link with the whole of its note, however long, for all to read', async () => {
    const whole = `Flames. ${'word '.repeat(700)}End of [[Smoke|it]].`;
    vault.put('Party/Burning Hands.md', whole);
    await advance(400);
    const [hands = ''] = sheetItemKeys([{ name: 'Burning Hands' }]);
    table.from(ANA, { t: 'log-post', of: { kind: 'ability', list: 'feats', key: hands } });
    await advance(20);
    expect(traffic(sentTo(BEN).all())).toContain('word End of it.');
  });

  it('opens nothing outside the open folders, whoever wrote the link, and says no more of it than of a note that is not there', async () => {
    await setField('gear', '[[Fireball|a wand]]', '[[Orlok]], [him](GM/Orlok.md), ![[Orlok]], [[Nobody]] and [[Smoke]]');
    expect(targets().filter((target) => !target.startsWith('|'))).toEqual(['Smoke']);
    expect(await ask(idOf('Smoke'))).toMatchObject({ body: 'Grey.' });
    expect(propertiesOf(notes.text(PATH))?.gear).toBe('[[Orlok]], [him](GM/Orlok.md), ![[Orlok]], [[Nobody]] and [[Smoke]]');
    expect(traffic(sentTo(ANA).all())).not.toContain(PLOT);
  });

  it('forgets an item with its links the moment its player deletes it, and posts it no more', async () => {
    expect(linksOf().items?.map((link) => link.target)).toEqual(['Smoke']);
    const post = { t: 'log-post', of: { kind: 'item', id: KEY.id } };
    table.from(ANA, post);
    await advance(20);
    expect(traffic(sentTo(ANA).all())).toContain('Opens the vent.');
    // What the post changed is told before the item goes
    await advance(400);
    const since = table.pages.mark();
    table.from(ANA, { t: 'book-item-delete', id: KEY.id });
    await advance(400);
    table.from(ANA, post);
    await advance(20);
    expect(linksOf().items).toBeUndefined();
    expect(traffic(sentTo(ANA).since(since))).not.toContain('the vent');
  });

  it('opens the links of what the party carries for everyone, who may post it too', async () => {
    const rope: BookItem = { ...KEY, id: 'f'.repeat(24), name: 'Rope', description: 'Burnt by [[Burning|a dragon]].' };
    shelf.keep(PARTY_BOOK, withItems(EMPTY_BOOK, [rope])!);
    table.from(BEN, { t: 'book-parts', parts: [], bag: true });
    await advance(400);
    expect(linksOf(BEN).items?.map((link) => link.target)).toEqual(['Burning']);
    table.from(BEN, { t: 'log-post', of: { kind: 'item', id: rope.id } });
    await advance(20);
    expect(traffic(sentTo(ANA).all())).toContain('Burnt by a dragon.');
  });

  describe('once the item a link stands in is another\'s', () => {
    const wand: BookItem = { ...KEY, id: 'f'.repeat(24), name: 'Wand', description: 'Casts [[Fireball]].' };
    /** Ben's Mira holds the wand; Ben read its note and the one it leads to, by these ids. */
    let read: { readonly fireball: string; readonly burning: string };
    const leave = (): void => table.relay.outbox.leave(BEN);
    const comeBack = async (): Promise<void> => {
      table.relay.outbox.join({ id: BEN, name: 'Ben' });
      await advance(REFUSAL_BOOK_MS);
    };
    const giveToAna = (): void => {
      shelf.keep(MIRA_BOOK, EMPTY_BOOK);
      shelf.keep(BRANNOCH_BOOK, withItems(EMPTY_BOOK, [KEY, wand])!);
    };

    beforeEach(async () => {
      shelf.keep(MIRA_BOOK, withItems(EMPTY_BOOK, [wand])!);
      leave();
      await comeBack();
      const fireball = linksOf(BEN).items?.[0]?.id ?? '';
      const burning = (await ask(fireball, BEN))?.links?.[0]?.id ?? '';
      expect(await ask(burning, BEN)).toMatchObject({ title: 'Burning' });
      read = { fireball, burning };
    });

    it('while its player is away, their page hears that it has no links, and neither its note nor those behind it open for them', async () => {
      leave();
      giveToAna();
      const since = table.pages.mark();
      await comeBack();
      expect(sentTo(BEN).since(since).filter(({ t }) => t === 'book-links')).toEqual([{ t: 'book-links', links: {} }]);
      expect(await ask(read.fireball, BEN)).toBeNull();
      expect(await ask(read.burning, BEN)).toBeNull();
      expect(await ask(read.fireball, ANA)).toMatchObject({ title: 'Fireball' });
    });

    it('opens no more by its old id from the moment its player let it go', async () => {
      table.from(BEN, { t: 'book-item-delete', id: wand.id });
      expect(await ask(read.fireball, BEN)).toBeNull();
      expect(await ask(read.burning, BEN)).toBeNull();
    });

    it('is asked for by nobody who was not sent it: an id is no key', async () => {
      const hands = linksOf(ANA).sheet?.find((link) => link.target !== 'Fireball')?.id ?? '';
      expect(await ask(hands, ANA)).toMatchObject({ title: 'Burning Hands' });
      expect(await ask(hands, BEN)).toBeNull();
    });

    it('goes on from the note that is open on a page whose connection was lost for a moment', async () => {
      leave();
      await comeBack();
      expect(await ask(read.burning, BEN)).toMatchObject({ title: 'Burning' });
    });
  });

  it('opens no link that two quests write alike and only one of them may open', async () => {
    vault.put('GM/Quests/One.md', '');
    vault.put('Party/Quests/Two.md', '');
    quests = [{ source: 'GM/Quests/One.md', targets: [['Boss', 'GM/Orlok'], ['Smoke', 'Smoke']] }, { source: 'Party/Quests/Two.md', targets: [['Boss', 'Party/Smoke'], ...linksAsWritten('[[Smoke]]')] }];
    heard();
    await advance(400);
    expect(linksOf().quests?.map((link) => link.target)).toEqual(['Smoke']);
    expect(linksOf(BEN).quests).toEqual(linksOf().quests);
  });

  it('writes nothing of its own into the character\'s note, however fast two edits follow', async () => {
    table.from(ANA, { t: 'book-field', key: 'story', base: sheetBase('Quiet.'), value: 'I serve [[Orlok]].' });
    table.from(ANA, { t: 'book-field', key: 'patron', base: sheetBase('The Crown'), value: '[[Orlok]]' });
    await advance(BOOK_POLL_MS * 2);
    expect(Object.keys(propertiesOf(notes.text(PATH)) ?? {})).toEqual(Object.keys(propertiesOf(NOTE) ?? {}));
    expect(targets().join()).not.toContain('Orlok');
    expect(traffic(sentTo(ANA).all())).not.toContain(PLOT);
  });

  it.each([['a name', 'Orlok'], ['a path', 'GM/Orlok.md'], ['an id of nothing', '0123456789abcdef01234567']])('opens nothing for %s in place of an id', async (_, id) => {
    expect((await ask(id)) ?? null).toBeNull();
  });

  it('never names a link in a value hidden from the player', () => {
    expect(targets()).not.toContain('Orlok');
    expect(traffic(sentTo(ANA).all())).not.toContain('Orlok');
  });

  it.each<[string, () => void]>([
    ['the folder is closed', () => {
      folders = [];
      heard();
    }],
    ['the note is moved out of it', () => vault.rename('Party/Fireball.md', 'GM/Fireball.md')],
    ['the note is gone', () => vault.remove('Party/Fireball.md')],
  ])('opens nothing by an old id once %s, at once, and tells the page', async (_, change) => {
    const id = idOf('Fireball');
    change();
    expect(await ask(id)).toBeNull();
    await advance(400);
    expect(targets()).not.toContain('Fireball');
  });

  it('opens no note by an old id for what the note it was found in links no more, once that one\'s folder is closed', async () => {
    const burning = (await ask(idOf('Fireball')))?.links?.[0]?.id ?? '';
    vault.put('Party/Fireball.md', 'Boom.');
    vault.rename('Party/Burning.md', 'GM/Burning.md');
    vault.put('GM/Burning.md', PLOT);
    expect(await ask(burning)).toBeNull();
  });

  it('opens a link written later, and one whose note comes into an open folder', async () => {
    notes.edit(PATH, NOTE.replace('story: Quiet.', 'story: Ask [[Smoke]] and [[Orlok]].'));
    await advance(BOOK_POLL_MS * 2);
    expect(await ask(idOf('Smoke'))).toMatchObject({ body: 'Grey.' });
    vault.rename('GM/Orlok.md', 'Party/Orlok.md');
    await advance(400);
    expect(await ask(idOf('Orlok'))).toMatchObject({ body: PLOT });
  });

  it.each(Object.entries(WRITTEN_ANEW).slice(0, 2))('sends nothing of the GM\'s in any note a player opens, nor the vault\'s names: %s', async (_, anew) => {
    SECRET_NOTES.forEach(({ text }, index) => vault.put(`Party/Case ${index}.md`, anew(text)));
    notes.edit(PATH, NOTE.replace('story: Quiet.', `story: "${SECRET_NOTES.map((_, index) => `[[Case ${index}]]`).join(' ')}"`));
    await advance(BOOK_POLL_MS * 2);
    for (const [index, { name, shown }] of SECRET_NOTES.entries()) {
      await advance(1000);
      const note = await ask(idOf(`Case ${index}`));
      expect(note, name).toMatchObject({ title: `Case ${index}` });
      const seen = JSON.stringify(note);
      expect(seen, name).not.toContain(SECRET);
      for (const words of shown) expect(note?.body, name).toContain(words);
    }
  });
});
