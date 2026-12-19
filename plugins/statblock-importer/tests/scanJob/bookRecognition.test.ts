import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { GrayImage, OcrLine } from '../../src/scan/scanTypes';
import { BookRecognition, type RecognitionState } from '../../src/scanJob/recognition/bookRecognition';
import { BookStore } from '../../src/store/bookStore';
import { unpackOcrText } from '../../src/textReader/ocr/ocrText';
import { memoryAdapter } from './scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const DIR = '.obsidian/plugins/atlas-statblock-importer';
const A = 'a'.repeat(64);
const white: GrayImage = { width: 4, height: 4, data: new Uint8Array(16).fill(255) };

/** A recognition of a book of `pageCount` pages whose every page reads one word naming it; `onDraw` hears each page drawn. */
function recognition(store: BookStore, pageCount: number, onDraw: (page: number) => void = () => undefined): { book: BookRecognition; states: RecognitionState[]; drawn: number[] } {
  const states: RecognitionState[] = [];
  const drawn: number[] = [];
  let drawing = 0;
  const book = new BookRecognition({
    sha256: A,
    pageCount,
    pageWidth: () => 4,
    files: store.recognitions,
    pages: (_signal, use) => use((page) => {
      drawn.push(page);
      onDraw(page);
      drawing = page;
      return Promise.resolve(white);
    }),
    recogniser: () => ({
      reader: { recognisePage: (): Promise<OcrLine[]> => Promise.resolve([{ text: `p${drawing}`, x0: 0, y0: 0, x1: 2, y1: 2, baseline: 2, words: [{ text: `p${drawing}`, confidence: 90, x0: 0, y0: 0, x1: 2, y1: 2 }] }]) },
      size: 1,
      dispose: () => Promise.resolve(),
    }),
  });
  book.subscribe((state) => states.push(state));
  return { book, states, drawn };
}

const wordsOf = (json: string | null): string[] => unpackOcrText(json as never)?.pages.map((page) => page.lines[0]?.words[0]?.text ?? '') ?? [];

describe('a scanned book recognised in the background', () => {
  it('recognises every page, tells how far it got, and keeps the whole, which a later session takes as done', async () => {
    const store = new BookStore(memoryAdapter(), DIR);
    const { book, states } = recognition(store, 3);
    expect(book.json()).toBeNull();
    const json = await book.start();
    expect(wordsOf(json)).toEqual(['p0', 'p1', 'p2']);
    expect(states.map((state) => (state.kind === 'running' ? `running ${state.done}/${state.total}` : state.kind))).toEqual(['running 0/3', 'running 1/3', 'running 2/3', 'running 3/3', 'done']);
    expect(book.page(1)?.lines[0]?.words[0]?.text).toBe('p1');
    const later = recognition(store, 3);
    await later.book.load();
    expect([later.book.state.kind, wordsOf(later.book.json()), later.drawn]).toEqual(['done', ['p0', 'p1', 'p2'], []]);
  });

  it('keeps what it recognised when stopped, and goes on from there in a later session', async () => {
    const store = new BookStore(memoryAdapter(), DIR);
    const first = recognition(store, 30, (page) => {
      if (page === 24) first.book.stop();
    });
    expect(await first.book.start()).toBeNull();
    expect(first.book.state).toEqual({ kind: 'stopped', done: 25, total: 30 });
    const later = recognition(store, 30);
    await later.book.load();
    expect(later.book.state).toEqual({ kind: 'stopped', done: 25, total: 30 });
    const json = await later.book.start();
    expect(later.drawn).toEqual([25, 26, 27, 28, 29]);
    expect(wordsOf(json)).toEqual(Array.from({ length: 30 }, (_, page) => `p${page}`));
  });

  it('writes nothing more once its book is forgotten, and says a failure', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, DIR);
    const forgotten = recognition(store, 30, (page) => {
      if (page === 2) forgotten.book.close();
    });
    expect(await forgotten.book.start()).toBeNull();
    expect(disk.files.has(`${DIR}/recognition/${A}.json`)).toBe(false);
    const failing = recognition(store, 3, (page) => {
      if (page === 1) throw new Error('The page could not be drawn.');
    });
    expect(await failing.book.start()).toBeNull();
    expect(failing.book.state).toEqual({ kind: 'failed', done: 1, total: 3, message: 'The page could not be drawn.' });
  });
});
