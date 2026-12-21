// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { AssetService, type EncounterAsset } from '../../src/app/services/AssetService';
import { RECORD_FORMAT, RECORD_KEY } from '../../src/app/services/library/recordFile';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const FEN = 'atlas-vtt/collections/Fen';
const MAP = JSON.stringify({ version: 3, state: { objects: { tokens: {}, pins: {} } } });

/** A record file whose record lacks its name: the payload beside it is whole. */
function damaged(payload: Record<string, unknown>, record: Record<string, unknown>, format = RECORD_FORMAT): string {
  return JSON.stringify({ ...payload, [RECORD_KEY]: { format, ...record } });
}

async function fen(files: Record<string, string>): Promise<InMemoryApp & { assets: AssetService }> {
  const vault = createInMemoryApp({ files, folders: ['atlas-vtt/collections', FEN] });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.reconcileWithVault();
  return { ...vault, assets };
}

beforeEach(() => AssetService.resetInstance());

describe('a record file whose record cannot be read', () => {
  it('is taken in from its payload, as a file an older Atlas wrote', async () => {
    const path = `${FEN}/encounters/ambush.json`;
    const tokens = [{ id: 'token-hag', name: 'Hag', imagePath: '', size: 1 }];
    const vault = await fen({ [path]: damaged({ name: 'Ambush', tags: ['ford'], tokens }, { id: 'ambush', type: 'encounter', collection: 'Fen' }) });

    const [encounter] = await vault.assets.getAssets('Fen', 'encounter') as EncounterAsset[];
    expect(encounter).toMatchObject({ name: 'Ambush', tags: ['ford'], filePath: path });
    expect(encounter!.tokens.map((ref) => ref.id)).toEqual(['token-hag']);
    vault.assets.cancelScheduledChecks();
  });

  it("keeps a scene's name and tags from its payload, not only its map", async () => {
    const vault = await fen({
      [`${FEN}/scenes/Cave.atlasmap`]: MAP,
      [`${FEN}/scenes/scene-1.json`]: damaged({ name: 'Hidden Cave', tags: ['dark'], mapPath: `${FEN}/scenes/Cave.atlasmap` }, { id: 'scene-1', type: 'scene', collection: 'Fen' }),
    });

    expect(await vault.assets.getAssets('Fen', 'scene')).toEqual([expect.objectContaining({ id: 'scene-1', name: 'Hidden Cave', tags: ['dark'] })]);
    vault.assets.cancelScheduledChecks();
  });

  it('is left alone when a newer Atlas wrote it', async () => {
    const path = `${FEN}/encounters/ambush.json`;
    const text = damaged({ name: 'Ambush', tags: [], tokens: [] }, { id: 'ambush', type: 'encounter', collection: 'Fen' }, RECORD_FORMAT + 1);
    const vault = await fen({ [path]: text });

    expect(await vault.assets.getAssets('Fen', 'encounter')).toEqual([]);
    expect(vault.files.get(path)).toBe(text);
    vault.assets.cancelScheduledChecks();
  });
});
