import { describe, expect, it, vi } from 'vitest';
import { GM_AUTHOR, LOG_REACTIONS, MAX_POST_TEXT, parseLogEntry, parseLogPost, type AbilityEntry, type BookItem, type BookStatblock, type PostedCard } from '../../../../src/app/online/protocol/index.ts';
import { LogPosts, POST_BURST } from '../../../../src/app/online/gm/book/LogPosts.ts';
import { readSavedLog } from '../../../../src/app/online/gm/log/logEntries.ts';
import { TableLog } from '../../../../src/app/online/gm/log/TableLog.ts';
import type { DrawnStatblock } from '../../../../src/app/online/gm/book/statblockSheet.ts';
import { plainPost } from '../../../../src/app/online/tableLog/postText.ts';
import { ANA, BEN } from './bookTableHarness.ts';

const ITEM: BookItem = { id: 'a'.repeat(24), name: 'Silver key', type: 'Trinket', rarity: 'Rare', tone: 'rare', price: '5 gp', description: 'Opens [[Crypts/Lower vault|a door]]. ![[key.png]]', properties: [{ label: 'Weight', value: 'light' }], at: 0 };
const CARA = 'cara'.repeat(5);
/** An item in place of the usual one, for one test. */
const ITEM_TEXTS = new Map<string, BookItem>();
const WHOLE = `Long. ${'word '.repeat(400)}End.`;
const ref = { hash: 'b'.repeat(64), size: 9, mime: 'text/markdown', id: 'c'.repeat(64) };

const entry = (key: string, name: string, text: AbilityEntry['text'], parts: AbilityEntry['parts'] = {}): AbilityEntry => ({ key, name, text, parts });

function drawn(): DrawnStatblock {
  const statblock = {
    editable: true, displayName: null, sigils: {}, blocks: [],
    abilities: [{
      id: 'list', name: 'Actions', access: 'edit', parts: [{ key: 'cost', label: 'Cost', type: 'text' }, { key: 'level', label: 'Level', type: 'number' }],
      tabs: [{ label: null, list: 'actions', entries: [
        entry('1~0', 'Cleave', { opening: 'Hits **twice**. See [[NPCs/Orlok|the master]]. %%weak to cold%%' }, { cost: 'Action', level: 3 }),
        entry('2~0', 'Tale', { opening: 'Long.', whole: ref }),
        entry('3~0', 'Fireball', { opening: '' }),
      ] }],
    }],
  } as unknown as BookStatblock;
  return { statblock, texts: [{ ref, bytes: new TextEncoder().encode(WHOLE).slice() }] };
}

function table(): { posts: LogPosts; posted: { who: string; card: PostedCard; to?: readonly string[] }[]; clock: { now: number } } {
  const posted: { who: string; card: PostedCard; to?: readonly string[] }[] = [];
  const clock = { now: 0 };
  const posts = new LogPosts({
    now: () => clock.now,
    statblock: (player) => (player === ANA ? drawn() : null),
    items: (player) => (player === ANA ? [ITEM_TEXTS.get(player) ?? ITEM] : []),
    linkedText: (_player, target) => Promise.resolve(target === '|actions|3~0' ? 'Boom, says [[#1|the book]].' : null),
    posted: (who, card, to) => posted.push({ who, card, ...(to !== undefined && { to }) }),
  });
  return { posts, posted, clock };
}

const ability = (key: string): object => ({ t: 'log-post', of: { kind: 'ability', list: 'actions', key } });

