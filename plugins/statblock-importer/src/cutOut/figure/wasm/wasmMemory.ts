/**
 * Room in a WebAssembly memory for the network's numbers: freed blocks are kept in an address-ordered coalescing free
 * list and split on reuse, so varying prompt sizes across brush strokes reuse freed room instead of growing memory.
 */

const PAGE = 65536;
/** Two gigabytes: addresses stay positive in the kernels' signed comparisons. */
const MOST_PAGES = 32767;
/** Default cap (256 MiB): keeps virtual address reservations reasonable on mobile WebViews instead of reserving 2 GiB per instance. */
const DEFAULT_MAX_PAGES = 4096;
const ALIGNED = 16;

interface Block {
  at: number;
  bytes: number;
}

export class WasmMemory {
  readonly memory: WebAssembly.Memory;
  private end = ALIGNED;
  private readonly freeList: Block[] = [];
  private view: Float32Array;

  constructor(maxPages = DEFAULT_MAX_PAGES) {
    this.memory = new WebAssembly.Memory({ initial: 16, maximum: Math.min(MOST_PAGES, Math.max(16, maxPages)) });
    this.view = new Float32Array(this.memory.buffer);
  }

  /** All of the memory; asked for anew after every `take`, which may replace the buffer. */
  get numbers(): Float32Array {
    if (this.view.buffer !== this.memory.buffer) this.view = new Float32Array(this.memory.buffer);
    return this.view;
  }

  /** The address of room for `count` numbers. */
  take(count: number): number {
    const bytes = Math.max(ALIGNED, Math.ceil((count * 4) / ALIGNED) * ALIGNED);
    let best = -1;
    let bestBytes = Infinity;
    for (let i = 0; i < this.freeList.length; i++) {
      const size = this.freeList[i]!.bytes;
      if (size >= bytes && size < bestBytes) {
        best = i;
        bestBytes = size;
        if (size === bytes) break;
      }
    }
    if (best >= 0) {
      const block = this.freeList[best]!;
      const at = block.at;
      if (block.bytes === bytes) this.freeList.splice(best, 1);
      else {
        block.at += bytes;
        block.bytes -= bytes;
      }
      return at;
    }
    const at = this.end;
    this.end += bytes;
    const missing = Math.ceil((this.end - this.memory.buffer.byteLength) / PAGE);
    if (missing > 0) this.memory.grow(missing);
    return at;
  }

  give(at: number, count: number): void {
    const bytes = Math.max(ALIGNED, Math.ceil((count * 4) / ALIGNED) * ALIGNED);
    let lo = 0;
    let hi = this.freeList.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.freeList[mid]!.at < at) lo = mid + 1;
      else hi = mid;
    }
    const prev = lo > 0 ? this.freeList[lo - 1]! : null;
    const next = lo < this.freeList.length ? this.freeList[lo]! : null;
    const mergePrev = prev !== null && prev.at + prev.bytes === at;
    const mergeNext = next !== null && at + bytes === next.at;
    let idx = lo;
    if (mergePrev && mergeNext) {
      prev.bytes += bytes + next.bytes;
      this.freeList.splice(lo, 1);
      idx = lo - 1;
    } else if (mergePrev) {
      prev.bytes += bytes;
      idx = lo - 1;
    } else if (mergeNext) {
      next.at = at;
      next.bytes += bytes;
    } else {
      this.freeList.splice(lo, 0, { at, bytes });
    }
    const tail = this.freeList[idx];
    if (tail && idx === this.freeList.length - 1 && tail.at + tail.bytes === this.end) {
      this.end = tail.at;
      this.freeList.pop();
    }
  }
}
