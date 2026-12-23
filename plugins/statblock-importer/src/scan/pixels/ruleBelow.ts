import type { GrayImage } from '../scanTypes';
import { crop } from './crop';

/** A pixel darker than this is ink. */
const INK_BELOW = 128;
/** A rule is a row of pixels that is ink over at least this share of the picture's width, in one run. */
const RULE_SHARE = 0.5;
/** The rule is sought below this share of the picture's height: above it stands the line the rule belongs to. */
const SOUGHT_BELOW = 0.3;
/** What is kept ends this many pixels above the rule, so nothing of its edge is left. */
const CLEAR_OF_RULE = 2;

/** The longest run of ink in one row of a picture. */
function longestRun(image: GrayImage, y: number): number {
  let longest = 0;
  let run = 0;
  for (let x = 0; x < image.width; x++) {
    run = (image.data[y * image.width + x] ?? 255) < INK_BELOW ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}

/**
 * A picture of a heading without the rule it stands on and what lies below: a rule is a long dark
 * run across the picture, which a recogniser told to read one line takes into the line. The picture
 * is handed back as it is where no rule crosses its lower part.
 */
export function aboveRule(image: GrayImage): GrayImage {
  for (let y = Math.ceil(image.height * SOUGHT_BELOW); y < image.height; y++) {
    if (longestRun(image, y) < image.width * RULE_SHARE) continue;
    const bottom = y - CLEAR_OF_RULE;
    return bottom > 0 ? crop(image, { x0: 0, y0: 0, x1: image.width, y1: bottom }) : image;
  }
  return image;
}
