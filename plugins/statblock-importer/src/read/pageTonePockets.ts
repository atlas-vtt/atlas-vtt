/**
 * The paper a vignette encloses: between a creature's legs, or where two pictures meet. The flood from the picture's
 * border (`preserveVignette`) never reaches it, and left alone it glares white on the dark page. Each pale area is judged
 * whole: nearly all of it bare paper, or none of it touched, so a cream panel or a white robe is never eaten into. A white
 * the painter left as flat as paper is taken for a pocket only where it is large, or beside paper already found.
 */

/** Channel distance from the paper that bounds a pale area, as it bounds the flood's paper. */
const PALE_DIST = 46;
/** The share of a pocket that is bare paper; the rest is the soft edge of the art around it. */
const BARE_SHARE = 0.8;

/** Channel distance from the paper within which a pixel is bare paper, not a pale paint: on flat paper, and at most, on
 * paper with a grain, as measured where the flood found it. */
const FLAT_DIST = 9;
const GRAIN_DIST = 30;
const GRAIN_SPREAD = 2.5;
/** The least pocket that counts wherever it lies, in square points: more than an eye or a highlight. */
const POCKET_MIN_PT2 = 150;
/** How much art, in points, may part a smaller pocket from known paper: a finger, a twig, a strand of hair. */
const REACH_PT = 5;
/** Below this many square points a white is a glint. */
const GLINT_PT2 = 3;
const ROUNDS = 3;

export interface Paper {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** The rectangle of the page's pixels a mask covers. */
export interface MaskBox {
  readonly x0: number;
  readonly y0: number;
  readonly width: number;
  readonly height: number;
}

interface Pocket {
  readonly from: number;
  readonly to: number;
}

/** Whether known paper lies within `reach` pixels of `at`, straight across the art. */
function besidePaper(ext: Uint8Array, at: number, width: number, height: number, reach: number): boolean {
  const y = (at / width) | 0;
  const x = at - y * width;
  for (let step = 1; step <= reach; step++) {
    if (x >= step && ext[at - step] === 1) return true;
    if (x + step < width && ext[at + step] === 1) return true;
    if (y >= step && ext[at - step * width] === 1) return true;
    if (y + step < height && ext[at + step * width] === 1) return true;
  }
  return false;
}

/** The paper as the flood found it around this picture, and how far its grain strays from it. */
function paperAround(src: Uint8ClampedArray, pageWidth: number, box: MaskBox, ext: Uint8Array, page: Paper): { readonly paper: Paper; readonly stray: number } {
  let [n, r, g, b, square] = [0, 0, 0, 0, 0];
  for (let at = 0; at < ext.length; at += 7) {
    if (ext[at] === 0) continue;
    const row = (at / box.width) | 0;
    const px = ((box.y0 + row) * pageWidth + box.x0 + at - row * box.width) * 4;
    n++;
    r += src[px]!;
    g += src[px + 1]!;
    b += src[px + 2]!;
    square += src[px + 1]! ** 2;
  }
  if (n < 50) return { paper: page, stray: FLAT_DIST };
  const spread = Math.sqrt(Math.max(0, square / n - (g / n) ** 2));
  return { paper: { r: r / n, g: g / n, b: b / n }, stray: Math.min(GRAIN_DIST, FLAT_DIST + GRAIN_SPREAD * spread) };
}

/**
 * Marks in `ext` (1: paper) the pockets of bare paper within `box` that its flood did not reach. `queue` is scratch of
 * the box's size; `scale` is pixels to the point.
 */
export function markPockets(src: Uint8ClampedArray, pageWidth: number, box: MaskBox, ext: Uint8Array, queue: Int32Array, scale: number, page: Paper): void {
  const { x0, y0, width, height } = box;
  const count = width * height;
  const { paper, stray } = paperAround(src, pageWidth, box, ext, page);
  const seen = new Uint8Array(count);
  const [r, g, b] = [Math.round(paper.r), Math.round(paper.g), Math.round(paper.b)];
  let tail = 0;
  let bare = 0;
  const visit = (at: number, px: number): void => {
    if (ext[at] || seen[at]) return;
    const dr = Math.abs(src[px]! - r);
    if (dr >= PALE_DIST) return;
    const dg = Math.abs(src[px + 1]! - g);
    const db = Math.abs(src[px + 2]! - b);
    if (dg >= PALE_DIST || db >= PALE_DIST) return;
    seen[at] = 1;
    queue[tail++] = at;
    if (dr <= stray && dg <= stray && db <= stray) bare++;
  };
  const pixelOf = (at: number): number => ((y0 + ((at / width) | 0)) * pageWidth + x0 + (at % width)) * 4;
  const small: Pocket[] = [];
  const area = scale * scale;
  for (let start = 0, x = 0, px = pixelOf(0); start < count; start++) {
    const from = tail;
    bare = 0;
    visit(start, px);
    px += 4;
    if (++x === width) {
      x = 0;
      px += (pageWidth - width) * 4;
    }
    for (let head = from; head < tail; head++) {
      const at = queue[head]!;
      const column = at % width;
      const here = pixelOf(at);
      if (column > 0) visit(at - 1, here - 4);
      if (column + 1 < width) visit(at + 1, here + 4);
      if (at >= width) visit(at - width, here - pageWidth * 4);
      if (at + width < count) visit(at + width, here + pageWidth * 4);
    }
    const size = tail - from;
    if (size === 0 || bare < BARE_SHARE * size) continue;
    if (size >= POCKET_MIN_PT2 * area) for (let i = from; i < tail; i++) ext[queue[i]!] = 1;
    else if (size >= GLINT_PT2 * area) small.push({ from, to: tail });
  }
  const reach = Math.max(1, Math.round(REACH_PT * scale));
  let left = small;
  for (let round = 0; round < ROUNDS && left.length > 0; round++) {
    const kept: Pocket[] = [];
    for (const pocket of left) {
      let beside = false;
      for (let i = pocket.from; i < pocket.to && !beside; i++) beside = besidePaper(ext, queue[i]!, width, height, reach);
      if (beside) for (let i = pocket.from; i < pocket.to; i++) ext[queue[i]!] = 1;
      else kept.push(pocket);
    }
    if (kept.length === left.length) break;
    left = kept;
  }
}
