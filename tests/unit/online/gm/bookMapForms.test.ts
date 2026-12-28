import { parseGmMessage, type BookQuest, type BookWorldMap } from '../../../../src/app/online/protocol/index.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAIN_FOG_LOOK } from '../../../../src/app/fog/fogLook';
import { NO_STRETCH } from '../../../../src/app/grid/mapStretch';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import type { WorldMapTree } from '../../../../src/app/online/gm/book/worldMapGate.ts';
import type { WorldMapVeil } from '../../../../src/app/online/gm/book/worldMapVeil.ts';
import { app, png, workspace } from './fakeTable.ts';
import { ANA, BEN, MAP, nameWorldMapTree, openTable, traffic, WORLD_MAP, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';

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

const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];
const SECRET = 'atlas-vtt/collections/Cairn/maps/Secret.png';
const QUEST = 'f'.repeat(24);

/** Fog over the world map (1,200 × 800) from `from` rightwards. */
const fogFrom = (from: number): WorldMapVeil => ({
  fog: [{ type: 'rectangle', erase: false, x: from, y: 0, width: 1200 - from, height: 800 }],
  covered: { shape: [], covers: (point) => point.x >= from },
  look: PLAIN_FOG_LOOK,
  placement: {},
});

/**
 * The world map, fogged from `from` rightwards where given, with a way into a secret cave, a readable
 * pin and the pin of an active quest on its left half.
 */
function tree(from?: number): WorldMapTree {
  return {
    root: 'world',
    levels: [
      {
        key: 'world', title: 'World', image: WORLD_MAP, stretch: NO_STRETCH,
        entrances: [{ x: 100, y: 100, to: 'secret' }],
        signs: [{ x: 200, y: 200, map: MAP, pin: 'pin-sign', link: 'Notes/Lore.md' }],
        quests: [{ x: 300, y: 400, id: QUEST }],
        ...(from !== undefined && { veil: fogFrom(from) }),
      },
      { key: 'secret', title: 'Secret', image: SECRET, stretch: NO_STRETCH, entrances: [] },
    ],
  };
}

const quest: BookQuest = { id: QUEST, kind: 'main', state: 'active', title: 'The crown', body: '', place: null, xp: 0, rewards: [] };

/** The world map the player's page holds now: from their last book, or a part after it. */
function shownMap(table: OpenTable, player: string): BookWorldMap | null | undefined {
  const read = parseGmMessage(table.pages.of(player).all('book', 'book-map').at(-1));
  return read?.t === 'book' ? read.book.worldMap : read?.t === 'book-map' ? read.worldMap : undefined;
}

/** The quests the player's page holds now. */
function shownQuests(table: OpenTable, player: string): readonly BookQuest[] | undefined {
  const read = parseGmMessage(table.pages.of(player).all('book', 'book-quests').at(-1));
  return read?.t === 'book' ? read.book.quests : read?.t === 'book-quests' ? read.quests : undefined;
}

