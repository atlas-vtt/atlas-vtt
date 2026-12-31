import type { Bend, Windows } from '../network/kernels';

/** Messages between `WasmPool` (in `cutWorker`) and its helper workers for multi-core CPU inference without SharedArrayBuffer. */

/**
 * 128 MiB virtual ceiling per helper: with 1 helper (`lanes = 2`), `layers.0.blocks.0.conv2` needs 75.8 MiB;
 * physical pages are only committed as grown (~38 MiB/helper at 3 helpers, ~76 MiB at 1 helper).
 */
export const HELPER_MAX_PAGES = 2048;

export type WasmPoolInit = {
  readonly kind: 'init';
  readonly modelBytes: ArrayBuffer;
  readonly wasmBytes: ArrayBuffer;
};

export type WasmPoolOp =
  | {
    readonly kind: 'project';
    readonly id: number;
    readonly layer: string;
    readonly bend: Bend;
    readonly pixels: number;
    readonly channels: number;
    readonly data: ArrayBuffer;
  }
  | {
    readonly kind: 'convolve';
    readonly id: number;
    readonly layer: string;
    readonly step: 1 | 2;
    readonly bend: Bend;
    readonly width: number;
    readonly inHeight: number;
    readonly outHeight: number;
    readonly channels: number;
    /** Row index inside `data` corresponding to output row 0's centre (`0` when padded at top, `1` when halo row is present). */
    readonly firstCenter: number;
    readonly data: ArrayBuffer;
  }
  | {
    readonly kind: 'filter';
    readonly id: number;
    readonly layer: string;
    readonly step: 1 | 2;
    readonly bend: Bend;
    readonly width: number;
    readonly inHeight: number;
    readonly outHeight: number;
    readonly channels: number;
    readonly firstCenter: number;
    readonly data: ArrayBuffer;
  }
  | {
    readonly kind: 'attendInWindows';
    readonly id: number;
    readonly windows: Windows;
    readonly data: ArrayBuffer;
  };

export type WasmPoolRequest = WasmPoolInit | WasmPoolOp;

export type WasmPoolReply =
  | { readonly kind: 'ready' }
  | { readonly kind: 'init-error'; readonly error: string }
  | { readonly id: number; readonly data: ArrayBuffer }
  | { readonly id: number; readonly error: string };
