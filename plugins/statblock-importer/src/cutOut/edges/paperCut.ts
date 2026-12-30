import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask } from '../cutOut';

interface Paper {
  readonly rgb: number[];
  readonly ink: boolean;
}

/** Sample just across the placement's contour. The much larger page beyond the picture
 * can be a different colour, and can contain other pictures. */
function backing({ width, rgba }: RenderedImage, known: Uint8Array): Paper | null {
  let solid = 0;
  let colour = 0;
  let count = 0;
  let mode = 0;
  const sums = new Uint32Array(4096 * 3);
  const bins = new Uint32Array(4096);
  for (let i = width; i < known.length - width; i += 2) {
    const p = i * 4;
    if (known[i] === 255) {
      solid++;
      if (Math.max(rgba[p]!, rgba[p + 1]!, rgba[p + 2]!) - Math.min(rgba[p]!, rgba[p + 1]!, rgba[p + 2]!) > 22) colour++;
    } else if (!known[i] && (known[i - width] || known[i + width] || (i % width && known[i - 1]) || ((i + 1) % width && known[i + 1]))) {
      const key = ((rgba[p]! >> 4) << 8) | ((rgba[p + 1]! >> 4) << 4) | (rgba[p + 2]! >> 4);
      if (++bins[key]! > bins[mode]!) mode = key;
      for (let c = 0; c < 3; c++) sums[3 * key + c]! += rgba[p + c]!;
      count++;
    }
  }
  if (solid < known.length / 500 || count < 10 || bins[mode]! < count / 2) return null;
  const rgb = [0, 1, 2].map((c) => Math.round(sums[3 * mode + c]! / bins[mode]!));
  return { rgb, ink: colour < solid / 12 };
}

const pending = 255;
const interior = 10;

/** Pixels from which on a pocket of plain paper in a painted figure is worth asking about: a gap between two legs, or a white shirt. */
const DOUBTED = 150;
/** One this large close to the outline is asked about as well, though it is most often a gap. */
const DOUBTED_NEAR = 400;
/** So far around a pocket the figure must have been seen for what was seen in the pocket to count. */
const BESIDE = 6;

/** Whether a pocket, `queue`'s first `count` pixels, was seen as a gap in the figure around it; `null` where the figure around it was not seen either. */
function seenAsGap(seen: Uint8Array, queue: Int32Array, count: number, known: Uint8Array, w: number): boolean | null {
  let within = 0;
  let beside = 0;
  let figure = 0;
  for (let n = 0; n < count; n++) {
    const at = queue[n]!;
    within += seen[at]!;
    for (const step of [-BESIDE, BESIDE, -BESIDE * w, BESIDE * w]) {
      if (known[at + step] !== 255) continue;
      beside++;
      figure += seen[at + step]!;
    }
  }
  if (beside === 0 || figure < 150 * beside) return null;
  return within < 110 * count;
}

/** Clears the pockets that are gaps in the figure; whether any stays doubtful, which a look at the figure (`seen`) would settle. */
function pockets(
  state: Uint8Array, distance: Uint8Array, known: Uint8Array, w: number, ink: boolean, seen: Uint8Array | null,
): boolean {
  const size = known.length;
  let doubtful = false;
  const queue = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    if (state[i] !== pending) continue;
    let tail = 1;
    state[i] = interior;
    queue[0] = i;
    let flat = 0;
    let elongated = false;
    let exterior = false;
    let near = false;
    const visit = (j: number): void => {
      if (!known[j]) exterior = true;
      else if (state[j] === pending) {
        state[j] = interior;
        queue[tail++] = j;
      }
    };
    for (let n = 0; n < tail; n++) {
      const j = queue[n]!;
      const x = j % w;
      if (distance[j]! <= 6) flat++;
      if (j - i >= 7 * w || Math.abs(x - i % w) >= 7) elongated = true;
      if (x) visit(j - 1);
      if (x + 1 < w) visit(j + 1);
      if (j >= w) visit(j - w);
      if (j + w < size) visit(j + w);
      if (!near && !ink && !exterior) {
        for (let r = 4; r <= 16; r *= 2) {
          if ((j >= w * r && !known[j - w * r]) || (j + w * r < size && !known[j + w * r])
            || (x >= r && !known[j - r]) || (x + r < w && !known[j + r])) {
            near = true;
            break;
          }
        }
      }
    }
    // A flat opening near the silhouette can be smaller than the finder's resolution.
    // Deep white regions, tiny highlights and monochrome line art keep their paper.
    const opening = flat >= tail / 4 || (elongated && tail < 60 && flat > 0);
    let gap = !ink && tail >= 12 && near && opening;
    if (!exterior && !ink && flat >= tail / 2 && tail >= (gap ? DOUBTED_NEAR : DOUBTED)) {
      if (seen) gap = seenAsGap(seen, queue, tail, known, w) ?? gap;
      else doubtful = true;
    }
    if (exterior || gap) {
      for (let j = 0; j < tail; j++) state[queue[j]!] = distance[queue[j]!]! <= 6 ? 0 : 1;
    }
  }
  return doubtful;
}

