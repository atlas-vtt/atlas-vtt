/** Boxes whose passes one after the other make a Gaussian of `sigma` cells: their half widths. */
function boxes(sigma: number): number[] {
  const passes = 3;
  const ideal = Math.sqrt((12 * sigma * sigma) / passes + 1);
  const low = Math.floor(ideal) - (Math.floor(ideal) % 2 === 0 ? 1 : 0);
  const narrow = Math.round((12 * sigma * sigma - passes * low * low - 4 * passes * low - 3 * passes) / (-4 * low - 4));
  return Array.from({ length: passes }, (_, i) => ((i < narrow ? low : low + 2) - 1) / 2);
}

/** Writes `from` averaged over `half` cells either way to `to`, along `lines` lines of `length` cells which lie `step` apart and start `other` apart; nothing lies past their ends. */
function average(from: Float32Array, to: Float32Array, lines: number, length: number, step: number, other: number, half: number): void {
  const share = 1 / (2 * half + 1);
  const ahead = half * step;
  for (let line = 0; line < lines; line++) {
    const start = line * other;
    const end = start + length * step;
    let sum = 0;
    for (let at = start; at < Math.min(start + ahead, end); at += step) sum += from[at]!;
    for (let at = start; at < end; at += step) {
      if (at + ahead < end) sum += from[at + ahead]!;
      to[at] = sum * share;
      if (at - ahead >= start) sum -= from[at - ahead]!;
    }
  }
}

/** Blurs `field` (`width` × `height` cells) by a Gaussian of `sigma` cells in place, `scratch` as large beside it; nothing lies around it. */
export function blur(field: Float32Array, scratch: Float32Array, width: number, height: number, sigma: number): void {
  for (const half of boxes(sigma)) {
    if (half === 0) continue;
    average(field, scratch, height, width, 1, width, half);
    average(scratch, field, width, height, width, 1, half);
  }
}
