/**
 * Stray scraps of cut-out art: parts not joined to the subject and much
 * smaller than it, such as a strip of painted ground shadow left below a
 * floating creature, or specks the paper key-out left behind. Parts at least
 * `STRAY_ISLAND_SHARE` of the subject (a flame tongue drawn apart from a
 * will-o'-wisp's body) are part of the art and stay. Pure: it works on RGBA
 * bytes, in a worker and in tests alike.
 */

/** Alpha from which a pixel joins a part (3 %): fainter pixels never join two parts. */
const PART_ALPHA = 8;
/**
 * A part whose alpha adds up to less than this share of the subject's (the
 * part with the most) is a stray scrap. Measured at 512 px: the will-o'-wisp's
 * shadow scrap 0.27 %, its detached flame tongue 1.3 %, key-out specks ≤ 0.01 %.
 */
export const STRAY_ISLAND_SHARE = 0.005;

/** Per pixel of an analysis copy: background, a part that stays, or a stray scrap. */
export const ISLAND_CELL = { background: 0, kept: 1, stray: 2 } as const;

/**
 * Each pixel's part (8-connected pixels of alpha ≥ `PART_ALPHA`) marked kept
 * or stray, or null where nothing is stray.
 */
export function strayIslands(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array | null {
  const part = new Int32Array(width * height).fill(-1);
  const masses: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < width * height; start++) {
    if (part[start] !== -1 || (rgba[start * 4 + 3] ?? 0) < PART_ALPHA) continue;
    const id = masses.length;
    let mass = 0;
    part[start] = id;
    stack.push(start);
    while (stack.length > 0) {
      const at = stack.pop() ?? 0;
      mass += rgba[at * 4 + 3] ?? 0;
      const x = at % width;
      const y = (at - x) / width;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx;
          if (part[next] !== -1 || (rgba[next * 4 + 3] ?? 0) < PART_ALPHA) continue;
          part[next] = id;
          stack.push(next);
        }
      }
    }
    masses.push(mass);
  }
  const subject = masses.reduce((most, mass) => Math.max(most, mass), 0);
  const stray = masses.map((mass) => mass < STRAY_ISLAND_SHARE * subject);
  if (!stray.includes(true)) return null;
  const cells = new Uint8Array(width * height);
  for (let at = 0; at < cells.length; at++) {
    const id = part[at] ?? -1;
    if (id >= 0) cells[at] = stray[id] ? ISLAND_CELL.stray : ISLAND_CELL.kept;
  }
  return cells;
}

/**
 * Takes the stray scraps `cells` marks (an analysis copy's, `cellWidth` ×
 * `cellHeight`) out of art of any size: a pixel goes when its cell or a
 * neighbouring one is stray and none of them is kept, so the subject's edge
 * never loses a pixel and a scrap's soft rim goes with it.
 */
export function dropIslands(rgba: Uint8ClampedArray, width: number, height: number, cells: Uint8Array, cellWidth: number, cellHeight: number): void {
  const drop = new Uint8Array(cells.length);
  for (let cy = 0; cy < cellHeight; cy++) {
    for (let cx = 0; cx < cellWidth; cx++) {
      let stray = false;
      let kept = false;
      for (let ny = Math.max(0, cy - 1); ny <= Math.min(cellHeight - 1, cy + 1); ny++) {
        for (let nx = Math.max(0, cx - 1); nx <= Math.min(cellWidth - 1, cx + 1); nx++) {
          const cell = cells[ny * cellWidth + nx];
          if (cell === ISLAND_CELL.kept) kept = true;
          else if (cell === ISLAND_CELL.stray) stray = true;
        }
      }
      drop[cy * cellWidth + cx] = stray && !kept ? 1 : 0;
    }
  }
  for (let y = 0; y < height; y++) {
    const cy = Math.min(cellHeight - 1, Math.floor((y * cellHeight) / height));
    for (let x = 0; x < width; x++) {
      const cx = Math.min(cellWidth - 1, Math.floor((x * cellWidth) / width));
      if (drop[cy * cellWidth + cx] === 1) rgba[(y * width + x) * 4 + 3] = 0;
    }
  }
}
