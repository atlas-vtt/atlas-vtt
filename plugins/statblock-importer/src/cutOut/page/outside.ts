/** Four-connected paper cannot leak through a diagonal stroke. A positive radius closes short breaks
 * before the flood, then returns the outside up to the original ink, leaving its soft edge untouched. */
export function outside(ink: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const size = ink.length;
  const queue = new Uint32Array(size);
  const seen = new Uint8Array(size);
  let head = 0;
  let tail = 0;
  const add = (i: number): void => {
    if (!seen[i]) {
      seen[i] = 1;
      queue[tail++] = i;
    }
  };
  const spread = (steps: number): void => {
    while (head < tail && steps-- > 0) {
      const stop = tail;
      while (head < stop) {
        const i = queue[head++]!;
        const x = i % width;
        if (x > 0) add(i - 1);
        if (x + 1 < width) add(i + 1);
        if (i >= width) add(i - width);
        if (i + width < size) add(i + width);
      }
    }
  };
  seen.set(ink);
  if (radius) {
    for (let i = 0; i < size; i++) if (ink[i]) queue[tail++] = i;
    spread(radius);
  }
  const blocked = seen.slice();
  head = tail = 0;
  for (let x = 0; x < width; x++) {
    add(x);
    add(size - width + x);
  }
  for (let y = 0; y < height; y++) {
    add(y * width);
    add((y + 1) * width - 1);
  }
  spread(size);
  for (let i = 0; i < size; i++) if (blocked[i]) seen[i] = ink[i]!;
  if (radius) {
    head = 0;
    spread(radius);
  }
  for (let i = 0; i < size; i++) if (ink[i]) seen[i] = 0;
  return seen;
}
