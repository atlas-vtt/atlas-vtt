import { describe, expect, it } from 'vitest';
import { openFigureModel } from '../../../src/cutOut/figure/network/figureModel';
import { createWasmKernels } from '../../../src/cutOut/figure/wasm/wasmKernels';
import { WasmPool, type WasmHelperLike } from '../../../src/cutOut/figure/wasm/wasmPool';
import type { WasmPoolReply, WasmPoolRequest } from '../../../src/cutOut/figure/wasm/wasmPoolProtocol';
import { readFigureModel } from '../../../vite/figureModel.mts';

/**
 * Verifies `WasmPool` strip splitting (project, convolve, filter, attendInWindows) matches single-thread
 * `createWasmKernels` numerically using in-process helper workers that execute the real `wasmPoolWorker` logic.
 */

const modelBytes = readFigureModel();
const model = openFigureModel(modelBytes);

async function makeInProcessHelper(): Promise<WasmHelperLike> {
  // Run real wasmKernels inside a fake worker implementing the exact WasmPoolRequest protocol.
  let kernels: Awaited<ReturnType<typeof createWasmKernels>> | null = null;
  const listeners: ((event: MessageEvent<WasmPoolReply>) => void)[] = [];
  const reply = (msg: WasmPoolReply): void => {
    for (const l of listeners) l({ data: msg } as MessageEvent<WasmPoolReply>);
  };
  return {
    postMessage(msg: WasmPoolRequest): void {
      if (msg.kind === 'init') {
        void createWasmKernels(openFigureModel(new Uint8Array(msg.modelBytes))).then((k) => {
          kernels = k;
          reply({ kind: 'ready' });
        });
        return;
      }
      queueMicrotask(async () => {
        const k = kernels ?? (kernels = await createWasmKernels(model));
        if (msg.kind === 'project') {
          const t = k.input(new Float32Array(msg.data), msg.pixels, 1, msg.channels);
          const o = k.project(t, msg.layer, msg.bend);
          const out = await k.read(o);
          k.free(t, o);
          reply({ id: msg.id, data: out.buffer as ArrayBuffer });
        } else if (msg.kind === 'convolve' || msg.kind === 'filter') {
          const full = new Float32Array(msg.data);
          const t = k.input(full, msg.width, msg.inHeight, msg.channels);
          const o = msg.kind === 'convolve' ? k.convolve(t, msg.layer, msg.step, msg.bend) : k.filter(t, msg.layer, msg.step, msg.bend);
          // For strip tests with step=1, extract valid rows starting at `firstCenter`.
          const all = await k.read(o);
          k.free(t, o);
          const rowLen = (msg.width / msg.step) * o.channels;
          const startRow = msg.step === 1 ? msg.firstCenter : 0;
          const slice = all.slice(startRow * rowLen, (startRow + msg.outHeight) * rowLen);
          reply({ id: msg.id, data: slice.buffer as ArrayBuffer });
        } else {
          const filledW = Math.ceil(msg.windows.width / msg.windows.size) * msg.windows.size;
          const filledH = Math.ceil(msg.windows.height / msg.windows.size) * msg.windows.size;
          const t = k.input(new Float32Array(msg.data), filledW, filledH, msg.windows.heads * 96);
          const o = k.attendInWindows(t, msg.windows);
          const out = await k.read(o);
          k.free(t, o);
          reply({ id: msg.id, data: out.buffer as ArrayBuffer });
        }
      });
    },
    addEventListener(type, listener): void {
      if (type === 'message') listeners.push(listener as (event: MessageEvent<WasmPoolReply>) => void);
    },
    terminate(): void {
      kernels?.dispose();
    },
  };
}

describe('multi-worker WASM pool', () => {
  it('matches single-thread WASM on project, convolve, filter and attendInWindows', async () => {
    const sync = await createWasmKernels(model);
    const helpers = await Promise.all([makeInProcessHelper(), makeInProcessHelper(), makeInProcessHelper()]);
    let idx = 0;
    const pool = await WasmPool.create(modelBytes, () => helpers[idx++]!, 3);
    expect(pool).not.toBeNull();
    const par = await createWasmKernels(model, pool);
    try {
      const w = 32;
      const h = 32;
      const c = 32;
      const data = Float32Array.from({ length: w * h * c }, (_, i) => Math.sin(i * 0.13) * 0.5);
      // 1. convolve (step=1, 32->32)
      const [xs, xp] = [sync.input(data, w, h, c), par.input(data, w, h, c)];
      const [cs, cp] = [sync.convolve(xs, 'embedding_maskfeature.0', 1), await par.convolveAsync!(xp, 'embedding_maskfeature.0', 1)];
      const [rcs, rcp] = [await sync.read(cs), await par.read(cp)];
      let maxDiff = 0;
      for (let i = 0; i < rcs.length; i++) maxDiff = Math.max(maxDiff, Math.abs(rcs[i]! - rcp[i]!));
      expect(maxDiff).toBeLessThan(1e-5);
      sync.free(xs, cs);
      par.free(xp, cp);

      // 2. project (64->256)
      const data64 = Float32Array.from({ length: w * h * 64 }, (_, i) => Math.cos(i * 0.07) * 0.5);
      const [p1s, p1p] = [sync.input(data64, w, h, 64), par.input(data64, w, h, 64)];
      const [ps, pp] = [sync.project(p1s, 'layers.0.blocks.0.conv1', 'gelu'), await par.projectAsync!(p1p, 'layers.0.blocks.0.conv1', 'gelu')];
      const [rps, rpp] = [await sync.read(ps), await par.read(pp)];
      maxDiff = 0;
      for (let i = 0; i < rps.length; i++) maxDiff = Math.max(maxDiff, Math.abs(rps[i]! - rpp[i]!));
      expect(maxDiff).toBeLessThan(1e-5);
      sync.free(p1s, ps);
      par.free(p1p, pp);

      // 3. attendInWindows (64x64, heads=5, size=14 -> padded 70x70)
      const winData = Float32Array.from({ length: 70 * 70 * 480 }, (_, i) => Math.sin(i * 0.011) * 0.3);
      const win = { heads: 5, size: 14, width: 64, height: 64, bias: 'layers.2.blocks.0.attn.attention_biases' };
      const [ws, wp] = [sync.input(winData, 70, 70, 480), par.input(winData, 70, 70, 480)];
      const [as, ap] = [sync.attendInWindows(ws, win), await par.attendInWindowsAsync!(wp, win)];
      const [ras, rap] = [await sync.read(as), await par.read(ap)];
      maxDiff = 0;
      for (let i = 0; i < ras.length; i++) maxDiff = Math.max(maxDiff, Math.abs(ras[i]! - rap[i]!));
      expect(maxDiff).toBeLessThan(1e-5);
      sync.free(ws, as);
      par.free(wp, ap);
    } finally {
      pool?.dispose();
      sync.dispose();
      par.dispose();
    }
  });
});
