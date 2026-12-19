import type { Rect } from '../geometry/rect';
import { WorkerTaskError, type PageBitmap, type RegionSpec, type WorkerMethod, type WorkerRequest, type WorkerResults } from './protocol';

/** Maximum regions combined into one per-page `render-regions` worker message. */
export const MAX_REGION_BATCH = 16;

export interface BatchableTask {
  readonly request: WorkerRequest;
  readonly hangMs: number;
  readonly settled: boolean;
}

export function isRegionRender(request: WorkerRequest): request is { readonly method: 'render'; readonly page: number; readonly rect: Rect; readonly scale: number } {
  return request.method === 'render' && request.rect !== null;
}

/** Builds the `render-regions` payload and settlement handlers for a non-empty group of same-page region tasks. */
export function buildRegionBatch<T extends BatchableTask>(
  page: number,
  group: readonly T[],
  settle: (task: T, outcome: WorkerResults[WorkerMethod] | WorkerTaskError) => void,
): {
  readonly request: Extract<WorkerRequest, { method: 'render-regions' }>;
  readonly hangMs: number;
  readonly resolve: (result: WorkerResults[WorkerMethod]) => void;
  readonly reject: (error: WorkerTaskError) => void;
} {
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
