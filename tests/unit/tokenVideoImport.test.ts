import { expect, it } from 'vitest';
import { prepareSaveImage, type SaveImageContext } from '../../src/app/packages/components/asset-manager/token-creator/prepareSaveImages';
import type { TokenPreview } from '../../src/app/packages/components/asset-manager/token-creator/types';
import type { ProcessedImage } from '../../src/app/imageProcessing/imageProcessing';

const whole: ProcessedImage = { image: new Blob(['video']), thumbnail: null, preview: null, sourcePreview: null };

/** A creator context whose background conversion made the whole file, and that says what was asked of it. */
function context(asked: string[]): SaveImageContext {
  return { mode: 'token', waitForOptimized: async (_id, kind) => { asked.push(kind); return kind === 'whole' ? whole : undefined; } };
}

function preview(file: File, showRing: boolean, moved = false): TokenPreview {
  return { id: 'wisp', name: 'Wisp', tags: [], showRing, file, previewUrl: '', imageScale: moved ? 2 : 1, imagePosition: { x: moved ? 10 : 0, y: 0 }, isSelected: false, isOptimizing: false };
}

it('saves a token\'s video whole, framed or not and however its card was cropped: the token frames it as it plays', async () => {
  const video = new File(['video'], 'Wisp.webm', { type: 'video/webm' });
  for (const [showRing, moved] of [[true, false], [true, true], [false, true]] as const) {
    const asked: string[] = [];
    expect(await prepareSaveImage(video, preview(video, showRing, moved), showRing, context(asked))).toBe(whole);
    expect(asked).toEqual(['whole']);
  }
});
