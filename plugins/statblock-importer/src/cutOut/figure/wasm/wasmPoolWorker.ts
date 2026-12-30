import { openFigureModel, type FigureModel } from '../network/figureModel';
import type { Bend } from '../network/kernels';
import { attendWindows, raisedByDistance } from './attention';
import { PANEL, simdKernels, type SimdKernels } from './simdKernels';
import { WasmMemory } from './wasmMemory';
import type { WasmPoolOp, WasmPoolReply, WasmPoolRequest } from './wasmPoolProtocol';

/**
 * Helper worker for multi-core WebAssembly inference when WebGL2 is unavailable.
 * Keeps memory bounded (~20 MB per helper) by holding int8 weights and freeing large unpacked encoder panels right after use.
 */

const TOGETHER = 64;
const CONV_BATCH = 4;
/** Small decoder matrices stay cached; large encoder matrices are unpacked on demand and freed immediately. */
const CACHE_LIMIT_FLOATS = 65_536;

interface State {
  readonly model: FigureModel;
  readonly memory: WasmMemory;
  readonly simd: SimdKernels;
  readonly cachedPanels: Map<string, { readonly at: number; readonly end: number; readonly outputs: number }>;
  readonly cachedFilters: Map<string, number>;
  readonly cachedRaise: Map<string, number>;
}

let statePromise: Promise<State> | null = null;

function packMatrix(model: FigureModel, memory: WasmMemory, name: string): { readonly at: number; readonly end: number; readonly outputs: number; readonly floats: number } {
  const { rows, columns, steps, scale, bias } = model.matrix(name);
  const floats = rows * (columns + 1);
  const at = memory.take(floats);
  const numbers = memory.numbers;
  for (let row = 0; row < rows; row++) {
    const to = at / 4 + Math.floor(row / PANEL) * PANEL * (columns + 1) + (row % PANEL);
    const factor = scale[row]!;
    numbers[to] = bias[row]!;
    const src = row * columns;
    for (let col = 0; col < columns; col++) numbers[to + (col + 1) * PANEL] = steps[src + col]! * factor;
  }
  return { at, end: at + floats * 4, outputs: rows, floats };
}

function packFilter(model: FigureModel, memory: WasmMemory, name: string): number {
  const { rows, columns, steps, scale, bias } = model.matrix(name);
  const at = memory.take(rows * (columns + 1));
  const numbers = memory.numbers;
  for (let row = 0; row < rows; row++) {
    const to = at / 4 + Math.floor(row / 4) * 4 * (columns + 1) + (row % 4);
    const factor = scale[row]!;
    numbers[to] = bias[row]!;
    const src = row * columns;
    for (let col = 0; col < columns; col++) numbers[to + (col + 1) * 4] = steps[src + col]! * factor;
  }
  return at;
}

function bent(simd: SimdKernels, at: number, count: number, bend: Bend): void {
  if (bend === 'gelu') simd.gelu(at, at + count * 4);
  else if (bend === 'relu') simd.relu(at, at + count * 4);
}

function withMatrix<T>(state: State, name: string, run: (p: { readonly at: number; readonly end: number; readonly outputs: number }) => T): T {
  const cached = state.cachedPanels.get(name);
  if (cached) return run(cached);
  const packed = packMatrix(state.model, state.memory, name);
  if (packed.floats <= CACHE_LIMIT_FLOATS) {
    state.cachedPanels.set(name, packed);
    return run(packed);
  }
  try {
    return run(packed);
  } finally {
    state.memory.give(packed.at, packed.floats);
  }
}

