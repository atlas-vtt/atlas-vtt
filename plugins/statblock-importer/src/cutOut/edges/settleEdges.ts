import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask, SettleEdges } from '../cutOut';
import { cleanCrumbs } from './cleanCrumbs';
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

/**
 * Settles soft alpha and decontaminated foreground colours using a previously prepared picture.
 * Reuses the image's RGB pyramid and scratch buffers across interactive brush strokes.
 */
export function settlePreparedEdges(
  prepared: PreparedEdgePicture,
  likely: Mask,
  known: Mask,
): SettledCutOut {
  const { width, height, rgba, pyramid, scratch } = prepared;
  assertSameDimensions(width, height, likely, known);
  if (width === 0 || height === 0) {
    const emptyFacts = computeEdgeFacts(new Float32Array(0), 0, 0, 'complex', 0, 0);
    return { image: { width, height, rgba: new Uint8ClampedArray(0) }, facts: emptyFacts };
  }

  const gm = estimateGround(rgba, likely.data, known.data, width, height);
  const isSimple = gm.kind !== 'complex';
  const half = pyramid[0]!;

  if (isSimple) {
    fillGroundFieldAndDiff(
      gm,
      rgba,
      width,
      height,
      half.width,
      half.height,
      scratch.bgHalfR,
      scratch.bgHalfG,
      scratch.bgHalfB,
      scratch.bgDiff,
    );
  }

  cleanCrumbs(likely.data, known.data, isSimple ? scratch.bgDiff : null, gm.noise, width, height, scratch.cleanP);

  const stats = isSimple
    ? solveGroundMatte(prepared, gm, known.data)
    : solveComplexMatte(prepared, known.data);

  const anchor = isSimple
    ? { r: scratch.bgHalfR, g: scratch.bgHalfG, b: scratch.bgHalfB, weight: gm.kind === 'plain' ? 0.88 : 0.72 }
    : undefined;
  const outRgba = estimateForeground(prepared, scratch.alpha, anchor);
  const facts = computeEdgeFacts(scratch.alpha, width, height, gm.kind, stats.edgeConfidence, stats.bandWidth);
  return { image: { width, height, rgba: outRgba }, facts };
}

/**
 * Settles soft alpha and foreground colours for a figure, returning both the cut-out image and
 * diagnostic facts (kept share, empty/nearly-empty flags, edge confidence, border contact).
 */
export function settleEdgesWithFacts(bare: RenderedImage, likely: Mask, known: Mask): SettledCutOut {
  return settlePreparedEdges(prepareEdgePicture(bare), likely, known);
}

/** Step 3 (`SettleEdges` contract): clean soft alpha and halo-free foreground colours. */
export const settleEdges: SettleEdges = (bare, likely, known) => settleEdgesWithFacts(bare, likely, known).image;