// Distance to exterior paper through a fade. Crossing a stronger outline shields
// the pale cloth or highlights immediately behind it.
function depth(state: Uint8Array, d: Uint8Array, w: number): void {
  for (let i = 0; i < state.length; i++) {
    if (state[i]! <= 1) continue;
    const up = i - w;
    const threshold = d[i]! + 14;
    if (up >= 0 && d[up]! <= threshold) state[i] = Math.min(state[i]!, state[up]! + 1);
    if (i % w && d[i - 1]! <= threshold) state[i] = Math.min(state[i]!, state[i - 1]! + 1);
  }
  for (let i = state.length - 1; i >= 0; i--) {
    if (state[i]! <= 1) continue;
    const down = i + w;
    const threshold = d[i]! + 14;
    if (down < state.length && d[down]! <= threshold) state[i] = Math.min(state[i]!, state[down]! + 1);
    if ((i + 1) % w && d[i + 1]! <= threshold) state[i] = Math.min(state[i]!, state[i + 1]! + 1);
  }
}

/** A figure on paper. `doubtful`: it holds plain paper of which the page does not tell whether it is a gap in the figure or white cloth. */
export interface PaperFigure {
  readonly image: RenderedImage;
  readonly doubtful: boolean;
}

/** The figure placed on paper; `null` when the placement and paper alone cannot identify it. `seen`: the figure as it looks (`FigureFinder`), which settles what is doubtful. */
export function cutFromPaper(bare: RenderedImage, known: Mask, seen: Mask | null = null): PaperFigure | null {
  const { width: w, height: h, rgba } = bare;
  const k = known.data;
  if (!k.includes(255) || !k.includes(0)) return null;
  const paper = backing(bare, k);
  if (!paper) return null;
  const rgb = paper.rgb;
  const state = new Uint8Array(k.length);
  const d = new Uint8Array(k.length);
  const tone = new Uint8Array(k.length);
  for (let i = 0; i < k.length; i++) {
    if (!k[i]) continue;
    const a = i * 4;
    const r = Math.abs(rgba[a]! - rgb[0]!);
    const g = Math.abs(rgba[a + 1]! - rgb[1]!);
    const b = Math.abs(rgba[a + 2]! - rgb[2]!);
    d[i] = Math.max(r, g, b);
    tone[i] = (r + g + b) / 3;
    state[i] = d[i]! > 34 || k[i] === 255 ? interior : pending;
  }
  const doubtful = pockets(state, d, k, w, paper.ink, seen && seen.data);
  depth(state, d, w);
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < k.length; i++) {
    if (!state[i]) continue;
    const at = i * 4;
    let alpha = 1;
    if (state[i]! < interior && k[i] !== 255) {
      const x = i % w;
      const y = (i / w) | 0;

      let peak = 0;
      for (let j = Math.max(0, y - 2); j <= Math.min(y + 2, h - 1); j++) {
        const stop = j * w + Math.min(x + 2, w - 1);
        for (let b = j * w + Math.max(x - 2, 0); b <= stop; b++) {
          if (tone[b]! > peak) peak = tone[b]!;
        }
      }
      // Discard isolated near-paper compression specks without clipping the ramp beside a stroke.
      if (peak < 20 && d[i]! < 13) continue;
      // Near a contour, contrast relative to the strongest neighbouring stroke estimates coverage.
      // Bound saturated colours on tinted paper, ignoring channels with only noise-level range.
      alpha = tone[i]! / Math.max(peak, 112);
      for (let c = 0; c < 3; c++) {
        const change = rgba[at + c]! - rgb[c]!;
        const range = change > 0 ? 255 - rgb[c]! : rgb[c]!;
        if (range > 16) alpha = Math.max(alpha, Math.abs(change) / range);
      }
      if (d[i]! < 18) alpha *= Math.max(0, d[i]! - 6) / 12;
      if (state[i]! > 2) {
        const t = (state[i]! - 2) / (interior - 2);
        alpha += (1 - alpha) * t * t * (3 - 2 * t);
      }
    }
    if (!alpha) continue;
    for (let c = 0; c < 3; c++) out[at + c] = rgb[c]! + (rgba[at + c]! - rgb[c]!) / alpha;
    out[at + 3] = 255 * alpha;
  }
  return { image: { width: w, height: h, rgba: out }, doubtful };
}