describe('what a player posts to the log', () => {
  it('is the ability as their sheet has it, links as their words and without the GM\'s comments', async () => {
    const { posts, posted } = table();
    expect(posts.receive(ANA, ability('1~0'))).toBe(true);
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ who: ANA, card: { title: 'Cleave', meta: 'Action · Level 3', body: 'Hits **twice**. See the master.' } });
  });

  it('names no place of the vault, however its links and tags are written', async () => {
    const { posts, posted } = table();
    const text = 'Look: ![map](GM/SECRET (1)/boss.png) ok. [[GM/[SECRET]/x|him]] <img src="GM/SECRET.png" alt="SECRET"> [1]: GM/SECRET/i.md';
    ITEM_TEXTS.set(ANA, { ...ITEM, name: '[[GM/[SECRET]/x|Key]]', description: text });
    posts.receive(ANA, { t: 'log-post', of: { kind: 'item', id: ITEM.id } });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    ITEM_TEXTS.clear();
    expect(posted[0]?.card).toMatchObject({ title: 'Key', body: expect.stringMatching(/^Look: {2}ok\. him\s+\*\*Weight/) as unknown });
    expect(JSON.stringify(posted)).not.toContain('SECRET');
  });

  it('has the whole of a long text, and the text of the note a name links', async () => {
    const { posts, posted } = table();
    posts.receive(ANA, ability('2~0'));
    posts.receive(ANA, ability('3~0'));
    await vi.waitFor(() => expect(posted).toHaveLength(2));
    expect(posted.map(({ card }) => card.body)).toEqual([WHOLE, 'Boom, says the book.']);
  });

  it('cuts a text longer than a post at a word, and says so', async () => {
    for (const length of [MAX_POST_TEXT + 500, MAX_POST_TEXT * 5]) {
      const long = 'word '.repeat(length / 5);
      const posted: PostedCard[] = [];
      const posts = new LogPosts({ now: () => 0, statblock: () => drawn(), items: () => [], linkedText: () => Promise.resolve(long), posted: (_who, card) => posted.push(card) });
      posts.receive(ANA, ability('3~0'));
      await vi.waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0]?.body).toMatch(/^(word )+word…$/);
      expect(posted[0]?.body.length).toBeGreaterThan(MAX_POST_TEXT - 10);
      expect(parseLogEntry({ id: 'a'.repeat(24), at: 0, who: ANA, name: 'Ana', kind: 'post', ...posted[0] })).not.toBeNull();
    }
  });

  it('is an item with its properties and price', async () => {
    const { posts, posted } = table();
    posts.receive(ANA, { t: 'log-post', of: { kind: 'item', id: ITEM.id } });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]?.card).toEqual({ title: 'Silver key', meta: 'Trinket · Rare · 5 gp', body: 'Opens a door.\n\n**Weight** light' });
  });

  it('is nothing for what the player was not sent, words of their own, or more than their rate', async () => {
    const { posts, posted, clock } = table();
    posts.receive(BEN, ability('1~0'));
    posts.receive(ANA, ability('9~0'));
    posts.receive(ANA, { t: 'log-post', of: { kind: 'ability', list: 'actions' }, title: 'I win' });
    clock.now = 60_000;
    for (let n = 0; n < POST_BURST + 3; n += 1) posts.receive(ANA, ability('1~0'));
    await vi.waitFor(() => expect(posted).toHaveLength(POST_BURST));
    expect(posted.every(({ card }) => card.title === 'Cleave')).toBe(true);
    expect(posts.receive(ANA, { t: 'chat', text: 'hi' })).toBe(false);
    expect(parseLogPost({ t: 'log-post', of: { kind: 'item', id: '../x' } })).toBeNull();
  });
});

describe('whom a post is for', () => {
  const item = { t: 'log-post', of: { kind: 'item', id: ITEM.id } };

  it('goes to the log with the post, and is everyone only where none is named', async () => {
    const { posts, posted } = table();
    posts.receive(ANA, { ...item, to: ['gm', BEN] });
    posts.receive(ANA, item);
    await vi.waitFor(() => expect(posted).toHaveLength(2));
    expect(posted.map(({ to }) => to)).toEqual([['gm', BEN], undefined]);
  });

  it('is no post where it cannot be read, never one for everyone', () => {
    for (const to of [[], null, 'gm', 'all', [BEN, BEN], ['nobody'], [BEN, 3], { 0: BEN }]) expect(parseLogPost({ ...item, to }), JSON.stringify(to)).toBeNull();
  });
});

