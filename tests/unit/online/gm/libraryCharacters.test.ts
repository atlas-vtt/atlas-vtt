import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_SCENE } from '../../../../src/app/online/protocol/index.ts';
import { BOOK_POLL_MS, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { setRestGate, type RestGate } from '../../../../src/app/online/gm/book/restGate.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { CampaignPlay } from '../../../../src/app/campaigns/campaignPlay';
import { PartySync } from '../../../../src/app/campaigns/partyValues/PartySync';
import type { PartyValue } from '../../../../src/app/campaigns/partyValues/partyKeys';
import { AssetService, type TokenAsset } from '../../../../src/app/services/AssetService';
import type { StatblockTemplate } from '../../../../src/app/statblocks/model/templateTypes';
import { app, present, workspace, stopNow } from './fakeTable.ts';
import { ANA, BEN, BRANNOCH, cave, MIRA, MIRA_ART, openTable, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes, templateOf } from './statblockNotes.ts';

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

/** A player of the campaign whose character's token no scene has shown yet, and a table that shows no scene at all. */

const PATH = 'Characters/Mira.md';
const TEMPLATE: StatblockTemplate = templateOf(
  [{ key: 'name', label: 'Name', type: 'text' }, { key: 'image', label: 'Art', type: 'image' }, { key: 'hp', label: 'HP', type: 'number' }, { key: 'speed', label: 'Speed', type: 'text' }],
  [{ id: 'speed001', type: 'stat', field: 'speed', look: 'run-in' }],
);
const NOTE = `---\nstatblock: true\natlas-template: ${TEMPLATE.id}\nname: Mira\nhp: 17\nspeed: 30 ft.\n---\n`;
const MIRA_ASSET = { id: 'lib-mira', type: 'token', name: 'Mira', imagePath: MIRA_ART, statblockPath: PATH, collection: 'Cairn', playerCharacter: true, createdAt: 1 } as unknown as TokenAsset;
const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];

