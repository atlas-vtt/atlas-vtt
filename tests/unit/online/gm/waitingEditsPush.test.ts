import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requests } from '../../../mocks/obsidian';
import type { HandedWrite } from '../../../../src/app/online/protocol/index.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { BOOK_WRITE_MS } from '../../../../src/app/online/gm/book/campaignBookSource.ts';
import { ownBookOf } from '../../../../src/app/online/gm/book/playerWritings.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, BRANNOCH, openTable, writable, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { filedBooks, WaitingRelay } from './waitingRelay.ts';
import { ANA_DEVICE, BEN_DEVICE, filedAtStart, MIRA_BOOK, OWNERS, PLAYERS } from './waitingHarness.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null { return null; }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const step = (n: number): HandedWrite => ({ seq: 100 + n, edit: { t: 'book-resource', key: 'hp', add: -1, by: ANA_DEVICE, n } });
const coins = (n: number): HandedWrite => ({ seq: 200 + n, edit: { t: 'book-purse', from: [], purse: [{ name: 'Gold', amount: 5 }], by: BEN_DEVICE, n } });

describe('writes pushed to the GM at an open table', () => {
  let relay: WaitingRelay;
  let table: OpenTable;
  let disk: ReturnType<typeof filedAtStart>;
  let written: string[];
  let shelf: BookShelf;
  let saves: string[];
  const hp = (): number | undefined => table.tab.store.getState().objects.tokens[BRANNOCH]?.resources?.hp?.current;
  const push = (player: string, ...writes: HandedWrite[]): void => table.relay.outbox.waitingEdits(relay.push(player, writes));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    relay = new WaitingRelay();
    relay.put(ANA, []);
    relay.put(BEN, []);
    disk = filedAtStart();
    written = [];
    saves = [];
    shelf = new BookShelf(filedBooks(disk, (name) => written.push(name)));
    requests.answer = async (request) => {
      if (request.method === 'PUT' && typeof request.body === 'string') saves.push(request.body);
      return relay.answer(request) ?? { status: 204, json: null };
    };
    workspace.leaves = [];
    workspace.presented = null;
    setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => [], onChange: () => () => undefined });
    table = await openTable(shelf, PLAYERS, OWNERS, PLAYERS, { brannoch: { assetId: 'lib-brannoch' }, mira: { assetId: MIRA_BOOK } });
    writable(table.tab);
    for (const { id } of PLAYERS) table.from(id, { t: 'book-parts', bag: true, list: id === ANA ? ANA_DEVICE : BEN_DEVICE });
    await advance(5_000);
  });

  afterEach(() => {
    table.online.stop();
    table.online.stop();
    requests.answer = null;
    setQuestGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows each step immediately and answers before the sheet, with one save and no whole book', async () => {
    const mark = table.pages.mark();
    push(ANA, step(1));
    expect(hp()).toBe(6);
    await advance(200);
    push(ANA, step(2));
    expect(hp()).toBe(5);
    expect(disk.get(ownBookOf(ANA))).toBeUndefined();
    await advance(BOOK_WRITE_MS);
    expect(relay.asked).toEqual(['collect', `settle ${ANA} 101:taken 102:taken`]);
    expect(written.filter((name) => name === 'disk')).toHaveLength(1);
    expect(table.pages.of(ANA).since(mark, 'book-taken', 'book-sheet', 'book').map(({ t }) => t)).toEqual(['book-taken', 'book-sheet', 'book-taken', 'book-sheet']);
  });

  it.each(['a0a0a0a0', undefined])('sends the whole book after another device writes when the page named %s', async (list) => {
    table.from(BEN, { t: 'book-parts', bag: true, list });
    const mark = table.pages.mark();
    push(BEN, coins(1));
    await advance(100);
    const page = table.pages.of(BEN);
    expect(page.since(mark, 'book-taken', 'book').map(({ t }) => t)).toEqual(['book-taken', 'book']);
    expect(page.last('book')).toMatchObject({ taken: [[BEN_DEVICE, 1, 'taken']], book: { purse: [{ name: 'Gold', amount: 15 }] } });
  });

  it('answers before the correcting bag, including while a previous settlement waits for its answer', async () => {
    const mark = table.pages.mark();
    const { promise, resolve } = Promise.withResolvers<void>();
    requests.answer = async (request) => {
      if (request.url.endsWith('/settle')) await promise;
      return relay.answer(request) ?? { status: 204, json: null };
    };
    push(BEN, coins(1));
    await advance(BOOK_WRITE_MS);
    push(BEN, coins(2));
    expect(shelf.of(MIRA_BOOK).purse[0]?.amount).toBe(20);
    expect(disk.get(MIRA_BOOK)?.purse[0]?.amount).toBe(15);
    resolve();
    await advance(BOOK_WRITE_MS);
    expect(relay.settledOf(BEN)).toEqual({ 201: 'taken', 202: 'taken' });
    expect(table.pages.of(BEN).since(mark, 'book-taken', 'book-bag', 'book').map(({ t }) => t)).toEqual(['book-taken', 'book-bag', 'book-taken', 'book-bag']);
  });

  it('collects a missed push before the next and ignores the earlier places of a late collect', async () => {
    relay.push(ANA, [step(1)]);
    push(ANA, step(2));
    expect(hp()).toBe(7);
    await advance(100);
    expect(hp()).toBe(5);
    const { promise, resolve } = Promise.withResolvers<void>();
    requests.answer = async (request) => {
      const result = relay.answer(request);
      if (request.url.endsWith('/collect')) await promise;
      return result ?? { status: 204, json: null };
    };
    table.relay.outbox.waitingEdits();
    push(ANA, step(3));
    expect(hp()).toBe(4);
    resolve();
    await advance(100);
    push(ANA, step(4));
    expect(hp()).toBe(3);
    await advance(BOOK_WRITE_MS);
    expect(table.pages.of(ANA).all('book-taken').map(({ n }) => n)).toEqual([1, 2, 3, 4]);
    expect(relay.asked.filter((name) => name === 'collect')).toHaveLength(3);
  });

  it('waits for the failure to settle, skips its dependants in later pushes and lets the other player go on', async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    requests.answer = async (request) => {
      if (request.url.endsWith('/settle')) await promise;
      return relay.answer(request) ?? { status: 204, json: null };
    };
    const mark = table.pages.mark();
    push(BEN, { ...coins(1), edit: { ...coins(1).edit, on: 'wrong~0' } });
    await advance(100);
    expect(disk.get(ownBookOf(BEN))?.taken).toEqual([[BEN_DEVICE, 1, 'both']]);
    push(BEN, { ...coins(2), needs: [{ by: BEN_DEVICE, n: 1 }] });
    const later = relay.push(BEN, [{ ...coins(3), needs: [{ by: BEN_DEVICE, n: 2 }] }, coins(4)]);
    push(ANA, step(1));
    expect(hp()).toBe(6);
    expect(shelf.of(MIRA_BOOK).purse[0]?.amount).toBe(10);
    resolve();
    await advance(100);
    table.relay.outbox.waitingEdits(later);
    await advance(BOOK_WRITE_MS);
    expect(disk.get(MIRA_BOOK)?.purse[0]?.amount).toBe(15);
    expect(relay.settledOf(BEN)).toEqual({ 201: 'both', 202: 'both', 203: 'both', 204: 'taken' });
    expect(table.pages.of(BEN).since(mark, 'book-taken', 'book').map(({ t }) => t)).toEqual(['book-taken', 'book', 'book-taken']);
  });

  it('says of a write it did not make that it failed, also where a list begun anew brings it again after a later one', async () => {
    push(BEN, { ...coins(1), edit: { ...coins(1).edit, on: 'wrong~0' } });
    await advance(BOOK_WRITE_MS);
    push(BEN, coins(2));
    await advance(BOOK_WRITE_MS);
    push(BEN, { ...coins(1), seq: 303 }, { ...coins(3), seq: 304, needs: [{ by: BEN_DEVICE, n: 1 }] }, { ...coins(4), seq: 305 });
    await advance(2 * BOOK_WRITE_MS);
    expect(relay.settledOf(BEN)).toEqual({ 201: 'both', 202: 'taken', 303: 'both', 304: 'both', 305: 'taken' });
    expect(disk.get(MIRA_BOOK)?.purse[0]?.amount).toBe(20);
  });

  it('waits longer between failed settlements and returns to the ordinary pause after success', async () => {
    let attempts = 0;
    requests.answer = async (request) => {
      if (request.url.endsWith('/settle') && ++attempts < 4) return { status: 503, json: null };
      return relay.answer(request) ?? { status: 204, json: null };
    };
    push(BEN, coins(1));
    await advance(BOOK_WRITE_MS * 4);
    expect(attempts).toBe(3);
    expect(relay.settledOf(BEN)).toEqual({});
    await advance(BOOK_WRITE_MS * 4);
    expect(relay.settledOf(BEN)).toEqual({ 201: 'taken' });
    push(BEN, coins(2));
    await advance(BOOK_WRITE_MS);
    expect(relay.settledOf(BEN)).toEqual({ 201: 'taken', 202: 'taken' });
    expect(disk.get(MIRA_BOOK)?.purse[0]?.amount).toBe(20);
  });

  it('can save the book once on disk and repeat a lost settlement without counting coins again', async () => {
    let lost = true;
    requests.answer = async (request) => {
      const result = relay.answer(request);
      if (lost && request.url.endsWith('/settle')) {
        lost = false;
        return { status: 503, json: null };
      }
      if (request.method === 'PUT' && typeof request.body === 'string') saves.push(request.body);
      return result ?? { status: 204, json: null };
    };
    push(BEN, coins(1));
    await advance(BOOK_WRITE_MS);
    table.relay.outbox.leave(BEN);
    await advance(100);
    expect(saves.join('')).toContain(BEN_DEVICE);
    await advance(BOOK_WRITE_MS);
    expect(relay.asked).toEqual(['collect', `settle ${BEN} 201:taken`, `settle ${BEN} 201:taken`]);
    expect(disk.get(MIRA_BOOK)?.purse[0]?.amount).toBe(15);
  });

  it('keeps unsaved stamps off the relay when a player leaves and saves their book at the end', async () => {
    push(BEN, coins(1));
    table.relay.outbox.leave(BEN);
    await advance(100);
    expect(saves.join('')).not.toContain(BEN_DEVICE);
    table.online.stop();
    await advance(100);
    expect(relay.settledOf(BEN)).toEqual({ 201: 'taken' });
    expect(disk.get(MIRA_BOOK)?.purse[0]?.amount).toBe(15);
    expect(saves.join('')).toContain(BEN_DEVICE);
  });
});
