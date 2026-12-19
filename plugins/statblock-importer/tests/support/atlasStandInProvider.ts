import type { BookMenuItem, BookProvider, BookStatus, BookUpsert } from './atlasApi';

/** A book provider as Atlas takes it in, and a book as Atlas reads it, as `src/app/api/apiBooks.ts` has them. */

const CALLS = ['open', 'add', 'drop', 'status', 'subscribe', 'forget', 'collectionChanged'] as const;

const failedCall = (what: string, error: unknown): void => console.error(`[Atlas] The book provider's ${what} failed`, error);

/** Runs the provider's code as Atlas does (`guarded`): a throw is logged and `fallback` answered. */
function guarded<T>(what: string, run: () => T, fallback: T): T {
  try {
    return run();
  } catch (error) {
    failedCall(what, error);
    return fallback;
  }
}

/** What the provider's call answered, settled as Atlas settles it: any thenable awaited, a rejection logged. */
async function settled(what: string, answer: unknown): Promise<void> {
  try {
    await answer;
  } catch (error) {
    failedCall(what, error);
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** A status as Atlas takes it from the provider (`statusOf`): a line, and a progress kept within 0 to 1; null for none. */
function statusOf(value: unknown): BookStatus | null {
  if (!isRecord(value) || typeof value.line !== 'string') return null;
  const { progress } = value;
  return { line: value.line, progress: typeof progress === 'number' && Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : null };
}

/** A menu row as Atlas takes it (`menuItemOf`): a title, an icon and a run, which Atlas calls guarded; null for none. */
function menuItemOf(value: unknown): BookMenuItem | null {
  if (!isRecord(value) || typeof value.title !== 'string' || value.title === '' || typeof value.icon !== 'string') return null;
  const { run } = value;
  if (typeof run !== 'function') return null;
  return { title: value.title, icon: value.icon, run: () => { void settled('menu row', guarded('menu row', (): unknown => Reflect.apply(run, value, []), undefined)); } };
}

/**
 * A provider as Atlas keeps it (`readProvider`): one with every call it needs, bound to it and guarded, so nothing it
 * throws or rejects reaches Atlas; its answers checked, its calls answering nothing, `menu` only where it is a function;
 * `openAt` is left out, since Atlas does not call it yet. `null` for one Atlas refuses.
 */
export function keptProvider(value: unknown): BookProvider | null {
  if (!isRecord(value)) return null;
  const { id } = value;
  if (typeof id !== 'string' || id === '' || CALLS.some((name) => typeof value[name] !== 'function')) return null;
  const call = (name: string, ...args: unknown[]): unknown => guarded(name, (): unknown => Reflect.apply(value[name] as () => unknown, value, args), undefined);
  const tell = (name: string, ...args: unknown[]): void => { void settled(name, call(name, ...args)); };
  return Object.freeze({
    id,
    open: (bookId: string) => tell('open', bookId),
    add: (collectionId: string) => tell('add', collectionId),
    drop: (file: File | { readonly path: string }, collectionId: string) => tell('drop', file, collectionId),
    status: (bookId: string) => guarded('status', () => statusOf(call('status', bookId)), null),
    subscribe: (listener: () => void) => {
      const unsubscribe = call('subscribe', listener);
      return typeof unsubscribe === 'function' ? () => { guarded('unsubscribe', (): unknown => Reflect.apply(unsubscribe, undefined, []), undefined); } : () => undefined;
    },
    forget: (bookId: string) => settled('forget', call('forget', bookId)),
    collectionChanged: (bookId: string, collectionId: string, by: 'user' | 'atlas') => tell('collectionChanged', bookId, collectionId, by),
    ...(typeof value.menu === 'function' && {
      menu: (bookId: string): readonly BookMenuItem[] => guarded('menu', () => {
        const items = call('menu', bookId);
        return Array.isArray(items) ? items.flatMap((item: unknown) => menuItemOf(item) ?? []) : [];
      }, []),
    }),
  });
}

const pathOrNull = (name: string, value: unknown): string | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new Error(`Atlas books.upsert: ${name} is no path.`);
  return value;
};

/** A book as Atlas takes it in (`readBook`); throws, with what is wrong, for input that is no book. */
export function readBook(value: unknown): Omit<BookUpsert, 'workedAt'> & { readonly workedAt: number | null } {
  if (!isRecord(value)) throw new Error('Atlas books.upsert: the book is no object.');
  const { id, name, collectionId, workedAt } = value;
  if (typeof id !== 'string' || id === '') throw new Error('Atlas books.upsert: the book has no id.');
  if (typeof name !== 'string' || name.trim() === '') throw new Error('Atlas books.upsert: the book has no name.');
  if (collectionId !== null && (typeof collectionId !== 'string' || collectionId === '')) throw new Error('Atlas books.upsert: collectionId names no collection.');
  if (workedAt !== null && workedAt !== undefined && (typeof workedAt !== 'number' || !Number.isFinite(workedAt) || workedAt < 0)) throw new Error('Atlas books.upsert: workedAt is no time.');
  return { id, name: name.trim(), collectionId, coverPath: pathOrNull('coverPath', value.coverPath), pdfPath: pathOrNull('pdfPath', value.pdfPath), workedAt: typeof workedAt === 'number' ? workedAt : null };
}
