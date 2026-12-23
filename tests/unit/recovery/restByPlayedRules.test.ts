// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasView } from '../../../src/app/atlas-view';
import { PartySync } from '../../../src/app/campaigns/partyValues/PartySync';
import { characterRestOf } from '../../../src/app/recovery/characterRest';
import { writeCharacterResources } from '../../../src/app/recovery/restWrites';
import { takeRest } from '../../../src/app/recovery/takeRest';
import { AssetService } from '../../../src/app/services/AssetService';
import { TEMPLATE_FORMAT, type StatblockTemplate } from '../../../src/app/statblocks/model/templateTypes';
import { CAMPAIGN, LIBRARY } from '../../helpers/partyDevice';
import { CAVE, COLLECTION, hurt, KEEP, readingsTable, settle, SYSTEM, type OpenScene, type ReadingsTable } from '../../helpers/readingsTable';
import { button, roller } from './restFixtures';

const open = vi.hoisted(() => ({ views: [] as unknown[] }));
vi.mock('../../../src/app/services/collectionScenes', () => ({ openMapViews: () => open.views }));

const TEMPLATE: StatblockTemplate = {
  format: TEMPLATE_FORMAT, version: 1, id: 'hero-abc123', layout: { maxColumns: 1, columnWidth: 22, blocks: [] },
  fields: [{ key: 'stress', label: 'Stress', type: 'number' }],
  recovery: [button([{ target: { kind: 'resource', field: 'stress' }, does: 'full' }])],
};
const AYLA = { ...LIBRARY[0]!, collection: 'dungeon' };

let at: ReadingsTable | null = null;
afterEach(() => {
  if (at) PartySync.release(at.vault.app);
  at?.close();
  at = null;
  open.views = [];
  vi.restoreAllMocks();
});

function viewOf({ store }: OpenScene, shown: boolean): AtlasView {
  store.setState({ mapLoaded: true });
  return { getStore: () => store, containerEl: { isShown: () => shown } } as unknown as AtlasView;
}

/** Ayla with 2 of 6 stress by the collection, which counts it up; the campaign counts it down. */
async function resting(withScene: boolean): Promise<{ table: ReadingsTable; cave: OpenScene; rest(): Promise<void> }> {
  const table = await readingsTable();
  at = table;
  const { app } = table.vault;
  vi.spyOn(AssetService, 'getInstance').mockReturnValue({
    loadedTokenAssets: () => LIBRARY, getCollectionForMap: (path: string) => path.split('/')[2],
    getCollectionSettings: (id: string) => ({ conditions: [], resources: [...(id === 'keep' ? SYSTEM : COLLECTION)] }),
  } as unknown as AssetService);
  PartySync.register(app, table.sync);
  const cave = table.open(CAVE, [hurt('ayla', 'pc-ayla')]);
  if (withScene) open.views = [viewOf(cave, true)];
  const note = { notePath: 'Party/Sheet.md', templateId: TEMPLATE.id, template: TEMPLATE, record: { stress: 6 } };
  return { table, cave, rest: async () => void await takeRest(app, characterRestOf(app, AYLA, note), 'long', { picks: [], spend: new Map() } as never, roller()) };
}

describe('a rest while the campaign counts a resource the other way', () => {
  it.each([['on its token', true], ['kept by the campaign alone', false]])('gives it back by the campaign\'s rules and leaves the collection\'s value alone (%s)', async (_place, withScene) => {
    const { table, cave, rest } = await resting(withScene);
    table.play.play(CAMPAIGN);
    await settle();
    cave.store.getState().updateToken('ayla', { resources: { ...cave.token('ayla')!.resources, stress: { current: 1, max: 6 } } });
    await rest();
    expect(cave.token('ayla')?.resources?.stress).toEqual({ current: 6, max: 6 });
    table.play.stop();
    await settle();
    expect(cave.token('ayla')?.resources?.stress).toEqual({ current: 2, max: 6 });
    if (!withScene) return;
    await rest();
    expect(cave.token('ayla')?.resources?.stress).toEqual({ current: 0, max: 6 });
  });
});

describe('a rest on a map whose collection has another name for the field', () => {
  it.each([['one field', {}, 20], ['two, where the statblock has both', { hit_points: 44 }, 15]])('writes the character\'s tokens on both as %s', async (_how, more, elsewhere) => {
    const { table, cave } = await resting(true);
    vi.mocked(AssetService.getInstance).mockReturnValue({
      ...AssetService.getInstance(), getCollectionSettings: (id: string) => ({ conditions: [], resources: id === 'keep' ? SYSTEM : [{ ...COLLECTION[0]!, field: 'hit_points' }] }),
    } as unknown as AssetService);
    const keep = table.open(KEEP, [{ ...hurt('ayla', 'pc-ayla'), resources: { hp: { current: 15, max: 20 } } }]);
    open.views = [viewOf(cave, true), viewOf(keep, false)];
    const rest = characterRestOf(table.vault.app, AYLA, { notePath: 'Party/Sheet.md', templateId: TEMPLATE.id, template: TEMPLATE, record: { hp: 20, ...more } });
    writeCharacterResources(table.vault.app, rest, new Map([['hp', { current: 20, max: 20 }]]));
    expect(cave.token('ayla')?.resources?.hp?.current).toBe(20);
    expect(keep.token('ayla')?.resources?.hp?.current).toBe(elsewhere);
  });
});

describe('a rest on a map whose collection counts a resource the other way than the character\'s own', () => {
  it('goes by the map\'s, and leaves its token on a map that counts as its own does alone', async () => {
    const { table, cave, rest } = await resting(true);
    const keep = table.open(KEEP, [{ ...hurt('ayla', 'pc-ayla'), resources: { stress: { current: 4, max: 6 } } }]);
    open.views = [viewOf(cave, false), viewOf(keep, true)];
    await settle();
    await rest();
    expect(keep.token('ayla')?.resources?.stress).toEqual({ current: 6, max: 6 });
    expect(cave.token('ayla')?.resources?.stress).toEqual({ current: 2, max: 6 });
  });
});
