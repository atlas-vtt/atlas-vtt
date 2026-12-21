import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OcrAnswer, OcrRequestMessage, OcrResponseMessage } from '../../../src/scan/ocr/ocrProtocol';
import { OCR_HANG_MS, OcrWorkerPool, type OcrPayload, type OcrWorkerLike } from '../../../src/scan/ocr/OcrWorkerPool';
import type { GrayImage, OcrLine } from '../../../src/scan/scanTypes';

class FakeWorker implements OcrWorkerLike {
  readonly received: OcrRequestMessage[] = [];
  readonly transfers: Transferable[][] = [];
  terminated = false;
  private readonly onMessage: ((event: MessageEvent<OcrResponseMessage>) => void)[] = [];
  private readonly onError: ((event: ErrorEvent) => void)[] = [];

  postMessage(message: OcrRequestMessage, transfer: Transferable[]): void {
    this.received.push(message);
    this.transfers.push(transfer);
  }

  addEventListener(type: 'message' | 'error', listener: ((event: MessageEvent<OcrResponseMessage>) => void) & ((event: ErrorEvent) => void)): void {
    if (type === 'message') this.onMessage.push(listener);
    else this.onError.push(listener);
  }

  terminate(): void {
    this.terminated = true;
  }

  get kinds(): string[] {
    return this.received.map((message) => message.request.kind);
  }

  /** Answers the request the worker got last. */
  answer(answer: OcrAnswer): void {
    this.reply({ id: this.received.at(-1)?.id ?? 0, ok: true, answer });
  }

  fail(message: string): void {
    this.reply({ id: this.received.at(-1)?.id ?? 0, ok: false, message });
  }

  crash(): void {
    for (const listener of this.onError) listener(new Event('error') as ErrorEvent);
  }

  private reply(message: OcrResponseMessage): void {
    for (const listener of this.onMessage) listener(new MessageEvent('message', { data: message }));
  }
}

const EMPTY_WASM = new WebAssembly.Module(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
const LINE: OcrLine = { text: 'AC 17', x0: 1, y0: 2, x1: 30, y1: 12, baseline: 11, words: [{ text: 'AC', confidence: 96, x0: 1, y0: 2, x1: 12, y1: 12 }, { text: '17', confidence: 93, x0: 18, y0: 2, x1: 30, y1: 12 }] };

function picture(value = 255): GrayImage {
  return { width: 4, height: 2, data: new Uint8Array(8).fill(value) };
}

interface Setup {
  pool: OcrWorkerPool;
  workers: FakeWorker[];
  loads: () => number;
}

function setup(size: number, loadPayload?: () => Promise<OcrPayload>): Setup {
  const workers: FakeWorker[] = [];
  let loads = 0;
  const pool = new OcrWorkerPool({
    size,
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    loadPayload: () => {
      loads++;
      return loadPayload ? loadPayload() : Promise.resolve({ wasm: EMPTY_WASM, model: { fileName: 'eng.traineddata', bytes: new Uint8Array([1, 2, 3]) } });
    },
  });
  return { pool, workers, loads: () => loads };
}

/** For a picture a test never has read: closing the pool rejects it. */
const unread = (): void => {};

/** Lets the payload's promise and what follows from it settle. */
const settled = (): Promise<void> => vi.advanceTimersByTimeAsync(0).then(() => undefined);

async function reason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('expected a rejection');
}