describe('what each page is handed of a fogged world map', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    setQuestGate({ quests: () => Promise.resolve([quest]), asset: () => undefined, onChange: () => () => undefined });
  });

  afterEach(async () => {
    await advance(0);
    setQuestGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function table(from?: number): Promise<OpenTable> {
    const open = await openTable(new BookShelf(), PLAYERS);
    workspace.files.set(SECRET, png(100, 100));
    nameWorldMapTree(tree(from));
    await advance(200);
    return open;
  }

  it('opens no animated map once the table has stopped, though its books were about to be read', async () => {
    const table = await openTable(new BookShelf(), PLAYERS);
    workspace.files.set('Maps/Falls.webm', png(70, 70));
    const opened = vi.spyOn(app.vault, 'readBinary');
    const animated = tree();
    nameWorldMapTree({ ...animated, levels: animated.levels.map((level) => ({ ...level, image: 'Maps/Falls.webm' })) });
    table.online.close();
    await advance(3_000);
    expect(opened.mock.calls.map(([file]) => (file as { path: string }).path).filter((path) => path.endsWith('.webm'))).toEqual([]);
    opened.mockRestore();
  });

  it('follows what the page said since it last reached the GM: an older page on the same seat after the GM came back gets no veil', async () => {
    const open = await table(600);
    open.from(ANA, { t: 'book-parts', tiles: true, fog: true });
    await advance(200);
    expect(shownMap(open, ANA)?.veil?.fog).toHaveLength(1);

    // The GM's link drops; meanwhile Ana's page reloads as an older one, which knows no veils.
    const since = open.pages.mark();
    open.relay.outbox.close(1006);
    await advance(1_000);
    open.relay.outbox.welcome(PLAYERS);
    await advance(1_000);
    open.from(ANA, { t: 'book-parts', tiles: true });
    await advance(200);
    expect(traffic(open.pages.since(since)[ANA] ?? [])).not.toContain('"veil"');
    expect(shownMap(open, ANA)).toBeNull();
    open.online.stop();
  });

  it('starts a page that reaches the GM anew on its seat at the oldest form, the whole book with no veil, whether the one before left or not', async () => {
    const open = await table(600);
    open.from(ANA, { t: 'book-parts', tiles: true, fog: true });
    await advance(200);
    expect(shownMap(open, ANA)?.veil?.fog).toHaveLength(1);

    // Ana's page reloads as an older one; then she opens the table on another page, which takes her seat.
    for (const comes of [(): void => { open.relay.outbox.leave(ANA); open.relay.outbox.join(PLAYERS[0]!); }, (): void => open.relay.outbox.join(PLAYERS[0]!)]) {
      const since = open.pages.mark();
      comes();
      await advance(1_000);
      expect(traffic(open.pages.since(since)[ANA] ?? [])).not.toContain('"veil"');
      expect(shownMap(open, ANA)).toBeNull();
      // The GM clears the fog before the page said how it reads books: it gets its book whole again, never in parts it may not know.
      nameWorldMapTree(tree());
      await advance(1_000);
      const kinds = (open.pages.since(since)[ANA] ?? []).map((body) => (body as { t: string }).t);
      expect(kinds.filter((kind) => kind.startsWith('book') && kind !== 'book-links')).toEqual(['book', 'book-statblock', 'book', 'book-statblock']);
      expect(shownMap(open, ANA)?.veil).toBeUndefined();
      nameWorldMapTree(tree(600));
      open.from(ANA, { t: 'book-parts', tiles: true, fog: true });
      await advance(1_000);
    }
    open.online.stop();
  });

  it('tells a page that draws no veils of no pin another player shares on a veiled world map', async () => {
    const open = await table(600);
    for (const [player, fog] of [[ANA, false], [BEN, true]] as const) open.from(player, { t: 'book-parts', tiles: true, fog, shared: true });
    await advance(200);
    open.from(BEN, { t: 'book-pin', pin: { id: 'a'.repeat(24), x: 0.9, y: 0.5, kind: 'danger', title: 'SECRETMILL', body: '' } });
    open.from(BEN, { t: 'book-share', kind: 'pin', id: 'a'.repeat(24), with: 'all' });
    await advance(1_000);
    expect(shownMap(open, ANA)).toBeNull();
    expect(open.pages.of(ANA).all('book-shared').at(-1)).toMatchObject({ pins: [] });
    expect(traffic(open.pages.of(ANA).all())).not.toContain('SECRETMILL');
    open.from(ANA, { t: 'book-parts', tiles: true, fog: true, shared: true });
    await advance(1_000);
    expect(open.pages.of(ANA).all('book-shared').at(-1)).toMatchObject({ pins: [{ title: 'SECRETMILL' }] });
    open.online.stop();
  });

  it('takes back the veiled maps from a page that says it no longer draws veils', async () => {
    const open = await table(600);
    open.from(ANA, { t: 'book-parts', tiles: true, fog: true });
    await advance(200);
    expect(shownMap(open, ANA)?.veil).toBeDefined();
    open.from(ANA, { t: 'book-parts', tiles: true });
    await advance(200);
    expect(shownMap(open, ANA)).toBeNull();
    open.online.stop();
  });

  it('never hands a page that comes to draw veils what the fog hid since the last one left', async () => {
    const open = await table(1100);
    open.from(ANA, { t: 'book-parts', tiles: true, fog: true });
    await advance(200);
    expect(shownMap(open, ANA)?.maps?.map((map) => map.title)).toEqual(['Secret']);
    open.relay.outbox.leave(ANA);
    await advance(200);

    // The GM fogs the whole world map while no page draws veils.
    nameWorldMapTree(tree(0));
    // Long enough after Ben's last whole book that a refusal is answered at once.
    await advance(6_000);
    const since = open.pages.mark();
    open.from(BEN, { t: 'book-parts', tiles: true, fog: true });
    // A refused write is answered with the whole book at once.
    open.from(BEN, { t: 'book-refill', key: 'hp' });
    await advance(200);
    const sent = traffic(open.pages.since(since)[BEN] ?? []);
    expect(sent).not.toContain('Secret');
    expect(sent).not.toContain('"signs"');
    expect(shownMap(open, BEN)?.veil?.fog).toEqual([{ type: 'rectangle', erase: false, x: 0, y: 0, width: 1200, height: 800 }]);
    open.online.stop();
  });

  it('places a quest only for a page that is handed the map its pin lies on', async () => {
    const open = await table(600);
    open.from(ANA, { t: 'book-parts', tiles: true });
    open.from(BEN, { t: 'book-parts', tiles: true, fog: true });
    await advance(200);
    expect(shownMap(open, ANA)).toBeNull();
    expect(shownQuests(open, ANA)?.map((sent) => sent.place)).toEqual([null]);
    expect(shownMap(open, BEN)?.veil).toBeDefined();
    expect(shownQuests(open, BEN)?.map((sent) => sent.place)).toEqual([{ x: 0.25, y: 0.5 }]);
    open.online.stop();
  });
});
