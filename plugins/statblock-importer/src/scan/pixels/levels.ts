import type { GrayImage } from '../scanTypes';

/** Every third pixel is enough to know a picture's levels. */
const SAMPLE_STEP = 3;
/** The box's fill is the level six tenths of the pixels are no brighter than. */
const FILL_SHARE = 0.6;
/** Ink is the level the darkest half percent of the pixels reach. */
const INK_SHARE = 0.005;
const WHITE_BELOW_FILL = 45;
const BLACK_ABOVE_INK = 40;
/** Black lies at least this far below white, however little contrast the picture has. */
const MIN_BLACK_TO_WHITE = 40;

/**
 * Ink to black and the box's fill to white: what shows through from the back of the leaf, and the
 * shading of table cells, lie between the two and go.
 */
export function levels(image: GrayImage): GrayImage {
  const { data } = image;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i += SAMPLE_STEP) {
    const value = data[i] ?? 0;
    histogram[value] = (histogram[value] ?? 0) + 1;
  }
  const levelAt = (share: number): number => {
    const stop = share * data.length / SAMPLE_STEP;
    let seen = 0;
    for (let value = 0; value < 256; value++) {
      seen += histogram[value] ?? 0;
      if (seen >= stop) return value;
    }
    return 255;
  };
  const white = levelAt(FILL_SHARE) - WHITE_BELOW_FILL;
  const black = Math.min(levelAt(INK_SHARE) + BLACK_ABOVE_INK, white - MIN_BLACK_TO_WHITE);
  const table = new Uint8Array(256);
  for (let value = 0; value < 256; value++) {
    if (value <= black) table[value] = 0;
    else table[value] = value >= white ? 255 : Math.round((value - black) * 255 / (white - black));
  }
  return { width: image.width, height: image.height, data: data.map((value) => table[value] ?? 0) };
}
