import { isDeepStrictEqual } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookStore, type BookMap } from '../../../src/app/books/BookStore';
import { BOOKS_FILE, BOOKS_TEMPORARY_FILE, readBooksText, serializeBooks } from '../../../src/app/books/booksFile';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { cloneDisk, diskOf, FakeBookFiles, type Answer, type Disk, type FileCall } from '../../helpers/bookFilesFake';

const book = (id: string, fields: Partial<BookAsset> = {}): BookAsset => ({
  id, type: 'book', name: `Book ${id}`, customName: null, collection: 'Default', collectionUid: 'u-default', tags: [],
  createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath: null, aspect: null, provider: 'reader', ...fields,
});
const HELD = [book('a1'), book('a2', { customName: 'My Guide', tags: ['Bestiary'] })];
const OTHER = serializeBooks([book('o1')]);
const COPY = /\.unreadable-.+\.json$/;

const STATES: { what: string; files: Record<string, string> }[] = [
  { what: 'nothing', files: {} },
  { what: 'books.json alone', files: { [BOOKS_FILE]: serializeBooks(HELD) } },
  { what: 'a lone temporary file', files: { [BOOKS_TEMPORARY_FILE]: serializeBooks(HELD) } },
  { what: 'books.json and a temporary file', files: { [BOOKS_FILE]: serializeBooks(HELD), [BOOKS_TEMPORARY_FILE]: serializeBooks([...HELD, book('t1')]) } },
  { what: 'a lone temporary file cut off', files: { [BOOKS_TEMPORARY_FILE]: serializeBooks(HELD).slice(0, 80) } },
  { what: 'a lone temporary file that is no JSON', files: { [BOOKS_TEMPORARY_FILE]: 'not json' } },
  { what: 'books.json with entries that are no books', files: { [BOOKS_FILE]: JSON.stringify({ format: 1, books: [HELD[0], { id: 'x1' }, HELD[1]] }) } },
];

const first = (books: BookMap): BookAsset | undefined => [...books.values()][0];
const EDITS: { what: string; edit: (books: BookMap) => void }[] = [
  { what: 'a book added', edit: (books) => { books.set('n1', book('n1')); } },
  { what: 'a book removed', edit: (books) => { books.delete(first(books)?.id ?? ''); } },
  { what: 'a book changed', edit: (books) => { const one = first(books); if (one) books.set(one.id, { ...one, customName: 'Renamed' }); } },
  { what: 'nothing changed', edit: () => undefined },
];

/** Another writer on the same files, acting just before the store's call. */
const OTHER_WRITERS = {
  'another writer places books.json before it': (disk: Disk): void => { disk.files.set(BOOKS_FILE, OTHER); },
  'another writer takes books.json before it': (disk: Disk): void => { disk.files.delete(BOOKS_FILE); },
  'another writer takes the temporary file before it': (disk: Disk): void => { disk.files.delete(BOOKS_TEMPORARY_FILE); },
};
type Mishap = 'throws once' | 'throws every time' | 'writes in part' | 'the process ends after it' | 'Atlas unloads before it' | keyof typeof OTHER_WRITERS;

const READ_MISHAPS: readonly Mishap[] = ['throws once', 'throws every time', 'the process ends after it', 'Atlas unloads before it'];
const editMishaps = (call: FileCall): readonly Mishap[] => [
  ...READ_MISHAPS, ...(call.method === 'write' ? ['writes in part' as const] : []), ...(Object.keys(OTHER_WRITERS) as (keyof typeof OTHER_WRITERS)[]),
];

interface Run {
  readonly disk: Disk;
  readonly files: FakeBookFiles;
  readonly store: BookStore;
  running: boolean;
}

async function opened(state: Record<string, string>, loaded: boolean): Promise<Run> {
  const disk = diskOf(state);
  const files = new FakeBookFiles(disk);
  const run: Run = { disk, files, store: new BookStore(files, () => run.running), running: true };
  if (loaded) await run.store.load();
  return run;
}

function answerOf(mishap: Mishap, at: number, target: FileCall, run: Run): (call: FileCall, index: number) => Answer {
  return (call, index) => {
    if (mishap === 'throws every time') return index >= at && call.method === target.method && call.path === target.path ? 'throws' : 'acts';
    // The store looks whether Atlas runs only between awaits: an unload lands while it awaits the call before.
    if (mishap === 'Atlas unloads before it' && index === at - 1) run.running = false;
    if (index !== at) return 'acts';
    if (mishap === 'throws once') return 'throws';
    if (mishap === 'writes in part') return 'writes in part';
    if (mishap === 'the process ends after it') return 'acts, then the process ends';
    if (mishap !== 'Atlas unloads before it') OTHER_WRITERS[mishap](run.disk);
    return 'acts';
  };
}

