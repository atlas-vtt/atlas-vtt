// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { cardSource } from '../../../src/app/ringPanel/cardShown';
import { cardArtSource } from '../../../src/app/ringPanel/vellum/artSources';
import type { TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { cropReset } from '../../../src/app/packages/components/asset-manager/token-creator/cropMath';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// A video's first frame needs a browser's video element: here the poster is a small picture of its own.
const poster = vi.hoisted(() => {
  const frame = new Blob(['first frame'], { type: 'image/png' });
  return Object.assign(vi.fn(async () => frame), { frame });
});
vi.mock('../../../src/app/pixi/mosaicCanvas/video/videoPoster', () => ({ videoPosterBlob: poster }));

const defaults = { defaultRing: IRON_RING_ID, ringOf: shownBuiltInRing };

describe('the art a card is read from', () => {
  it('takes a video dropped without a type by its name: its first frame, and it moves', async () => {
    const dropped = new File(['webm bytes'], 'dragon.webm', { type: '' });
    const loaded = await cardArtSource(createInMemoryApp().app, { file: dropped }, 'blob:dragon')!.load();
    expect(loaded.moving).toBe(true);
    expect(loaded.still).toBe(poster.frame);
    expect(poster).toHaveBeenCalledWith(expect.anything(), 'video/webm');
  });

  it('is the edited token\'s picture once zoom or drag left its stored whole art', async () => {
    const { app, files } = createInMemoryApp();
    files.set('atlas-vtt/assets/imp.webp', 'picture');
    files.set('atlas-vtt/assets/look-Imp_1798066987642_aaaaaa.webp', 'whole art');
    const edited: TokenPreview = {
      id: 'imp', name: 'Imp', tags: [], showRing: true, storedRing: true, hadVellumRing: true, file: null, previewUrl: 'app://imp.webp', artPath: 'atlas-vtt/assets/imp.webp',
      storedArt: { art: { picture: 'atlas-vtt/assets/look-Imp_1798066987642_aaaaaa.webp', scale: 1, x: 0, y: 0 }, url: 'app://whole.webp' },
      ...cropReset({ file: null, storedRing: true }, true), isSelected: true, isOptimizing: false,
    };
    const kept = cardSource(app, edited, defaults)!;
    expect(kept.key).toBe('app://whole.webp');
    expect((await kept.load()).still.size).toBe('whole art'.length);
    const zoomed = cardSource(app, { ...edited, imageScale: 2 }, defaults)!;
    expect(zoomed.key).toBe('app://imp.webp');
    expect((await zoomed.load()).still.size).toBe('picture'.length);
  });

  it('is read from a new card\'s upload while its small copy is still being made', () => {
    const upload: TokenPreview = { id: 'wisp', name: 'Wisp', tags: [], showRing: true, file: new File(['art'], 'wisp.jpg'), previewUrl: '', imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: true };
    expect(cardSource(createInMemoryApp().app, upload, defaults)).not.toBeNull();
  });
});
