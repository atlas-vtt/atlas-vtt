import type { SettleEdges } from '../cutOut';
import { cleanCrumbs } from './cleanCrumbs';
import { solveComplexMatte } from './complexMatte';
import { estimateForeground } from './foreground';
import { prepareEdgePicture } from './preparePicture';

export { cutFromPaper, type PaperFigure } from './paperCut';

export const settleEdges: SettleEdges = (bare, likely, known) => {
  const { width, height } = bare;
  if (likely.width !== width || likely.height !== height || known.width !== width || known.height !== height) {
    throw new RangeError('Edge inputs must share the same pixel dimensions.');
  }
  if (!width || !height) return { width, height, rgba: new Uint8ClampedArray(0) };

  const picture = prepareEdgePicture(bare);
  cleanCrumbs(likely.data, known.data, width, height, picture.cleanP);
  solveComplexMatte(picture, known.data);
  return { width, height, rgba: estimateForeground(picture) };
};
