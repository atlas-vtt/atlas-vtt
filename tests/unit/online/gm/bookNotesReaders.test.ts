import { parseGmMessage, shareOf, type BookSharedMessage, type WritingShare } from '../../../../src/app/online/protocol/index.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { ANA, ANA_OWN, BEN, CAL, keptBooks, openTable, traffic, type KeptBooks, type OpenTable } from './bookTableHarness.ts';
import { workspace, stopNow } from './fakeTable.ts';
import { advanceSettled as advance } from './settled.ts';

// The GM's marks draw with PIXI over Atlas's canvas, which a table of books has no use for.
vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerDrags(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }, { id: CAL, name: 'Cal' }];
const GONE = 'gonegonegonegonegone';
const DEE = 'deedeedeedeedeedeede';
const PHONE = '0a1b2c3d';
const PARTS = { t: 'book-parts', tiles: true, fog: true, bag: true, shared: true };
const id = (count: number): string => count.toString(16).padStart(24, '0');
const note = (count: number, title: string, body = 'Text'): object => ({ t: 'book-note', note: { id: id(count), title, body } });
const pin = (count: number, title: string): object => ({ t: 'book-pin', pin: { id: id(count), x: 0.5, y: 0.5, kind: 'danger', title, body: '' } });
const share = (kind: 'note' | 'pin', count: number, how: WritingShare | null): object => ({ t: 'book-share', kind, id: id(count), with: how });

let kept: KeptBooks;
let table: OpenTable;

function shared(player: string): BookSharedMessage | undefined {
  const sent = table.pages.of(player).all('book-shared').at(-1);
  return sent === undefined ? undefined : (parseGmMessage(sent) as BookSharedMessage);
}
const titles = (player: string): string[] => [...(shared(player)?.notes ?? []), ...(shared(player)?.pins ?? [])].map(({ title }) => title);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  vi.stubGlobal('window', globalThis);
  workspace.leaves = [];
  workspace.presented = null;
  kept = keptBooks();
  table = await openTable(new BookShelf(kept), PLAYERS, undefined, PLAYERS, { brannoch: { assetId: 'lib-brannoch' }, mira: { assetId: 'lib-mira' } });
  for (const player of [ANA, BEN, CAL]) table.from(player, PARTS);
  await advance(500);
});
afterEach(() => {
  stopNow(table.online);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a note or pin shared with players by name', () => {
  it('reaches those it names and nobody else, not even what it says of who else reads it', async () => {
    table.from(ANA, note(1, 'For Ben', 'BENONLY'));
    table.from(ANA, share('note', 1, shareOf([BEN])));
    table.from(ANA, pin(2, 'For Cal and the GM'));
    table.from(ANA, share('pin', 2, shareOf(['gm', CAL])));
    table.from(ANA, note(3, 'For both'));
    table.from(ANA, share('note', 3, shareOf([BEN, CAL])));
    await advance(1_000);
    expect(titles(BEN)).toEqual(['For Ben', 'For both']);
    expect(titles(CAL)).toEqual(['For both', 'For Cal and the GM']);
    expect(traffic(table.pages.of(CAL).all())).not.toContain('BENONLY');
    // Whom else it is shared with goes to no reader.
    expect(traffic([...table.pages.of(BEN).all('book-shared'), ...table.pages.of(CAL).all('book-shared')])).not.toMatch(/"shared"|"gm"|calcal.*"title":"For both"/);
    expect(kept.read(ANA_OWN)?.notes.map(({ shared: how }) => how)).toEqual([[BEN], [BEN, CAL]]);
  });

  it('leaves the one taken out and comes to the one put in at once, also as the share is told anew', async () => {
    table.from(ANA, note(1, 'Moving', 'Where the key lies'));
    table.from(ANA, share('note', 1, shareOf([BEN])));
    expect(titles(BEN)).toEqual(['Moving']);
    const since = table.pages.mark();
    table.from(ANA, share('note', 1, shareOf([CAL])));
    await advance(1_000);
    expect([titles(BEN), titles(CAL)]).toEqual([[], ['Moving']]);
    expect(traffic(table.pages.since(since)[BEN] ?? [])).not.toContain('Where the key lies');
  });

  it('is taken with a reader who is no player of the campaign any more, and goes to the rest', async () => {
    table.from(ANA, note(1, 'For Ben and one gone'));
    table.from(ANA, { ...share('note', 1, shareOf([BEN, GONE])), n: 1, by: PHONE });
    await advance(1_000);
    expect(table.pages.of(ANA).all('book-taken').map(({ outcome }) => outcome)).toEqual(['taken']);
    expect(titles(BEN)).toEqual(['For Ben and one gone']);
    expect(titles(CAL)).toEqual([]);
  });

  it('tells each page the campaign\'s other players, never its own player and never a code, and tells it anew of one who joins', async () => {
    expect(shared(ANA)?.players).toEqual([{ id: BEN, name: 'Ben' }, { id: CAL, name: 'Cal' }]);
    expect(shared(CAL)?.players).toEqual([{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }]);
    expect(Object.keys(table.pages.of(ANA).all('book-shared').at(-1)?.players?.[0] ?? {})).toEqual(['id', 'name']);
    table.relay.outbox.join({ id: DEE, name: 'Dee' });
    await advance(2_000);
    expect(shared(ANA)?.players?.map(({ name }) => name)).toEqual(['Ben', 'Cal', 'Dee']);
  });
});
