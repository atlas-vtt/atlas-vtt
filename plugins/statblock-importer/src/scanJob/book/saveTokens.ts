import type { TokenLibrary } from '../../atlas/atlasLibrary';
import { fileKey, type LibraryToken, type PendingToken } from './bookDraft';
import type { TokenArt } from './bookPlan';
import { applyPlannedToken, ringedArt, type PlannedTokenWork, type TokenRecord } from './libraryTokens';

/** Bounded concurrent Atlas writes during an import: keeps worker pools busy while capping transient memory. */
export const TOKEN_CONCURRENCY = 4;

/** Maximum in-flight renders plus buffered pictures waiting for Atlas writers so PDF workers stay ahead without unbounded RAM. */
export const TOKEN_PREFETCH = 12;

/** Maximum crops from one page dispatched in a single microtask batch (matches `MAX_REGION_BATCH` headroom). */
const MAX_PAGE_BATCH = 12;

/** How many completed library tokens accumulate before flushing the Draft's `library` record to disk. */
export const RECORD_BATCH = 16;

export type ActiveTokenWork = Extract<PlannedTokenWork, { readonly kind: 'create' | 'update' }>;

export interface TokenBatchInput {
  readonly tokens: TokenLibrary;
  readonly work: readonly ActiveTokenWork[];
  readonly artPicture: (art: TokenArt) => Promise<ArrayBuffer>;
  readonly library: Map<string, LibraryToken>;
  readonly tell: () => void;
  readonly pending: (token: PendingToken, collectionId: string) => Promise<void>;
  readonly pendingBatch?: ((tokens: readonly PendingToken[], collectionId: string) => Promise<void>) | undefined;
  readonly withPictureHelpers?: (<T>(pagesNeeded: number, use: () => Promise<T>) => Promise<T>) | undefined;
  readonly tag: string | null;
  readonly stopped: () => boolean;
  readonly signal?: AbortSignal | undefined;
  readonly onDone: (token: LibraryToken) => void;
  readonly onFailed: (name: string, error: unknown) => void;
  readonly onStep: () => Promise<void>;
}

/** Whether `item` needs its art rendered/read before Atlas can write it. */
function needsArt(item: ActiveTokenWork): boolean {
  return item.kind === 'create' || item.artChanged;
}

/** The PDF page `item` renders a crop from, or `null` when it renders no PDF crop. */
function cropPageOf(item: ActiveTokenWork): number | null {
  return needsArt(item) && item.planned.art.kind === 'crop' ? item.planned.art.crop.page : null;
}

/**
 * Groups PDF-crop items by page (in first-seen page order, keeping relative order within each page)
 * so same-page crops dispatch in the same microtask and share one MuPDF display list via `regionBatch`.
 * Items that need no PDF crop come first so Atlas can write them immediately.
 */
export function orderTokenWork(work: readonly ActiveTokenWork[]): ActiveTokenWork[] {
  const nonCrop: ActiveTokenWork[] = [];
  const byPage = new Map<number, ActiveTokenWork[]>();
  for (const item of work) {
    const page = cropPageOf(item);
    if (page === null) {
      nonCrop.push(item);
      continue;
    }
    let group = byPage.get(page);
    if (!group) {
      group = [];
      byPage.set(page, group);
    }
    group.push(item);
  }
  const ordered = [...nonCrop];
  for (const group of byPage.values()) ordered.push(...group);
  return ordered;
}

/** Records all pending `'create'` tokens per collection in one Draft write each before any Atlas `create` call runs. */
async function recordPendingCreates(
  work: readonly ActiveTokenWork[],
  pendingBatch: NonNullable<TokenBatchInput['pendingBatch']>,
  stopped: () => boolean,
): Promise<boolean> {
  const byCollection = new Map<string, PendingToken[]>();
  for (const item of work) {
    if (item.kind !== 'create') continue;
    const list = byCollection.get(item.planned.collectionId) ?? [];
    list.push({ of: item.planned.of, made: item.targetMade });
    byCollection.set(item.planned.collectionId, list);
  }
  for (const [collectionId, pending] of byCollection) {
    if (stopped()) return false;
    await pendingBatch(pending, collectionId);
  }
  return true;
}

/** Distinct PDF pages whose crops need to be rendered in this batch. */
function pagesToRender(work: readonly ActiveTokenWork[]): number {
  const pages = new Set<number>();
  for (const item of work) {
    const page = cropPageOf(item);
    if (page !== null) pages.add(page);
  }
  return pages.size;
}

interface ReadyItem {
  readonly item: ActiveTokenWork;
  readonly nameKey: string | null;
  readonly nameSeq: number;
  readonly outcome: { readonly ok: true; readonly image: ArrayBuffer | null } | { readonly ok: false; readonly error: unknown };
}

/** Counts how many consecutive items starting at `cursor` share the same PDF page (capped at `MAX_PAGE_BATCH`). */
function nextPageRun(ordered: readonly ActiveTokenWork[], cursor: number): number {
  const page = cropPageOf(ordered[cursor]!);
  if (page === null) return 1;
  let end = cursor + 1;
  while (end < ordered.length && end - cursor < MAX_PAGE_BATCH && cropPageOf(ordered[end]!) === page) end++;
  return end - cursor;
}

