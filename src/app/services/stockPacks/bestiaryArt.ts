import { isErasures } from '../../online/protocol/erasures';
import type { TokenLook, Vellum } from '../../tokenLooks/lookTypes';
import { LOOK_SCALE } from '../../tokenLooks/lookTypes';
import { overArc, type OverArc } from '../../tokenLooks/overArc';
import { isHexColor } from '../../utils/hexColor';
import type { ArtBatch } from '../storedArt';
import { StockPackError } from './verifiedFetch';

export interface BestiaryFrame {
  scale: number;
  x: number;
  y: number;
  over?: OverArc;
  vellum: Vellum;
}

export function readBestiaryFrame(defaultScale: unknown, entry: Record<string, unknown>): BestiaryFrame {
  const { scale = defaultScale, x = 0, y = 0, at, width, erasures, vellum } = entry;
  if (typeof scale !== 'number' || !(scale >= LOOK_SCALE.min && scale <= LOOK_SCALE.max)
    || typeof x !== 'number' || !(Math.abs(x) <= LOOK_SCALE.max)
    || typeof y !== 'number' || !(Math.abs(y) <= LOOK_SCALE.max)
    || (vellum !== true && !isHexColor(vellum))) {
    throw new StockPackError('The manifest gives a token an invalid frame.');
  }
  if (at === undefined && width === undefined && erasures === undefined) return { scale, x, y, vellum };
  if (typeof at !== 'number' || !Number.isFinite(at) || typeof width !== 'number' || !Number.isFinite(width) || width <= 0
    || (erasures !== undefined && !isErasures(erasures))) {
    throw new StockPackError('The manifest gives a token an invalid overflow area.');
  }
  return { scale, x, y, over: { ...overArc(at, width), ...(erasures && { erasures }) }, vellum };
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
      art: { picture: whole.imagePath, scale: frame.scale, x: frame.x, y: frame.y },
      background: { picture: back.imagePath, vellum: frame.vellum },
      ...(frame.over && { over: frame.over }),
      depth: true,
    },
  };
}