function runOp(state: State, op: WasmPoolOp): ArrayBuffer {
  const { memory, simd, model } = state;
  const input = new Float32Array(op.data);
  const inAt = memory.take(input.length);
  memory.numbers.set(input, inAt / 4);
  try {
    if (op.kind === 'project') {
      return withMatrix(state, op.layer, ({ at, end, outputs }) => {
        const outCount = op.pixels * outputs;
        const outAt = memory.take(outCount);
        try {
          for (let first = 0; first < op.pixels; first += TOGETHER) {
            const count = Math.min(TOGETHER, op.pixels - first);
            const to = outAt + first * outputs * 4;
            simd.multiply(inAt + first * op.channels * 4, count, op.channels * 4, at, end, to, outputs * 4);
            bent(simd, to, count * outputs, op.bend);
          }
          return memory.numbers.slice(outAt / 4, outAt / 4 + outCount).buffer;
        } finally {
          memory.give(outAt, outCount);
        }
      });
    }
    if (op.kind === 'convolve') {
      const { width, inHeight, outHeight, channels, step, firstCenter, bend } = op;
      const outWidth = width / step;
      return withMatrix(state, op.layer, ({ at, end, outputs }) => {
        const outCount = outWidth * outHeight * outputs;
        const outAt = memory.take(outCount);
        const rowSize = (width + 2) * channels;
        const rows = [memory.take(rowSize), memory.take(rowSize), memory.take(rowSize)] as const;
        const batchRows = Math.min(CONV_BATCH, outHeight);
        const gathered = memory.take(batchRows * outWidth * 9 * channels);
        const { numbers } = memory;
        const from = inAt / 4;
        const fillRow = (slot: number, y: number): number => {
          const room = rows[slot]!;
          const r4 = room / 4;
          numbers.fill(0, r4, r4 + channels);
          numbers.fill(0, r4 + (width + 1) * channels, r4 + rowSize);
          if (y >= 0 && y < inHeight) numbers.copyWithin(r4 + channels, from + y * width * channels, from + (y + 1) * width * channels);
          else numbers.fill(0, r4 + channels, r4 + (width + 1) * channels);
          return room;
        };
        try {
          for (let yStart = 0; yStart < outHeight; yStart += batchRows) {
            const countRows = Math.min(batchRows, outHeight - yStart);
            for (let b = 0; b < countRows; b++) {
              const sy = firstCenter + (yStart + b) * step;
              const above = fillRow(0, sy - 1);
              const middle = fillRow(1, sy);
              const below = fillRow(2, sy + 1);
              simd.gatherRow(above, middle, below, outWidth, step * channels * 4, channels * 4, gathered + b * outWidth * 9 * channels * 4);
            }
            const to = outAt + yStart * outWidth * outputs * 4;
            simd.multiply(gathered, countRows * outWidth, 9 * channels * 4, at, end, to, outputs * 4);
            bent(simd, to, countRows * outWidth * outputs, bend);
          }
          return memory.numbers.slice(outAt / 4, outAt / 4 + outCount).buffer;
        } finally {
          memory.give(gathered, batchRows * outWidth * 9 * channels);
          for (const room of rows) memory.give(room, rowSize);
          memory.give(outAt, outCount);
        }
      });
    }
    if (op.kind === 'filter') {
      const { width, inHeight, outHeight, channels, step, firstCenter, bend, layer } = op;
      const outWidth = width / step;
      let weights = state.cachedFilters.get(layer);
      if (weights === undefined) state.cachedFilters.set(layer, weights = packFilter(model, memory, layer));
      const outCount = outWidth * outHeight * channels;
      const outAt = memory.take(outCount);
      const rowSize = (width + 2) * channels;
      const rows = [memory.take(rowSize), memory.take(rowSize), memory.take(rowSize)] as const;
      const { numbers } = memory;
      const from = inAt / 4;
      const fillRow = (slot: number, y: number): number => {
        const room = rows[slot]!;
        const r4 = room / 4;
        numbers.fill(0, r4, r4 + channels);
        numbers.fill(0, r4 + (width + 1) * channels, r4 + rowSize);
        if (y >= 0 && y < inHeight) numbers.copyWithin(r4 + channels, from + y * width * channels, from + (y + 1) * width * channels);
        else numbers.fill(0, r4 + channels, r4 + (width + 1) * channels);
        return room;
      };
      try {
        for (let oy = 0; oy < outHeight; oy++) {
          const sy = firstCenter + oy * step;
          const to = outAt + oy * outWidth * channels * 4;
          simd.filterRow(fillRow(0, sy - 1), fillRow(1, sy), fillRow(2, sy + 1), outWidth, step * channels * 4, channels * 4, weights, to);
          bent(simd, to, outWidth * channels, bend);
        }
        return memory.numbers.slice(outAt / 4, outAt / 4 + outCount).buffer;
      } finally {
        for (const room of rows) memory.give(room, rowSize);
        memory.give(outAt, outCount);
      }
    }
    const { windows } = op;
    let raise = state.cachedRaise.get(windows.bias);
    if (raise === undefined) state.cachedRaise.set(windows.bias, raise = raisedByDistance(memory, model.vector(windows.bias), windows));
    const outCount = windows.width * windows.height * windows.heads * 32;
    const outAt = memory.take(outCount);
    try {
      attendWindows(simd, memory, inAt / 4, outAt / 4, windows, raise);
      return memory.numbers.slice(outAt / 4, outAt / 4 + outCount).buffer;
    } finally {
      memory.give(outAt, outCount);
    }
  } finally {
    memory.give(inAt, input.length);
  }
}

self.addEventListener('message', ({ data: msg }: MessageEvent<WasmPoolRequest>) => {
  if (msg.kind === 'init') {
    statePromise = (async () => {
      try {
        // 64 MiB cap per helper (actual peak ~25 MiB): avoids reserving 2 GiB virtual space per worker on mobile WebViews.
        const memory = new WasmMemory(1024);
        const simd = await simdKernels(memory.memory, msg.wasmBytes);
        const state: State = {
          model: openFigureModel(new Uint8Array(msg.modelBytes)),
          memory,
          simd,
          cachedPanels: new Map(),
          cachedFilters: new Map(),
          cachedRaise: new Map(),
        };
        const ready: WasmPoolReply = { kind: 'ready' };
        self.postMessage(ready);
        return state;
      } catch (error: unknown) {
        const failed: WasmPoolReply = { kind: 'init-error', error: error instanceof Error ? error.message : String(error) };
        self.postMessage(failed);
        throw error;
      }
    })();
    void statePromise.catch(() => undefined);
    return;
  }
  void statePromise?.then((state) => {
    try {
      const data = runOp(state, msg);
      const reply: WasmPoolReply = { id: msg.id, data };
      self.postMessage(reply, { transfer: [data] });
    } catch (error: unknown) {
      const reply: WasmPoolReply = { id: msg.id, error: error instanceof Error ? error.message : String(error) };
      self.postMessage(reply);
    }
  }, (error: unknown) => {
    const reply: WasmPoolReply = { id: msg.id, error: error instanceof Error ? error.message : String(error) };
    self.postMessage(reply);
  });
});