describe('OcrWorkerPool', () => {
  beforeEach(() => {
    vi.stubGlobal('window', globalThis);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts nothing before the first picture, and then no more workers than pictures or its size', async () => {
    const { pool, workers, loads } = setup(2);
    expect(workers).toHaveLength(0);
    expect(loads()).toBe(0);
    const first = pool.recognise(picture());
    await settled();
    expect(workers).toHaveLength(1);
    pool.recognise(picture()).catch(unread);
    pool.recognise(picture()).catch(unread);
    await settled();
    expect(workers).toHaveLength(2);
    expect(loads()).toBe(1);
    expect(workers.map((worker) => worker.kinds)).toEqual([['start'], ['start']]);
    workers[0]?.answer({ kind: 'start' });
    workers[1]?.answer({ kind: 'start' });
    expect(workers.map((worker) => worker.kinds)).toEqual([['start', 'lines'], ['start', 'lines']]);
    workers[0]?.answer({ kind: 'lines', lines: [LINE] });
    expect(await first).toEqual([LINE]);
    expect(workers[0]?.kinds).toEqual(['start', 'lines', 'lines']);
    await pool.dispose();
  });

  it('gives each worker the compiled Tesseract and the language model', async () => {
    const { pool, workers } = setup(1);
    pool.recognise(picture()).catch(unread);
    await settled();
    const start = workers[0]?.received[0]?.request;
    expect(start?.kind === 'start' && start.wasm).toBe(EMPTY_WASM);
    expect(start?.kind === 'start' && start.model).toEqual({ fileName: 'eng.traineddata', bytes: new Uint8Array([1, 2, 3]) });
    await pool.dispose();
  });

  it('hands over a copy of exactly the picture and leaves the caller its own', async () => {
    const { pool, workers } = setup(1);
    const page = new Uint8Array(64).fill(7);
    const band: GrayImage = { width: 4, height: 2, data: page.subarray(16, 24) };
    pool.recognise(band).catch(unread);
    await settled();
    workers[0]?.answer({ kind: 'start' });
    const request = workers[0]?.received[1]?.request;
    if (request?.kind !== 'lines') throw new Error('expected a picture');
    expect(request.image.data).not.toBe(band.data);
    expect(request.image.data.buffer.byteLength).toBe(8);
    expect([...request.image.data]).toEqual([...band.data]);
    expect(workers[0]?.transfers[1]).toEqual([request.image.data.buffer]);
    expect(band.data.length).toBe(8);
    await pool.dispose();
  });

  it('answers a second look with its text', async () => {
    const { pool, workers } = setup(1);
    const text = pool.recogniseDigits(picture());
    await settled();
    workers[0]?.answer({ kind: 'start' });
    expect(workers[0]?.kinds).toEqual(['start', 'digits']);
    workers[0]?.answer({ kind: 'digits', text: '+11' });
    expect(await text).toBe('+11');
    await pool.dispose();
  });

  it('answers a look at a single line with its text', async () => {
    const { pool, workers } = setup(1);
    const text = pool.recogniseLine(picture());
    await settled();
    workers[0]?.answer({ kind: 'start' });
    expect(workers[0]?.kinds).toEqual(['start', 'line']);
    workers[0]?.answer({ kind: 'line', text: 'Bonus Actions' });
    expect(await text).toBe('Bonus Actions');
    await pool.dispose();
  });

  it('ends a worker that fails a picture and reads the next picture on a new one', async () => {
    const { pool, workers } = setup(1);
    const first = pool.recognise(picture());
    const second = pool.recognise(picture());
    await settled();
    workers[0]?.answer({ kind: 'start' });
    workers[0]?.fail('out of memory');
    expect(await reason(first)).toBe('out of memory');
    expect(workers[0]?.terminated).toBe(true);
    await settled();
    expect(workers).toHaveLength(2);
    workers[1]?.answer({ kind: 'start' });
    workers[1]?.answer({ kind: 'lines', lines: [] });
    expect(await second).toEqual([]);
    await pool.dispose();
  });

  it('ends a worker that stops or gives no answer in time', async () => {
    const { pool, workers } = setup(2);
    const crashed = pool.recognise(picture());
    const hung = pool.recognise(picture());
    await settled();
    workers[0]?.answer({ kind: 'start' });
    workers[1]?.answer({ kind: 'start' });
    workers[0]?.crash();
    expect(await reason(crashed)).toContain('stopped');
    const late = reason(hung);
    await vi.advanceTimersByTimeAsync(OCR_HANG_MS);
    expect(await late).toContain('too long');
    expect(workers.map((worker) => worker.terminated)).toEqual([true, true]);
    await pool.dispose();
  });

  it('gives up for good when a worker cannot start', async () => {
    const { pool, workers } = setup(2);
    const first = reason(pool.recognise(picture()));
    const second = reason(pool.recognise(picture()));
    await settled();
    workers[0]?.fail('CompileError: no SIMD');
    expect(await first).toBe('CompileError: no SIMD');
    expect(await second).toBe('CompileError: no SIMD');
    expect(workers.every((worker) => worker.terminated)).toBe(true);
    expect(await reason(pool.recognise(picture()))).toBe('CompileError: no SIMD');
    expect(workers).toHaveLength(2);
  });

  it('gives up when the bundle cannot be decoded', async () => {
    const { pool } = setup(1, () => Promise.reject(new Error('corrupt')));
    expect(await reason(pool.recognise(picture()))).toBe('corrupt');
  });

  it('refuses a picture that is not of the size it names, without a worker', async () => {
    const { pool, workers } = setup(1);
    expect(await reason(pool.recognise({ width: 4, height: 4, data: new Uint8Array(8) }))).toContain('size');
    expect(workers).toHaveLength(0);
  });

  it('rejects what runs and waits when it is disposed, and everything after', async () => {
    const { pool, workers } = setup(1);
    const running = reason(pool.recognise(picture()));
    const waiting = reason(pool.recognise(picture()));
    await settled();
    workers[0]?.answer({ kind: 'start' });
    await pool.dispose();
    expect(await running).toContain('closed');
    expect(await waiting).toContain('closed');
    expect(workers[0]?.terminated).toBe(true);
    expect(await reason(pool.recogniseDigits(picture()))).toContain('closed');
    expect(await reason(pool.recogniseLine(picture()))).toContain('closed');
  });
});
