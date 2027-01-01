// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { CampaignPlayers } from '../../src/app/campaigns/players/CampaignPlayers';
import { CAMPAIGNS_FOLDER } from '../../src/app/campaigns/campaignPaths';
import { AssetService } from '../../src/app/services/AssetService';
import { followCharacterDeletes, keepBookDeletes, type BookDelete } from '../../src/app/online/gm/savedBooks/bookDeletes';
import { characterTagOf } from '../../src/app/online/gm/savedBooks/characterSheet';
import { createInMemoryApp, interceptWrites } from '../mocks/inMemoryVault';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

it.each(['one', 'many', 'collection', 'failed'])('only removes characters in a committed library deletion (%s)', async (mode) => {
  const { app } = createInMemoryApp();
  AssetService.resetInstance();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.createCollection('Fen');
  const token = (name: string): Promise<{ id: string }> => assets.addTokenAsset({ name, imagePath: 'shared.webp', collection: 'Fen', tags: [] });
  const a = await token('A');
  const b = await token('B');
  await token('Nobody');
  const player = 'a'.repeat(20);
  const links = ['a'.repeat(26), 'b'.repeat(26)];
  for (const link of links) await app.vault.adapter.write(`${CAMPAIGNS_FOLDER}/${link}/players.json`, JSON.stringify({
    format: 1, campaignId: link, link, players: { [player]: { name: 'Ana', code: '123456', characters: [a.id, b.id, 'missing'] } },
  }));
  await CampaignPlayers.open(app).whenLoaded();
  let requests: readonly BookDelete[] = [];
  const stop = keepBookDeletes({ token: () => null, signedOutByServer: () => undefined }, { read: () => requests, write: (list) => void (requests = list) });
  const leave = followCharacterDeletes(app);
  try {
    expect(requests).toEqual([]);
    if (mode === 'failed') {
      interceptWrites(app.vault.adapter, 'write', (path) => {
        if (path.includes('assets-metadata.json')) throw new Error('EACCES');
      });
      await expect(assets.deleteAsset(a.id)).rejects.toThrow('EACCES');
    } else if (mode === 'one') await assets.deleteAsset(a.id);
    else if (mode === 'many') await assets.deleteAssets([a.id, b.id]);
    else await assets.deleteCollection('Fen');
    const ids = mode === 'failed' ? [] : mode === 'one' ? [a.id] : [a.id, b.id];
    const expected = links.flatMap((code) => ids.map((id) => ({ code, player, characterTag: characterTagOf(code, id) })));
    expect(requests).toHaveLength(expected.length);
    expect(requests).toEqual(expect.arrayContaining(expected));
  } finally {
    leave();
    stop();
    CampaignPlayers.release(app);
  }
});
