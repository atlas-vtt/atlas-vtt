import type { Rect } from '../geometry/rect';
import { WorkerTaskError, type PageBitmap, type PictureSpec, type RegionSpec, type WorkerMethod, type WorkerRequest, type WorkerResults } from './protocol';

/** Maximum regions or pictures combined into one per-page worker message. */
export const MAX_REGION_BATCH = 16;

export interface BatchableTask {
  readonly request: WorkerRequest;
  readonly hangMs: number;
  readonly settled: boolean;
}

export function isRegionRender(request: WorkerRequest): request is { readonly method: 'render'; readonly page: number; readonly rect: Rect; readonly scale: number } {
  return request.method === 'render' && request.rect !== null && request.draws === undefined;
}

export function isPictureRender(request: WorkerRequest): request is { readonly method: 'render-pictures'; readonly page: number; readonly pictures: readonly PictureSpec[] } {
  return request.method === 'render-pictures';
}

export function isBatchableRender(request: WorkerRequest): boolean {
  return isRegionRender(request) || isPictureRender(request);
}

export interface BatchedCall {
  readonly request: Extract<WorkerRequest, { method: 'render-regions' | 'render-pictures' }>;
  readonly hangMs: number;
  readonly resolve: (result: WorkerResults[WorkerMethod]) => void;
  readonly reject: (error: WorkerTaskError) => void;
}

/** Builds the `render-regions` payload and settlement handlers for a non-empty group of same-page region tasks. */
export function buildRegionBatch<T extends BatchableTask>(
  page: number,
  group: readonly T[],
  settle: (task: T, outcome: WorkerResults[WorkerMethod] | WorkerTaskError) => void,
): BatchedCall {
  const regions: RegionSpec[] = [];
  for (const entry of group) {
    if (isRegionRender(entry.request)) regions.push({ rect: entry.request.rect, scale: entry.request.scale });
  }
  return {
    request: { method: 'render-regions', page, regions },
    hangMs: Math.max(...group.map((entry) => entry.hangMs)),
    resolve: (result) => {
      const bitmaps = result as PageBitmap[];
      group.forEach((entry, index) => {
        const bitmap = bitmaps[index];
        if (!bitmap) settle(entry, new WorkerTaskError('internal', 'Missing region render in batch reply.'));
        else if (entry.settled) bitmap.bitmap?.close();
        else settle(entry, bitmap);
      });
    },
    reject: (error) => {
      for (const entry of group) settle(entry, error);
    },
  };
}

/** Closes any transferred `ImageBitmap` in a reply whose caller already aborted before the worker finished. */
export function closeUnusedBitmaps(result: WorkerResults[WorkerMethod]): void {
  if (!result || typeof result !== 'object') return;
  if (Array.isArray(result)) {
    for (const item of result) {
      if (item && typeof item === 'object' && 'bitmap' in item) item.bitmap?.close();
    }
    return;
  }
  if ('bitmap' in result) result.bitmap?.close();
}

/** Builds a merged `render-pictures` payload so concurrent crops on one page share a single MuPDF display list. */
export function buildPictureBatch<T extends BatchableTask>(
  page: number,
  group: readonly T[],
  settle: (task: T, outcome: WorkerResults[WorkerMethod] | WorkerTaskError) => void,
): BatchedCall {
  const pictures: PictureSpec[] = [];
  const counts: number[] = [];
  for (const entry of group) {
    const own = isPictureRender(entry.request) ? entry.request.pictures : [];
    counts.push(own.length);
    pictures.push(...own);
  }
  return {
    request: { method: 'render-pictures', page, pictures },
    hangMs: Math.max(...group.map((entry) => entry.hangMs)),
    resolve: (result) => {
      const buffers = result as ArrayBuffer[];
      let offset = 0;
      group.forEach((entry, index) => {
        const count = counts[index] ?? 0;
        const slice = buffers.slice(offset, offset + count);
        offset += count;
        if (slice.length !== count) settle(entry, new WorkerTaskError('internal', 'Missing picture in batch reply.'));
        else if (!entry.settled) settle(entry, slice);
      });
    },
    reject: (error) => {
      for (const entry of group) settle(entry, error);
    },
  };
}