type Outcome = 'resolved' | 'rejected' | 'ended';

/**
 * Runs `step` with `mishap` at the step's `k`th call; says how the step settled and checks it made the call found. A
 * call that throws every time fails the step three times in a row before it acts again.
 */
async function mishapAt(run: Run, step: (store: BookStore) => Promise<unknown>, k: number, target: FileCall, mishap: Mishap): Promise<{ outcome: Outcome; diverged: boolean }> {
  const at = run.files.calls.length + k;
  run.files.answer = answerOf(mishap, at, target, run);
  if (mishap === 'Atlas unloads before it' && k === 0) run.running = false;
  const attempt = (): Promise<Outcome> => Promise.race([
    step(run.store).then((): Outcome => 'resolved', (): Outcome => 'rejected'),
    run.files.ended.then((): Outcome => 'ended'),
  ]);
  let outcome = await attempt();
  for (let tries = 1; tries < 3 && mishap === 'throws every time' && outcome === 'rejected'; tries++) outcome = await attempt();
  run.files.answer = () => 'acts';
  const made = run.files.calls[at];
  return { outcome, diverged: (made !== undefined || mishap !== 'Atlas unloads before it') && !isDeepStrictEqual(made, target) };
}

/** What Atlas started anew, a second later, reads from the disk as it stands. */
async function readAfresh(disk: Disk): Promise<readonly BookAsset[]> {
  vi.setSystemTime(Date.now() + 1000);
  const fresh = new BookStore(new FakeBookFiles(cloneDisk(disk)), () => true);
  await fresh.load();
  return fresh.getSnapshot();
}

/** Copies aside are made of files that could be reached and held no books file, once. */
function copyProblems(disk: Disk): string[] {
  const copies = [...disk.files].filter(([path]) => COPY.test(path));
  const readable = copies.filter(([, text]) => { const read = readBooksText(text); return read.kind === 'books' && !read.partial; });
  return [...(copies.length > 1 ? [`copied aside ${copies.length} times`] : []), ...readable.map(([path]) => `copied aside a readable file as ${path}`)];
}

const ids = (books: readonly BookAsset[]): string => `[${books.map((each) => each.id).join(', ')}]`;
const label = (call: FileCall): string => `${call.method} ${call.path}`;

/** For every call `step` makes from `run`, and every mishap at it, the invariants each run broke. */
async function everyMishap(
  open: () => Promise<Run>, step: (store: BookStore) => Promise<unknown>, mishapsOf: (call: FileCall) => readonly Mishap[],
  check: (run: Run, outcome: Outcome, mishap: Mishap, at: number) => Promise<string[]>,
): Promise<{ problems: string[]; cases: number }> {
  const clean = await open();
  const start = clean.files.calls.length;
  await step(clean.store);
  const calls = clean.files.calls.slice(start);
  const problems: string[] = [];
  let cases = 0;
  for (const [k, target] of calls.entries()) {
    for (const mishap of mishapsOf(target)) {
      cases++;
      const run = await open();
      const at = run.files.calls.length + k;
      const { outcome, diverged } = await mishapAt(run, step, k, target, mishap);
      const found = [...(diverged ? ['made another call there'] : []), ...copyProblems(run.disk), ...(await check(run, outcome, mishap, at))];
      problems.push(...found.map((problem) => `call ${k + 1} (${label(target)}) ${mishap}: ${problem}`));
    }
  }
  return { problems, cases };
}

/** Writes or copies made from the `at`th call on. */
const actedFrom = (run: Run, at: number): string[] => run.files.calls.slice(at).filter((call) => call.method === 'write' || call.method === 'copy').map(label);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  // A copy aside is named by the millisecond it was made in.
  vi.useFakeTimers({ toFake: ['Date'] });
  return () => { vi.useRealTimers(); };
});

