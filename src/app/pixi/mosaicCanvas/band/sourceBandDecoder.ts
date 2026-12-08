import { bandDecoderFor } from '../../../imageProcessing/band/bandDecoders';
import type { BandDecoder } from '../../../imageProcessing/band/bandTypes';
import { bandDecodable, decodable } from '../../../imageProcessing/decodeLimits';
import { imageHeader } from '../../../imageProcessing/imageDimensions';
import { MAX_SOURCE_PIXELS } from '../decodedLevels';
import { bandBuildCost } from './bandBuild';

const BYTES_PER_PIXEL = 4;

/**
 * The decoder that reads a map's source in bands, or null where it is decoded whole or cannot be read at all.
 * Bands read a source the browser cannot decode (`bandDecodable`), and, on a device that decodes at most
 * `maxWholePixels` of one image whole (`maxSourcePixelsFor`: a tablet), a larger baseline JPEG or
 * non-interlaced PNG whose band build holds no more than that whole decode would: a band build holds rows,
 * never the whole picture (`bandBuildCost`).
 */
export async function sourceBandDecoder(blob: Blob, maxWholePixels = MAX_SOURCE_PIXELS): Promise<BandDecoder | null> {
  const header = await imageHeader(blob);
  if (!header) return null;
  if (!decodable(header)) return bandDecodable(header) ? bandDecoderFor(header.format) : null;
  if (header.width * header.height <= maxWholePixels) return null;
  if (bandBuildCost(header.width, blob.size) > maxWholePixels * BYTES_PER_PIXEL) return null;
  return bandDecoderFor(header.format);
}
