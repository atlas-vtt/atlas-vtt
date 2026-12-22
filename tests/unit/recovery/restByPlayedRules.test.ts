// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasView } from '../../../src/app/atlas-view';
import { PartySync } from '../../../src/app/campaigns/partyValues/PartySync';
import { characterRestOf } from '../../../src/app/recovery/characterRest';
import { takeRest } from '../../../src/app/recovery/takeRest';
import { AssetService } from '../../../src/app/services/AssetService';
import { TEMPLATE_FORMAT, type StatblockTemplate } from '../../../src/app/statblocks/model/templateTypes';
import { CAMPAIGN, LIBRARY } from '../../helpers/partyDevice';
import { CAVE, COLLECTION, hurt, readingsTable, settle, type OpenScene, type ReadingsTable } from '../../helpers/readingsTable';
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

/** Ayla with 2 of 6 stress by the collection, which counts it up; the campaign counts it down. */
async function resting(withScene: boolean): Promise<{ table: ReadingsTable; cave: OpenScene; rest(): Promise<void> }> {
  const table = await readingsTable();
  at = table;
  const { app } = table.vault;
  vi.spyOn(AssetService, 'getInstance').mockReturnValue({
    loadedTokenAssets: () => LIBRARY, getCollectionForMap: () => 'dungeon', getCollectionSettings: () => ({ conditions: [], resources: [...COLLECTION] }),
  } as unknown as AssetService);
  PartySync.register(app, table.sync);
  const cave = table.open(CAVE, [hurt('ayla', 'pc-ayla')]);
  cave.store.setState({ mapLoaded: true });
  if (withScene) open.views = [{ getStore: () => cave.store, containerEl: { isShown: () => true } } as unknown as AtlasView];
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
