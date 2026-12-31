import type { FigureModel } from '../network/figureModel';
import { PANEL } from './simdKernels';
import type { WasmMemory } from './wasmMemory';

/** The model's weights as the kernels read them, unpacked on first use and kept. All addresses are in bytes. */

export interface Panels {
  readonly at: number;
  readonly end: number;
  readonly outputs: number;
}

export class PackedLayers {
  private readonly panels = new Map<string, Panels>();
  private readonly filters = new Map<string, number>();
  private readonly vectors = new Map<string, Float32Array>();

  constructor(private readonly model: FigureModel, private readonly memory: WasmMemory) {}

  /** For `multiply`: eight outputs at a time, biases first. */
  matrix(name: string): Panels {
    const known = this.panels.get(name);
    if (known) return known;
    const { rows, columns, steps, scale, bias } = this.model.matrix(name);
    if (rows % PANEL !== 0) throw new Error(`${name} has ${rows} outputs, no multiple of ${PANEL}.`);
    const at = this.memory.take(rows * (columns + 1));
    const numbers = this.memory.numbers;
    for (let row = 0; row < rows; row++) {
      const to = at / 4 + Math.floor(row / PANEL) * PANEL * (columns + 1) + (row % PANEL);
      const factor = scale[row] ?? 0;
      numbers[to] = bias[row] ?? 0;
      for (let column = 0; column < columns; column++) numbers[to + (column + 1) * PANEL] = (steps[row * columns + column] ?? 0) * factor;
    }
    const packed = { at, end: at + rows * (columns + 1) * 4, outputs: rows };
    this.panels.set(name, packed);
    return packed;
  }

  /** For `filterRow`: four channels at a time, their biases and then their nine weights. */
  filter(name: string): number {
    const known = this.filters.get(name);
    if (known !== undefined) return known;
    const { rows, columns, steps, scale, bias } = this.model.matrix(name);
    const at = this.memory.take(rows * (columns + 1));
    const numbers = this.memory.numbers;
    for (let row = 0; row < rows; row++) {
      const to = at / 4 + Math.floor(row / 4) * 4 * (columns + 1) + (row % 4);
      numbers[to] = bias[row] ?? 0;
      for (let column = 0; column < columns; column++) numbers[to + (column + 1) * 4] = (steps[row * columns + column] ?? 0) * (scale[row] ?? 0);
    }
    this.filters.set(name, at);
    return at;
  }

  vector(name: string): Float32Array {
    const known = this.vectors.get(name);
    if (known) return known;
    const vector = this.model.vector(name);
    this.vectors.set(name, vector);
    return vector;
  }
}
