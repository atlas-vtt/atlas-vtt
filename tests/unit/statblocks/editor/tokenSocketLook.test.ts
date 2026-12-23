import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/app/plugin/atlasLeaves', () => ({ getLoadedAtlasView: () => null }));

import { AssetService } from '../../../../src/app/services/AssetService';
import { lookPictureName } from '../../../../src/app/services/assetImageFiles';
import { setLook } from '../../../../src/app/statblocks/editor/token-socket/tokenSocketActions';
import type { PaneEditController } from '../../../../src/app/statblocks/editor/statblock-pane/paneEditContext';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';

const A = 'atlas-vtt/assets';
const WRITTEN = `${A}/${lookPictureName('cave', 'webp')}`;

beforeEach(() => { AssetService.resetInstance(); });

describe('the statblock\'s ring panel changing a token\'s look', () => {
  it('trashes a background picture Atlas wrote for it that nothing shows any more, and leaves one picked from the vault', async () => {
    const { app, files } = createInMemoryApp({ files: { [`${A}/orc.webp`]: 'ORC', [WRITTEN]: 'CAVE', 'Art/swamp.png': 'SWAMP' } });
    const assets = AssetService.getInstance(app);
    await assets.initialize();
    await assets.createCollection('Fen');
    const pane = { app, announce: () => undefined } as unknown as PaneEditController;
    const orc = await assets.addTokenAsset({ name: 'Orc', imagePath: `${A}/orc.webp`, collection: 'Fen', tags: [], look: { background: { picture: WRITTEN } } });

    await setLook(pane, orc, { background: { picture: 'Art/swamp.png' } });
    expect(files.has(WRITTEN)).toBe(false);

    const picked = await assets.getAssetById(orc.id);
    await setLook(pane, picked as typeof orc, { background: null });
    expect(files.has('Art/swamp.png')).toBe(true);
  });
});
