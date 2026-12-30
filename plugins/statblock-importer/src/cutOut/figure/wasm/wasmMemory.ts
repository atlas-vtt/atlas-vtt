/** Room in a WebAssembly memory for the network's numbers: what is given back is used again for the same size. */

const PAGE = 65536;
/** Two gigabytes: addresses stay positive in the kernels' signed comparisons. */
const MOST_PAGES = 32767;
const ALIGNED = 16;

export class WasmMemory {
  readonly memory = new WebAssembly.Memory({ initial: 16, maximum: MOST_PAGES });
  private end = ALIGNED;
  private readonly spare = new Map<number, number[]>();
  private view = new Float32Array(this.memory.buffer);

  /** All of the memory; asked for anew after every `take`, which may replace the buffer. */
  get numbers(): Float32Array {
    if (this.view.buffer !== this.memory.buffer) this.view = new Float32Array(this.memory.buffer);
    return this.view;
  }

  /** The address of room for `count` numbers. */
  take(count: number): number {
    const bytes = Math.ceil((count * 4) / ALIGNED) * ALIGNED;
    const used = this.spare.get(bytes)?.pop();
    if (used !== undefined) return used;
    const at = this.end;
    this.end += bytes;
    const missing = Math.ceil((this.end - this.memory.buffer.byteLength) / PAGE);
    if (missing > 0) this.memory.grow(missing);
    return at;
  }

  give(at: number, count: number): void {
    const bytes = Math.ceil((count * 4) / ALIGNED) * ALIGNED;
    const list = this.spare.get(bytes);
    if (list) list.push(at);
    else this.spare.set(bytes, [at]);
  }
}