/**
 * Runs every token `'create'` and `'update'` in a two-stage bounded producer/consumer pipeline:
 * the producer groups crops by PDF page and dispatches same-page runs in one microtask (up to `TOKEN_PREFETCH`)
 * so `PdfWorkerClient` merges them onto one MuPDF display list while Atlas writes earlier tokens across
 * `TOKEN_CONCURRENCY` consumers. Same-name creates in one collection stay strictly ordered for crash recovery.
 */
export async function runTokenWork(input: TokenBatchInput): Promise<void> {
  const { tokens, artPicture, library, tell, pending, pendingBatch, tag, stopped, signal, onDone, onFailed, onStep } = input;
  if (input.work.length === 0 || stopped()) return;
  const work = orderTokenWork(input.work);
  let batchedPending = false;
  if (pendingBatch) {
    if (!(await recordPendingCreates(work, pendingBatch, stopped))) return;
    batchedPending = true;
  }

  let unflushed = 0;
  const flush = (): void => {
    if (unflushed === 0) return;
    unflushed = 0;
    tell();
  };
  const record: TokenRecord = {
    keep: (token) => {
      library.set(fileKey(token.of), token);
      if (++unflushed >= RECORD_BATCH) flush();
    },
    forget: (token) => {
      library.delete(fileKey(token.of));
      if (++unflushed >= RECORD_BATCH) flush();
    },
    pending,
  };

  // Pre-assign deterministic per-(collection, name) sequence numbers so same-name creates never race or deadlock.
  const assignedSeq = new Map<string, number>();
  const meta = work.map((item) => {
    if (item.kind !== 'create') return { item, nameKey: null as string | null, nameSeq: 0 };
    const nameKey = `${item.planned.collectionId}\0${item.planned.name}`;
    const nameSeq = assignedSeq.get(nameKey) ?? 0;
    assignedSeq.set(nameKey, nameSeq + 1);
    return { item, nameKey, nameSeq };
  });

  const runPipeline = async (): Promise<void> => {
    let cursor = 0;
    let inFlight = 0;
    const ready: ReadyItem[] = [];
    const nextAllowed = new Map<string, number>();
    const waiters: (() => void)[] = [];

    const wake = (): void => {
      while (waiters.length > 0) waiters.shift()?.();
    };

    const enqueue = (entry: ReadyItem): void => {
      if (!stopped()) ready.push(entry);
      wake();
    };

    const onAbort = (): void => wake();
    signal?.addEventListener('abort', onAbort, { once: true });

    const fill = (): void => {
      let pushed = false;
      while (!stopped() && cursor < meta.length) {
        const queued = inFlight + ready.length;
        const capacity = TOKEN_PREFETCH - queued;
        if (capacity <= 0) break;
        const run = nextPageRun(work, cursor);
        // Wait for enough prefetch room to dispatch a whole same-page batch together while earlier renders/items are still buffered.
        if (run > capacity && queued > 0) break;
        const count = Math.min(run, capacity);
        for (let i = 0; i < count; i++) {
          const entry = meta[cursor++]!;
          if (!needsArt(entry.item)) {
            ready.push({ ...entry, outcome: { ok: true, image: null } });
            pushed = true;
            continue;
          }
          inFlight++;
          const art = ringedArt(tokens, entry.item.planned.art);
          void artPicture(art).then(
            (image) => {
              inFlight--;
              enqueue({ ...entry, outcome: { ok: true, image } });
              fill();
            },
            (error: unknown) => {
              inFlight--;
              enqueue({ ...entry, outcome: { ok: false, error } });
              fill();
            },
          );
        }
      }
      if (pushed) wake();
    };

    const takeEligible = (): ReadyItem | null => {
      for (let i = 0; i < ready.length; i++) {
        const candidate = ready[i]!;
        if (candidate.nameKey === null || candidate.nameSeq === (nextAllowed.get(candidate.nameKey) ?? 0)) {
          ready.splice(i, 1);
          return candidate;
        }
      }
      return null;
    };

    const nextItem = async (): Promise<ReadyItem | null> => {
      while (!stopped()) {
        fill();
        const taken = takeEligible();
        if (taken) {
          fill();
          return taken;
        }
        if (cursor >= meta.length && inFlight === 0 && ready.length === 0) return null;
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
        });
      }
      return null;
    };

    const runners = Math.min(TOKEN_CONCURRENCY, work.length);
    try {
      await Promise.all(Array.from({ length: runners }, async () => {
        for (;;) {
          const current = await nextItem();
          if (!current || stopped()) return;
          try {
            if (!current.outcome.ok) throw current.outcome.error;
            const prefetched = current.outcome.image;
            const drawer = (art: TokenArt): Promise<ArrayBuffer> => (prefetched !== null ? Promise.resolve(prefetched) : artPicture(art));
            const made = await applyPlannedToken(tokens, current.item, drawer, record, tag, batchedPending && current.item.kind === 'create');
            onDone(made);
          } catch (error: unknown) {
            onFailed(current.item.planned.name, error);
          } finally {
            if (current.nameKey !== null) {
              nextAllowed.set(current.nameKey, current.nameSeq + 1);
              wake();
            }
          }
          await onStep();
        }
      }));
    } finally {
      signal?.removeEventListener('abort', onAbort);
      wake();
      flush();
    }
  };

  const pages = pagesToRender(work);
  if (input.withPictureHelpers && pages > 0) await input.withPictureHelpers(pages, runPipeline);
  else await runPipeline();
}
