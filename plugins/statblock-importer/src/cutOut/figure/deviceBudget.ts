/**
 * Memory and concurrency hints for constrained mobile WebViews (e.g. WKWebView's ~300–400 MB page limit)
 * where `navigator.deviceMemory` is often omitted and spawning extra WASM workers or keeping large caches risks OOM.
 */

const MOBILE_UA = /iPhone|iPad|iPod|Android|Mobile/i;

export interface DeviceSignals {
  readonly deviceMemory?: number | undefined;
  readonly userAgent?: string | undefined;
  readonly maxTouchPoints?: number | undefined;
  readonly hardwareConcurrency?: number | undefined;
}

function currentSignals(): DeviceSignals {
  if (typeof navigator === 'undefined') return {};
  const nav = navigator as Navigator & { readonly deviceMemory?: number };
  return {
    deviceMemory: nav.deviceMemory,
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    hardwareConcurrency: nav.hardwareConcurrency,
  };
}

/** True on phones, tablets (including desktop-UA iPadOS), or browsers reporting <= 4 GB device memory. */
export function constrainedDevice(signals: DeviceSignals = currentSignals()): boolean {
  if (typeof signals.deviceMemory === 'number' && signals.deviceMemory <= 4) return true;
  const ua = signals.userAgent ?? '';
  if (MOBILE_UA.test(ua)) return true;
  return (signals.maxTouchPoints ?? 0) > 1 && /Macintosh/i.test(ua);
}

/** Extra WebAssembly helper workers beside the cut worker: 0 on constrained devices so WASM RAM stays bounded. */
export function wasmHelperCount(signals: DeviceSignals = currentSignals()): number {
  if (constrainedDevice(signals)) return 0;
  const cores = signals.hardwareConcurrency || 4;
  return Math.min(3, Math.max(1, cores - 1));
}

/** Maximum WebGL2 spare texture pool bytes. */
export function glSpareBytes(signals: DeviceSignals = currentSignals()): number {
  return constrainedDevice(signals) ? 4 * 1024 * 1024 : 16 * 1024 * 1024;
}

/** True when an error signals out-of-memory or unsupported WASM/buffer allocation that should degrade instead of crash. */
export function isAllocationError(error: unknown): boolean {
  if (error instanceof RangeError) return true;
  if (typeof WebAssembly !== 'undefined' && (error instanceof WebAssembly.RuntimeError || error instanceof WebAssembly.CompileError)) return true;
  if (error instanceof Error) return /out of memory|allocation|cannot allocate|array buffer/i.test(error.message);
  return false;
}