describe('a character no scene has shown', () => {
  let notes: StatblockNotes;
  let table: OpenTable;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    notes = new StatblockNotes().install();
    notes.put(PATH, TEMPLATE, NOTE);
    vi.spyOn(AssetService, 'getInstance').mockReturnValue({
      initialize: () => Promise.resolve(), loadedTokenAssets: () => [MIRA_ASSET],
      getCollectionForMap: () => 'Cairn',
      getCollectionSettings: () => ({ conditions: [], resources: [{ key: 'hp', name: 'Hit Points', field: 'hp', direction: 'drains', color: '#CC3333', visibleToPlayers: true }] }),
    } as unknown as AssetService);
    table = await openTable(new BookShelf(), PLAYERS, { [BRANNOCH]: ANA }, [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben', characters: ['lib-mira'] }] as never);
    await advance(REFUSAL_BOOK_MS);
  });

  afterEach(() => {
    stopNow(table.online);
    setStatblockGate(null);
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const lastSheet = (player: string): { name: string; resources: readonly { key: string | null; current: number; max: number }[] } | null => {
    const sent = table.pages.of(player).since(new Map()).filter((body) => body.t === 'book' || body.t === 'book-sheet').at(-1);
    return sent?.t === 'book' ? sent.book.character : sent?.t === 'book-sheet' ? sent.character : null;
  };
  const kinds = (player: string, t: string): number => table.pages.of(player).since(new Map()).filter((body) => body.t === t).length;

  it('is on its player\'s page all the same, with the values its statblock starts it with, and on nobody else\'s', () => {
    expect(lastSheet(BEN)).toMatchObject({ name: 'Mira', resources: [{ key: 'hp', current: 17, max: 17 }] });
    expect(kinds(BEN, 'book-statblock')).toBeGreaterThan(0);
    expect(JSON.stringify(table.pages.of(ANA).since(new Map()))).not.toContain('Mira');
  });

  it('is read from its token once a scene holds one', async () => {
    table.tab.store.set(cave({ mira: { assetId: 'lib-mira', statblockPath: PATH } }));
    await advance(BOOK_POLL_MS * 2);
    expect(lastSheet(BEN)?.resources.find(({ key }) => key === 'hp')).toMatchObject({ max: 12 });
  });

  it('goes from the page where the GM takes it back', async () => {
    table.ownership.give(['tok'], { tok: { assetId: 'lib-mira' } }, null);
    await advance(BOOK_POLL_MS * 2);
    expect(lastSheet(BEN)).toBeNull();
  });

  /** The scene that showed Mira's token goes, and none is shown. */
  const showNone = async (): Promise<void> => {
    table.tab.store.set(cave({ mira: { assetId: 'lib-mira', statblockPath: PATH } }));
    await advance(BOOK_POLL_MS * 2);
    workspace.leaves = [];
    workspace.presented = null;
    await advance(5_000);
    expect(lastSheet(BEN)?.name).toBe('Mira');
  };

  it('is another player\'s as soon as the GM gives it to them, though a scene had shown its token and none is shown now', async () => {
    await showNone();
    table.ownership.give(['tok'], { tok: { assetId: 'lib-mira' } }, ANA);
    await advance(10);
    expect(lastSheet(BEN)).toBeNull();
    // Ana's own token plays on until the GM takes it from her: then the character on her list is hers
    table.ownership.give([BRANNOCH], {}, null);
    await advance(BOOK_POLL_MS);
    expect(lastSheet(ANA)?.name).toBe('Mira');
    const before = notes.text(PATH);
    table.from(BEN, { t: 'book-field', key: 'speed', value: '90 ft.' });
    await advance(BOOK_POLL_MS);
    expect(notes.text(PATH)).toBe(before);
  });

  it('is nobody\'s once the GM takes it back with no scene shown', async () => {
    await showNone();
    table.ownership.give(['tok'], { tok: { assetId: 'lib-mira' } }, null);
    await advance(10);
    expect(lastSheet(BEN)).toBeNull();
  });

  describe('that a scene had shown', () => {
    /** What the played campaign keeps of Mira. */
    let kept: Map<string, PartyValue>;

    beforeEach(() => {
      kept = new Map();
      PartySync.register(app, {
        characterOf: ({ assetId }: { assetId?: string }) => (assetId === 'lib-mira' ? 'lib-mira' : null),
        value: (_campaign: string, character: string, key: string) => (character === 'lib-mira' ? kept.get(key) : undefined),
        destroy: () => undefined,
      } as unknown as PartySync);
      CampaignPlay.forApp(app).play('c1');
      setRestGate({
        offers: (_path, character) => (character === 'lib-mira' ? [{ id: 'long', name: 'Long rest', spends: [], choices: [] }] : null),
        check: () => null,
        take: () => {
          kept.set('hp', { current: 12, max: 12 });
          return Promise.resolve('done');
        },
        onRested: () => () => undefined,
      } satisfies RestGate);
    });

    afterEach(() => {
      PartySync.release(app);
      setRestGate(null);
      CampaignPlay.forApp(app).stop();
    });

    const hp = (): { current: number; max: number } | undefined => lastSheet(BEN)?.resources.find(({ key }) => key === 'hp');

    it('takes a rest while none is shown, and is read from its token again once one is', async () => {
      kept.set('hp', { current: 4, max: 12 });
      await showNone();
      expect(hp()).toMatchObject({ current: 4, max: 12 });
      await table.online.table!.rests.party.start('Long rest', ['lib-mira']);
      await advance(0);
      expect(hp()).toMatchObject({ current: 12, max: 12 });
      // A blow the GM deals in their own Atlas, no scene shown
      kept.set('hp', { current: 5, max: 12 });
      await advance(BOOK_POLL_MS);
      expect(hp()).toMatchObject({ current: 5 });
      const scene = cave({ mira: { assetId: 'lib-mira', statblockPath: PATH, resources: { hp: { current: 9, max: 12 } } } });
      table.tab.store.set(scene);
      workspace.leaves = [table.tab.leaf];
      present(table.tab);
      await advance(3_000);
      expect(hp()).toMatchObject({ current: 9 });
    });

    it('does so too while the scene shown holds no token of it', async () => {
      kept.set('hp', { current: 4, max: 12 });
      table.tab.store.set(cave({ mira: { assetId: 'lib-mira', statblockPath: PATH } }));
      await advance(BOOK_POLL_MS * 2);
      const scene = cave();
      const { [MIRA]: _gone, ...tokens } = scene.objects.tokens;
      table.tab.store.set({ ...scene, objects: { ...scene.objects, tokens } });
      await advance(BOOK_POLL_MS * 2);
      await table.online.table!.rests.party.start('Long rest', ['lib-mira']);
      await advance(0);
      expect(hp()).toMatchObject({ current: 12, max: 12 });
    });

    it('keeps the numbers its token held where the campaign keeps none, not those its statblock starts with', async () => {
      await showNone();
      expect(hp()).toMatchObject({ current: 4, max: 12 });
      await advance(BOOK_POLL_MS * 3);
      expect(hp()).toMatchObject({ current: 4, max: 12 });
    });
  });

  it('tells the players a table finds as its GM comes back their dice at once', async () => {
    workspace.leaves = [];
    workspace.presented = null;
    await advance(5_000);
    for (const { id } of PLAYERS) table.relay.outbox.leave(id);
    const since = table.pages.mark();
    table.relay.outbox.welcome(PLAYERS);
    await advance(0);
    for (const { id } of PLAYERS) expect(table.pages.of(id).since(since).filter(({ t }) => t === 'table-dice')).toHaveLength(1);
  });

  it('rolls at once where the scene goes: the dice are told with it', async () => {
    const since = table.pages.mark();
    workspace.leaves = [];
    workspace.presented = null;
    await advance(1_000);
    const told = table.pages.of(BEN).since(since).map(({ t }) => t);
    expect(told[told.indexOf('scene') + 1]).toBe('table-dice');
  });

  it('tells a page that comes back while no scene is shown its dice with the scene that is not there', async () => {
    workspace.leaves = [];
    workspace.presented = null;
    await advance(5_000);
    table.relay.outbox.leave(BEN);
    const since = table.pages.mark();
    table.relay.outbox.join({ id: BEN, name: 'Ben' });
    await advance(0);
    const told = table.pages.of(BEN).since(since).map(({ t }) => t);
    expect(told[told.indexOf('scene') + 1]).toBe('table-dice');
  });

  it('stays while the GM shows no scene, and its player rolls then', async () => {
    workspace.leaves = [];
    workspace.presented = null;
    await advance(5_000);
    expect(lastSheet(BEN)?.name).toBe('Mira');
    expect(kinds(BEN, 'table-dice')).toBe(1);
    const since = table.pages.mark();
    table.from(BEN, { t: 'roll', scene: NO_SCENE, formula: '1d20+3', token: null, flavor: 'Stealth' });
    await advance(0);
    for (const player of [ANA, BEN]) {
      const told = table.pages.of(player).since(since);
      expect(told.map(({ t }) => t).sort()).toEqual(['log-entry', 'roll']);
      expect(JSON.stringify(told)).not.toContain('Mira');
    }
  });
});