describe.each(STATES)('the books store over $what', ({ files }) => {
  it('reads the books as a fresh start would, whatever goes wrong at any call of the reading', async () => {
    const clean = await opened(files, true);
    const read = clean.store.getSnapshot();
    const { problems } = await everyMishap(() => opened(files, false), (store) => store.load(), () => READ_MISHAPS, async (run, outcome, mishap, at) => {
      const found: string[] = [];
      if (outcome === 'ended') {
        if (!isDeepStrictEqual(await readAfresh(run.disk), read)) found.push('a fresh start reads other books');
        return found;
      }
      if (mishap === 'Atlas unloads before it') found.push(...actedFrom(run, at).map((call) => `${call} after the unload`));
      if (outcome === 'rejected') {
        if (run.store.isLoaded()) found.push('rejected, yet loaded');
        if (!isDeepStrictEqual(run.disk.files, diskOf(files).files)) found.push('rejected, yet the disk changed');
      }
      if (mishap === 'Atlas unloads before it') return found;
      if (outcome === 'rejected') {
        await run.store.load().catch(() => found.push('the next reading fails'));
        found.push(...copyProblems(run.disk));
      }
      if (!isDeepStrictEqual(run.store.getSnapshot(), read)) found.push(`holds ${ids(run.store.getSnapshot())}, not ${ids(read)}`);
      if (!isDeepStrictEqual(await readAfresh(run.disk), read)) found.push('a fresh start reads other books');
      return found;
    });
    expect(problems).toEqual([]);
  });

  it.each(EDITS)('keeps on disk what it holds, whatever goes wrong at any call of an edit with $what', async ({ edit }) => {
    const step = (store: BookStore): Promise<unknown> => store.edit(edit);
    const clean = await opened(files, true);
    const before = clean.store.getSnapshot();
    const start = clean.files.calls.length;
    await step(clean.store);
    const after = clean.store.getSnapshot();
    if (isDeepStrictEqual(before, after)) expect(clean.files.calls.slice(start)).toEqual([]);
    else expect(clean.files.calls.slice(start).map(label)).toContain(`write ${BOOKS_TEMPORARY_FILE}`);
    expect(await readAfresh(clean.disk)).toEqual(after);

    const { problems } = await everyMishap(() => opened(files, true), step, editMishaps, async (run, outcome, mishap, at) => {
      const disk = await readAfresh(run.disk);
      const reads = (books: readonly BookAsset[]): boolean => isDeepStrictEqual(disk, books);
      if (outcome === 'ended') return reads(before) || reads(after) ? [] : [`a fresh start reads ${ids(disk)}, neither ${ids(before)} nor ${ids(after)}`];
      if (mishap in OTHER_WRITERS) return outcome === 'resolved' && !reads(after) ? [`resolved, yet a fresh start reads ${ids(disk)}`] : [];
      const found: string[] = [];
      if (!reads(run.store.getSnapshot())) found.push(`holds ${ids(run.store.getSnapshot())}, a fresh start reads ${ids(disk)}`);
      if ((outcome === 'resolved') !== reads(after)) found.push(`${outcome}, and a fresh start reads ${ids(disk)}`);
      if (mishap === 'Atlas unloads before it') return [...found, ...actedFrom(run, at).map((call) => `${call} after the unload`)];
      const next = book('z9');
      await run.store.edit((books) => { books.set(next.id, next); }).catch(() => found.push('the next edit fails'));
      if (!isDeepStrictEqual(await readAfresh(run.disk), run.store.getSnapshot())) found.push('the next edit leaves the disk unlike the store');
      if (run.disk.files.has(BOOKS_TEMPORARY_FILE)) found.push('the next edit leaves the temporary file');
      return found;
    });
    expect(problems).toEqual([]);
  });

  it.runIf(Object.keys(files).length > 0)('writes nothing for edits on an unloaded store while its file cannot be read, and a later edit keeps the books on disk beside its own', async () => {
    const held = await readAfresh(diskOf(files));
    const run = await opened(files, false);
    const added = EDITS[0]!.edit;
    run.files.answer = (call) => (call.method === 'read' ? 'throws' : 'acts');
    for (let tries = 0; tries < 3; tries++) await expect(run.store.edit(added)).rejects.toThrow('EBUSY');
    expect(run.files.calls.filter((call) => call.method !== 'exists' && call.method !== 'read')).toEqual([]);
    expect(run.store.isLoaded()).toBe(false);

    run.files.answer = () => 'acts';
    await run.store.edit(added);
    expect(run.store.getSnapshot()).toEqual([...held, book('n1')]);
    expect(await readAfresh(run.disk)).toEqual(run.store.getSnapshot());
  });
});
