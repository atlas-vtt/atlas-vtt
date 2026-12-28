import type { TokenLook, Vellum } from '../../tokenLooks/lookTypes';
import { LOOK_SCALE } from '../../tokenLooks/lookTypes';
import { overArc, type OverArc } from '../../tokenLooks/overArc';
import { isHexColor } from '../../utils/hexColor';
import type { ArtBatch } from '../storedArt';
import { StockPackError } from './verifiedFetch';

export interface BestiaryFrame {
  scale: number;
  over?: OverArc;
  vellum: Vellum;
}

export function readBestiaryFrame(scale: unknown, entry: Record<string, unknown>): BestiaryFrame {
  const { at, width, vellum } = entry;
  if (typeof scale !== 'number' || !(scale >= LOOK_SCALE.min && scale <= LOOK_SCALE.max)
    || (vellum !== true && !isHexColor(vellum))) {
    throw new StockPackError('The manifest gives a token an invalid frame.');
  }
  if (at === undefined && width === undefined) return { scale, vellum };
  if (typeof at !== 'number' || !Number.isFinite(at) || typeof width !== 'number' || !Number.isFinite(width) || width <= 0) {
    throw new StockPackError('The manifest gives a token an invalid overflow area.');
  }
  return { scale, over: overArc(at, width), vellum };
}

/**
 * Each verified archive holds one token, so the three pictures travel in one request. Only the crop
 * belongs to the statblock. The extra margin on the whole art is what can come over the ring.
 */
export async function writeBestiaryArt<R>(
  batch: ArtBatch<R>, token: { name: string; frame?: BestiaryFrame }, bytes: ArrayBuffer,
): Promise<{ imagePath: string; look?: TokenLook }> {
  const { name, frame } = token;
  if (!frame) return batch.write({ name, bytes });

  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const crop = zip.file('crop.webp');
  const art = zip.file('art.webp');
  const vellum = zip.file('vellum.webp');
  if (!crop || !art || !vellum) throw new StockPackError('A starter token is missing a picture.');

  const { imagePath } = await batch.write({ name, bytes: await crop.async('arraybuffer') });
  const whole = await batch.write({ name, bytes: await art.async('arraybuffer'), forLook: true });
  const back = await batch.write({ name: `${name} vellum`, bytes: await vellum.async('arraybuffer'), forLook: true });
  return {
    imagePath,
    look: {
      art: { picture: whole.imagePath, scale: frame.scale, x: 0, y: 0 },
      background: { picture: back.imagePath, vellum: frame.vellum },
      ...(frame.over && { over: frame.over }),
    },
  };
}