describe('a post in the table\'s log', () => {
  const log = (more: readonly string[] = []): { log: TableLog; sent: object[]; told: { body: object; to: string | undefined }[] } => {
    const sent: object[] = [];
    const told: { body: object; to: string | undefined }[] = [];
    let ids = 0;
    const made = new TableLog({
      send: (body, to) => void (sent.push(body), told.push({ body, to })), clock: () => 5, now: () => 0, randomId: () => (ids += 1).toString(16).padStart(24, '0'), nameOf: (player) => (player === ANA ? 'Ana' : player === BEN ? 'Ben' : 'Cara'),
      setTimer: () => 0, clearTimer: () => undefined, changed: () => undefined,
    });
    made.welcome([{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }, ...more.map((id) => ({ id, name: 'Cara' }))]);
    return { log: made, sent, told };
  };

  it('goes to everyone under its player\'s name, comes back after a reload, and only its player or the GM takes it out', () => {
    const { log: table, sent } = log();
    table.posted(ANA, { title: 'Cleave', body: 'Hits twice.' });
    const posted = table.entries().at(-1);
    expect(posted).toMatchObject({ kind: 'post', who: ANA, name: 'Ana', title: 'Cleave', body: 'Hits twice.' });
    expect(sent).toContainEqual({ t: 'log-entry', entry: posted });
    expect(parseLogEntry(JSON.parse(JSON.stringify(posted)))).toEqual(posted);
    table.receive(BEN, { t: 'chat-delete', id: posted?.id });
    expect(table.entries().at(-1)).toBe(posted);
    table.receive(ANA, { t: 'chat-delete', id: posted?.id });
    expect(table.entries()).not.toContain(posted);
  });

  it('for some goes to them and its player, and to nobody else: not the GM, not who joins, not as it changes or goes', () => {
    const { log: table, told } = log([CARA]);
    const heard: unknown[] = [];
    table.listen((entry) => heard.push(entry));
    const before = told.length;
    table.posted(ANA, { title: 'Cursed ring', body: 'It whispers.' }, [BEN]);
    const posted = table.entries().at(-1);
    expect(posted).toMatchObject({ kind: 'post', title: 'Cursed ring', to: [BEN] });
    const id = posted?.id;
    // Nobody else can react to it, answer it so that it is quoted, or take it out
    table.receive(CARA, { t: 'react', id, emoji: LOG_REACTIONS[0], on: true });
    table.receive(CARA, { t: 'chat', text: 'What is it?', reply: id });
    table.receive(CARA, { t: 'chat-delete', id });
    table.remove(id ?? '');
    table.receive(BEN, { t: 'react', id, emoji: LOG_REACTIONS[0], on: true });
    // An answer to it is for the same people
    table.receive(BEN, { t: 'chat', text: 'Do not wear it.', reply: id });
    for (const player of [ANA, BEN, CARA]) table.resend(player);
    table.receive(ANA, { t: 'chat-delete', id });
    expect(table.entries().some((entry) => entry.kind === 'post')).toBe(false);

    const words = /Cursed ring|whispers|Do not wear/;
    const since = told.slice(before);
    expect(since.filter(({ to, body }) => words.test(JSON.stringify(body)) && to !== ANA && to !== BEN)).toEqual([]);
    expect(since.filter(({ to, body }) => to !== ANA && to !== BEN && JSON.stringify(body).includes('log-remove'))).toEqual([]);
    expect(new Set(since.filter(({ body }) => words.test(JSON.stringify(body))).map(({ to }) => to))).toEqual(new Set([ANA, BEN]));
    expect(JSON.stringify(heard)).not.toMatch(words);
  });

  it('for the GM alone is read by the GM and its player', () => {
    const { log: table, told } = log();
    const heard: { kind: string }[] = [];
    table.listen((entry) => heard.push(entry));
    table.posted(ANA, { title: 'Cursed ring', body: '' }, [GM_AUTHOR]);
    expect(heard.map(({ kind }) => kind)).toEqual(['post']);
    expect(told.filter(({ body }) => JSON.stringify(body).includes('Cursed')).map(({ to }) => to)).toEqual([ANA]);
  });

  it('for players who left meanwhile is for who is left of them, and for none is not posted', () => {
    const { log: table } = log();
    table.posted(ANA, { title: 'Cleave', body: '' }, [CARA, BEN, ANA]);
    expect(table.entries().at(-1)).toMatchObject({ title: 'Cleave', to: [BEN] });
    const before = table.entries().length;
    table.posted(ANA, { title: 'Tale', body: '' }, [CARA]);
    table.posted(ANA, { title: 'Tale', body: '' }, [ANA]);
    expect(table.entries()).toHaveLength(before);
  });

  it('for some is kept for them, in a form an Atlas that reads no names leaves out', () => {
    const { log: table } = log();
    table.posted(ANA, { title: 'Cleave', body: 'Hits twice.' }, [BEN]);
    table.posted(ANA, { title: 'Tale', body: '' });
    const kept = JSON.parse(JSON.stringify(table.saved())) as { entries: Record<string, unknown>[] };
    expect(kept.entries.map((each) => (parseLogEntry(each) as { title?: string } | null)?.title ?? null).filter((title) => title !== null)).toEqual(['Tale']);
    expect(readSavedLog(kept).entries.filter((each) => each.kind === 'post')).toEqual(table.entries().filter((each) => each.kind === 'post'));
    const nameless = kept.entries.map(({ to: _to, ...each }) => each);
    expect(readSavedLog({ entries: nameless }).entries.filter((each) => each.kind === 'post')).toHaveLength(1);
  });

  it('is not kept longer than a page reads', () => {
    const { log: table } = log();
    const before = table.entries().length;
    table.posted(ANA, { title: 'Cleave', body: 'x'.repeat(MAX_POST_TEXT + 1) });
    expect(table.entries()).toHaveLength(before);
  });
});

describe('a post in the GM\'s log', () => {
  it('loses its tags and marks, and keeps what is only compared', () => {
    expect(plainPost('## Pool\n- **AC** < 15 deals > 10 <input type="checkbox"/>\n  - <b>half</b>')).toBe('Pool\n• AC < 15 deals > 10 \n  • half');
  });
});
