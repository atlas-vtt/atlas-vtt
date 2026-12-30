import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask, SettleEdges } from '../cutOut';
import { cleanCrumbs } from './cleanCrumbs';
import { paperCut } from './paperCut';
import { solveComplexMatte } from './complexMatte';
import { computeEdgeFacts } from './edgeFacts';
import type { PreparedEdgePicture, SettledCutOut } from './edgeTypes';
import { estimateForeground } from './foreground';
import { estimateGround, fillGroundFieldAndDiff } from './groundField';
import { solveGroundMatte } from './groundMatte';
import { prepareEdgePicture } from './preparePicture';

function assertSameDimensions(width: number, height: number, likely: Mask, known: Mask): void {
  if (likely.width !== width || likely.height !== height || known.width !== width || known.height !== height) {
    throw new RangeError('Edge inputs must share the same pixel dimensions.');
  }
}

export function settleEdgesWithFacts(
  bare: RenderedImage,
  likely: Mask,
  known: Mask,
  painted = false,
): SettledCutOut {
  const { width, height, rgba } = bare;
  assertSameDimensions(width, height, likely, known);
  if (width === 0 || height === 0) {
    const emptyFacts = computeEdgeFacts(new Float32Array(0), 0, 0, 'complex', 0, 0);
    return { image: { width, height, rgba: new Uint8ClampedArray(0) }, facts: emptyFacts };
  }

  const image = painted ? null : paperCut(bare, likely, known);
  if (image) return { image, facts: computeEdgeFacts(image.rgba, width, height, 'plain', 1, 2) };

  const prepared = prepareEdgePicture(bare);
  const { scratch } = prepared;
  const gm = estimateGround(rgba, likely.data, known.data, width, height);
  const isSimple = !painted && gm.kind !== 'complex';
  if (isSimple) fillGroundFieldAndDiff(gm, prepared);
  cleanCrumbs(likely.data, known.data, isSimple ? scratch.bgDiff : null, gm.noise, width, height, scratch.cleanP);

  const stats = isSimple
    ? solveGroundMatte(prepared, gm, known.data)
    : solveComplexMatte(prepared, known.data);

  const anchor = isSimple
    ? { r: scratch.bgHalfR, g: scratch.bgHalfG, b: scratch.bgHalfB, weight: gm.kind === 'plain' ? 0.88 : 0.72 }
    : undefined;
  const outRgba = estimateForeground(prepared, scratch.alpha, anchor);
  const facts = computeEdgeFacts(scratch.alpha, width, height, isSimple ? gm.kind : 'complex', stats.edgeConfidence, stats.bandWidth);
  return { image: { width, height, rgba: outRgba }, facts };
}

export function settlePreparedEdges(prepared: PreparedEdgePicture, likely: Mask, known: Mask): SettledCutOut {
  return settleEdgesWithFacts(prepared, likely, known);
}

/** A figure placed on paper, by what its page says alone (`paperCut`); `null` where that is not enough and it must be looked for. */
export const cutFromPaper = (bare: RenderedImage, known: Mask): RenderedImage | null => paperCut(bare, { ...known, data: new Uint8Array(known.data.length).fill(128) }, known);

export const settleEdges: SettleEdges = (bare, likely, known, painted) => settleEdgesWithFacts(bare, likely, known, painted).image;
