import { describe, expect, it, vi } from 'vitest';
import type { PageArt } from '../../../src/cutOut/cutOut';
import { constrainedDevice, glSpareBytes, isAllocationError, wasmHelperCount } from '../../../src/cutOut/figure/deviceBudget';
import { WasmPool, type WasmHelperLike } from '../../../src/cutOut/figure/wasm/wasmPool';
import type { WasmPoolReply } from '../../../src/cutOut/figure/wasm/wasmPoolProtocol';
import { halfToFloat } from '../../../src/cutOut/figure/webgl/glKernels';
import { CutHost } from '../../../src/cutOut/work/CutHost';

describe('half-float readback decoding', () => {
  it('decodes IEEE-754 binary16 values accurately', () => {
    expect(halfToFloat(0x0000)).toBe(0);
    expect(Object.is(halfToFloat(0x8000), -0)).toBe(true);
    expect(halfToFloat(0x3c00)).toBe(1);
    expect(halfToFloat(0xbc00)).toBe(-1);
    expect(halfToFloat(0x4000)).toBe(2);
    expect(halfToFloat(0x3555)).toBeCloseTo(1 / 3, 3);
    expect(halfToFloat(0x7bff)).toBe(65504);
    expect(halfToFloat(0x0001)).toBeCloseTo(2 ** -24, 10);
    expect(halfToFloat(0x7c00)).toBe(Infinity);
    expect(halfToFloat(0xfc00)).toBe(-Infinity);
    expect(Number.isNaN(halfToFloat(0x7e00))).toBe(true);
  });
});

describe('constrained device budget and degradation', () => {
  it('detects mobile WebViews, iPadOS desktop UA, and low deviceMemory without affecting desktop', () => {
    expect(constrainedDevice({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', deviceMemory: 16, maxTouchPoints: 0 })).toBe(false);
    expect(constrainedDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 })).toBe(false);
    expect(constrainedDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', maxTouchPoints: 5 })).toBe(true);
    expect(constrainedDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 })).toBe(true);
    expect(constrainedDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 })).toBe(true);
    expect(constrainedDevice({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)', deviceMemory: 4 })).toBe(true);

    expect(wasmHelperCount({ userAgent: 'Mozilla/5.0 (iPhone)', hardwareConcurrency: 6 })).toBe(0);
    expect(wasmHelperCount({ userAgent: 'Mozilla/5.0 (X11; Linux)', deviceMemory: 16, hardwareConcurrency: 8 })).toBe(3);
    expect(glSpareBytes({ userAgent: 'Mozilla/5.0 (iPhone)' })).toBe(4 * 1024 * 1024);
    expect(glSpareBytes({ userAgent: 'Mozilla/5.0 (X11; Linux)', deviceMemory: 16 })).toBe(16 * 1024 * 1024);
  });

  it('recognizes allocation and WASM runtime/compile errors', () => {
    expect(isAllocationError(new RangeError('Array buffer allocation failed'))).toBe(true);
    expect(isAllocationError(new WebAssembly.RuntimeError('out of bounds'))).toBe(true);
    expect(isAllocationError(new Error('WebGL OUT OF MEMORY'))).toBe(true);
    expect(isAllocationError(new Error('network offline'))).toBe(false);
  });

  it('falls back to single-threaded WASM when a nested helper fails during init', async () => {
    const terminated = vi.fn();
    const broken = (): WasmHelperLike => {
      const listeners: ((event: MessageEvent<WasmPoolReply>) => void)[] = [];
      return {
        postMessage(): void {
          queueMicrotask(() => {
            for (const l of listeners) l({ data: { kind: 'init-error', error: 'Out of memory' } } as MessageEvent<WasmPoolReply>);
          });
        },
        addEventListener(type, listener): void {
          if (type === 'message') listeners.push(listener as (event: MessageEvent<WasmPoolReply>) => void);
        },
        terminate: terminated,
      };
    };
    const pool = await WasmPool.create(new Uint8Array(16), broken, 2);
    expect(pool).toBeNull();
    expect(terminated).toHaveBeenCalledTimes(2);
  });

  it('returns no figure instead of crashing when cutting runs out of memory', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const art: PageArt = {
      source: 'painted',
      bare: { width: 16, height: 16, rgba: new Uint8ClampedArray(16 * 16 * 4) },
      art: null,
      known: { width: 16, height: 16, data: new Uint8Array(16 * 16).fill(128) },
      print: [],
    };
    const host = new CutHost({
      prepare: () => ({
        mask: () => Promise.reject(new RangeError('Array buffer allocation failed')),
        steer: () => Promise.reject(new RangeError('Array buffer allocation failed')),
      }),
      paper: () => null,
      settle: (bare) => bare,
      toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
      encode: () => Promise.resolve(new ArrayBuffer(1)),
    });
    const ans = await host.answer({ key: 'oom', from: { art, framed: [2, 2, 14, 14] }, strokes: [], wish: { kind: 'figure' } });
    expect(ans).toEqual({ kind: 'figure', figure: null });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
