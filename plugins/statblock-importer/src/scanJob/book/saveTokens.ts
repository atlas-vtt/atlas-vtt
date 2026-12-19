import type { TokenLibrary } from '../../atlas/atlasLibrary';
import { fileKey, type LibraryToken, type PendingToken } from './bookDraft';
import type { TokenArt } from './bookPlan';
import { applyPlannedToken, type PlannedTokenWork, type TokenRecord } from './libraryTokens';

/** Bounded concurrent token renders and Atlas writes during an import: keeps worker pools busy while capping transient memory. */
export const TOKEN_CONCURRENCY = 4;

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
  readonly onDone: (token: LibraryToken) => void;
  readonly onFailed: (name: string, error: unknown) => void;
  readonly onStep: () => Promise<void>;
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
    if ((item.kind === 'create' || item.artChanged) && item.planned.art.kind === 'crop') {
      pages.add(item.planned.art.crop.page);
    }
  }
  return pages.size;
}

/**
 * Runs every token `'create'` and `'update'` in a bounded concurrent pipeline (`TOKEN_CONCURRENCY`), opening
 * helper PDF workers when several pages are rendered, batching `pending` and `recordSaved` Draft flushes, and
 * serializing same-name creates so crash recovery (`foundPending`) stays deterministic.
 */
export async function runTokenWork(input: TokenBatchInput): Promise<void> {
  const { tokens, work, artPicture, library, tell, pending, pendingBatch, tag, stopped, onDone, onFailed, onStep } = input;
  if (work.length === 0 || stopped()) return;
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

  let cursor = 0;
  // Same-name creates in one collection wait in dispatch order so `foundPending` matches each name deterministically on crash.
  const nameLocks = new Map<string, Promise<void>>();
  const reserveCreateOrder = (item: ActiveTokenWork): { readonly wait: Promise<void>; readonly release: () => void } => {
    if (item.kind !== 'create') return { wait: Promise.resolve(), release: () => undefined };
    const key = `${item.planned.collectionId}\0${item.planned.name}`;
    const wait = nameLocks.get(key) ?? Promise.resolve();
    let release = (): void => undefined;
    nameLocks.set(key, new Promise<void>((resolve) => { release = resolve; }));
    return { wait, release };
  };

  const runPool = async (): Promise<void> => {
    const runners = Math.min(TOKEN_CONCURRENCY, work.length);
    try {
      await Promise.all(Array.from({ length: runners }, async () => {
        while (!stopped()) {
          const item = work[cursor++];
          if (!item) return;
          const gate = reserveCreateOrder(item);
          const orderedTokens: TokenLibrary = item.kind === 'create'
            ? { ...tokens, create: async (next) => { await gate.wait; return tokens.create(next); } }
            : tokens;
          try {
            const made = await applyPlannedToken(orderedTokens, item, artPicture, record, tag, batchedPending && item.kind === 'create');
            onDone(made);
          } catch (error: unknown) {
            onFailed(item.planned.name, error);
          } finally {
            gate.release();
          }
          await onStep();
        }
      }));
    } finally {
      flush();
    }
  };

  const pages = pagesToRender(work);
  if (input.withPictureHelpers && pages > 0) await input.withPictureHelpers(pages, runPool);
  else await runPool();
}
