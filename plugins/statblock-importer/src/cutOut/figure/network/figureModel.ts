/**
 * The network's weights, as the build inlines them: a header in JSON (its length first, 32 bits), then the numbers.
 * A matrix holds whole steps of eight bits, with a scale and a bias in half precision for each row; a vector is in half
 * precision throughout.
 */

export interface Matrix {
  /** Outputs. */
  readonly rows: number;
  /** Inputs; for a 3×3 filter the inputs of its nine pixels after each other. */
  readonly columns: number;
  readonly steps: Int8Array;
  readonly scale: Float32Array;
  readonly bias: Float32Array;
}

export interface FigureModel {
  matrix(name: string): Matrix;
  vector(name: string): Float32Array;
  readonly entries?: readonly Entry[];
}

export interface Entry {
  readonly name: string;
  /** A vector where there are no columns. */
  readonly rows: number;
  readonly columns?: number;
}

export function halfToFloat(half: number): number {
  const sign = half & 0x8000 ? -1 : 1;
  const exponent = (half >> 10) & 31;
  const fraction = half & 1023;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

export function openFigureModel(bytes: Uint8Array): FigureModel {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerEnd = 4 + view.getUint32(0, true);
  const entries = JSON.parse(new TextDecoder().decode(bytes.subarray(4, headerEnd))) as Entry[];
  const places = new Map<string, { readonly entry: Entry; readonly at: number }>();
  let at = headerEnd;
  for (const entry of entries) {
    places.set(entry.name, { entry, at });
    at += entry.columns ? entry.rows * (entry.columns + 4) : entry.rows * 2;
  }
  if (at !== bytes.length) throw new Error('The figure model does not have the length its header names.');
  const halves = (from: number, count: number): Float32Array => Float32Array.from({ length: count }, (_, i) => halfToFloat(view.getUint16(from + i * 2, true)));
  const place = (name: string): { readonly entry: Entry; readonly at: number } => {
    const found = places.get(name);
    if (!found) throw new Error(`The figure model has no ${name}.`);
    return found;
  };
  return {
    entries,
    matrix(name): Matrix {
      const { entry: { rows, columns }, at: from } = place(name);
      if (!columns) throw new Error(`${name} is no matrix.`);
      const numbers = from + rows * columns;
      return { rows, columns, steps: new Int8Array(bytes.buffer, bytes.byteOffset + from, rows * columns), scale: halves(numbers, rows), bias: halves(numbers + rows * 2, rows) };
    },
    vector(name): Float32Array {
      const { entry, at: from } = place(name);
      return halves(from, entry.rows);
    },
  };
}
