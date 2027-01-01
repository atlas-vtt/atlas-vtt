import type { Rect } from '../../geometry/rect';
import type { Mask } from '../cutOut';

/** A mask kept small: mostly long runs of one value, some 15 KB for a figure where the pixels would take a megabyte. */
export interface CompactMask {
  readonly width: number;
  readonly height: number;
  /** Pairs of a run's length, at most 255, and its value. */
  readonly runs: Uint8Array;
}

export function compact({ width, height, data }: Mask): CompactMask {
  let count = 0;
  const each = (use: (length: number, value: number) => void): void => {
    for (let at = 0; at < data.length;) {
      const value = data[at]!;
      let end = at + 1;
      while (end < data.length && end - at < 255 && data[end] === value) end++;
      use(end - at, value);
      at = end;
    }
  };
  each(() => count++);
  const runs = new Uint8Array(count * 2);
  let to = 0;
  each((length, value) => {
    runs[to++] = length;
    runs[to++] = value;
  });
  return { width, height, runs };
}

export function spread({ width, height, runs }: CompactMask): Mask {
  const data = new Uint8Array(width * height);
  let at = 0;
  for (let run = 0; run < runs.length; run += 2) data.fill(runs[run + 1]!, at, at += runs[run]!);
  return { width, height, data };
}

/** `mask` at another size, smooth between its pixels. */
export function resized(mask: Mask, width: number, height: number): Mask {
  if (mask.width === width && mask.height === height) return mask;
  const data = new Uint8Array(width * height);
  const places = (to: number, from: number): { readonly first: Int32Array; readonly share: Float32Array } => {
    const first = new Int32Array(to);
    const share = new Float32Array(to);
    for (let at = 0; at < to; at++) {
      const place = Math.min(from - 1, Math.max(0, ((at + 0.5) * from) / to - 0.5));
      first[at] = Math.min(Math.max(0, from - 2), Math.floor(place));
      share[at] = place - first[at]!;
    }
    return { first, share };
  };
  const across = places(width, mask.width);
  const down = places(height, mask.height);
  const right = Math.min(1, mask.width - 1);
  const below = mask.height > 1 ? mask.width : 0;
  for (let y = 0; y < height; y++) {
    const row = down.first[y]! * mask.width;
    const v = down.share[y]!;
    for (let x = 0; x < width; x++) {
      const at = row + across.first[x]!;
      const u = across.share[x]!;
      const top = mask.data[at]! * (1 - u) + mask.data[at + right]! * u;
      const bottom = mask.data[at + below]! * (1 - u) + mask.data[at + below + right]! * u;
      data[y * width + x] = top * (1 - v) + bottom * v + 0.5;
    }
  }
  return { width, height, data };
}

/** `area` of a mask, which may reach past it, as `width` by `height` pixels. */
export function partOf(mask: Mask, area: Rect, width: number, height: number): Mask {
  const [x0, y0, x1, y1] = area.map(Math.round) as [number, number, number, number];
  const [across, down] = [Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
  const data = new Uint8Array(across * down);
  const [from, to] = [Math.max(0, x0), Math.min(mask.width, x1)];
  for (let y = Math.max(0, y0); y < Math.min(mask.height, y1); y++) {
    if (to > from) data.set(mask.data.subarray(y * mask.width + from, y * mask.width + to), (y - y0) * across + from - x0);
  }
  return resized({ width: across, height: down, data }, width, height);
}
