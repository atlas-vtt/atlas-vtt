import { describe, expect, it, vi } from 'vitest';
import { jpegBandDecoder } from '../../../../src/app/imageProcessing/band/jpegBandDecoder';
import { pngBandDecoder } from '../../../../src/app/imageProcessing/band/pngBandDecoder';
import { sourceBandDecoder } from '../../../../src/app/pixi/mosaicCanvas/band/sourceBandDecoder';
import { maxSourcePixelsFor } from '../../../../src/app/pixi/mosaicCanvas/decodedLevels';
import { DESKTOP_BUDGETS, MOBILE_BUDGETS } from '../../../../src/app/platform/deviceBudgets';
import { pngHeader } from '../../../fixtures/uvttFiles';
import { jpegHeader, webpHeader } from '../../../fixtures/uvttFloorFiles';
import { coreHarness, fakePng, useReadableBlobs } from '../fakeTesseraGraphics';

const DESKTOP = maxSourcePixelsFor(DESKTOP_BUDGETS.imageSourceBytes);
const TABLET = maxSourcePixelsFor(MOBILE_BUDGETS.imageSourceBytes);
const blob = (bytes: Uint8Array<ArrayBuffer>): Blob => new Blob([bytes]);

/**
 * Which map sources are read in bands: on every device what the browser cannot decode; on a tablet, which
 * decodes at most 67 megapixels whole, a larger baseline JPEG or non-interlaced PNG too, where its band
 * build holds no more than that decode would. Rules only: no tablet ran them.
 */
describe('sourceBandDecoder', () => {
  it('leaves a 7,000 × 11,000 map to the whole decode on a desktop, and reads it in bands on a tablet', async () => {
    expect(await sourceBandDecoder(blob(pngHeader(7000, 11000)), DESKTOP)).toBeNull();
    expect(await sourceBandDecoder(blob(pngHeader(7000, 11000)))).toBeNull();
    expect(await sourceBandDecoder(blob(pngHeader(7000, 11000)), TABLET)).toBe(pngBandDecoder);
    expect(await sourceBandDecoder(blob(jpegHeader(7000, 11000)), TABLET)).toBe(jpegBandDecoder);
  });

  it('decodes whole on a tablet what it holds whole', async () => {
    expect(await sourceBandDecoder(blob(pngHeader(8192, 8192)), TABLET)).toBeNull();
  });

  it('reads in bands on every device what the browser cannot decode', async () => {
    for (const max of [DESKTOP, TABLET]) expect(await sourceBandDecoder(blob(pngHeader(20000, 20000)), max)).toBe(pngBandDecoder);
  });

  it('reads no format in bands that has no band decoder', async () => {
    expect(await sourceBandDecoder(blob(webpHeader(7000, 11000)), TABLET)).toBeNull();
  });

  it('leaves a source to the tablet\'s refusal whose band build would hold more than its whole decode may', async () => {
    // 41,000 px wide: its rows of one tessera row hold 273 MB, past the 256 MiB a tablet decodes whole.
    expect(await sourceBandDecoder(blob(pngHeader(41000, 1700)), TABLET)).toBeNull();
    expect(await sourceBandDecoder(blob(pngHeader(39000, 1800)), TABLET)).toBe(pngBandDecoder);
  });
});

describe('the tessera core on a tablet', () => {
  useReadableBlobs();

  it('asks for the band decoder of a source with the pixels the device decodes whole', async () => {
    const bandDecoderOf = vi.fn(() => Promise.resolve(null));
    const h = coreHarness({ maxSourcePixels: TABLET, bandDecoderOf });
    await h.core.open({ path: 'map.png', size: 32, mtime: 1 }, fakePng(7000, 11000)).catch(() => null);
    expect(bandDecoderOf).toHaveBeenCalledWith(expect.any(Blob), TABLET);
  });
});
