import { NAMEPLATE_HEIGHT, NAMEPLATE_TEXT } from './tokenSizing';
import { clampNameplateSize, NAMEPLATE_SIZE } from '../../services/nameplateSize';

const NAMEPLATE_MIN_WIDTH = 40;

/**
 * How much larger than the normal nameplate the glyphs are inside the token UI. Only the starting
 * size differs: the UI's own scale carries the name through zoom and selection as it does the bars.
 */
export function nameplateTextMultiplier(size: number | undefined): number {
  return clampNameplateSize(size) / NAMEPLATE_SIZE.normal;
}

/**
 * Badge around the name drawn at `multiplier`, in UI units. The text grows with the multiplier and
 * the padding does not; the height grows only with the text, and never below the normal height.
 */
export function nameplateBadge(unscaledWidth: number, unscaledHeight: number, multiplier: number): { textScale: number; width: number; height: number } {
  const textScale = NAMEPLATE_TEXT.textScale * multiplier;
  const restingTextHeight = unscaledHeight * NAMEPLATE_TEXT.textScale;
  const verticalPadding = Math.max(0, (NAMEPLATE_HEIGHT - restingTextHeight) / 2);
  return {
    textScale,
    width: Math.max(unscaledWidth * textScale + NAMEPLATE_TEXT.padding * 2, NAMEPLATE_MIN_WIDTH),
    height: Math.max(NAMEPLATE_HEIGHT, unscaledHeight * textScale + verticalPadding * 2),
  };
}
