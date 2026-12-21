import type { GrayImage, OcrLine } from '../scanTypes';
import type { OcrAnswer, OcrModel, OcrRequest, OcrRequestMessage, OcrResponseMessage } from './ocrProtocol';
import type { OcrReader } from './ocrTypes';

/**
 * Reads pictures on several workers at once. Workers are started as pictures wait, up to `size`;
 * each gets the compiled Tesseract and the language model with its first request and then reads
 * one picture at a time. Tesseract cannot be interrupted, so a worker that fails a picture, stops
 * or gives no answer within `hangMs` is terminated and its picture rejected; the next picture
 * starts a new one. When a worker cannot start at all, none will: everything is rejected with
 * that reason from then on.
 */

export const OCR_HANG_MS = 120_000;

export interface OcrWorkerLike {
  postMessage(message: OcrRequestMessage, transfer: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<OcrResponseMessage>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

/** What every worker starts with. A compiled module is shared between workers, not copied. */
export interface OcrPayload {
  readonly wasm: WebAssembly.Module;
  readonly model: OcrModel;
}

export interface OcrPoolSetup {
  readonly size: number;
  createWorker(): OcrWorkerLike;
  /** Called once, when the first picture arrives. */
  loadPayload(): Promise<OcrPayload>;
  readonly hangMs?: number;
}

interface Job {
  readonly kind: 'lines' | 'page' | 'digits' | 'line';
  readonly image: GrayImage;
  settle(answer: OcrAnswer): void;
  reject(error: Error): void;
}

interface Slot {
  readonly worker: OcrWorkerLike;
  /** Whether the worker has started and takes pictures. */
  ready: boolean;
  /** The request the worker is on: its start (`job` is null) or a picture. */
  pending: { readonly id: number; readonly job: Job | null } | null;
  timer: number | null;
}

function asError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason));
}

export class OcrWorkerPool implements OcrReader {
  private readonly size: number;
  private readonly hangMs: number;
  private readonly waiting: Job[] = [];
  private readonly slots = new Set<Slot>();
  private payload: Promise<OcrPayload> | null = null;
  private failure: Error | null = null;
  private nextId = 1;

  constructor(private readonly setup: OcrPoolSetup) {
    this.size = Math.max(1, Math.floor(setup.size));
    this.hangMs = setup.hangMs ?? OCR_HANG_MS;
  }

  recognise(image: GrayImage): Promise<OcrLine[]> {
    return this.ask('lines', image, (answer) => (answer.kind === 'lines' ? answer.lines : undefined));
  }

  recognisePage(image: GrayImage): Promise<OcrLine[]> {
    return this.ask('page', image, (answer) => (answer.kind === 'page' ? answer.lines : undefined));
  }

  recogniseDigits(image: GrayImage): Promise<string> {
    return this.ask('digits', image, (answer) => (answer.kind === 'digits' ? answer.text : undefined));
  }

  recogniseLine(image: GrayImage): Promise<string> {
    return this.ask('line', image, (answer) => (answer.kind === 'line' ? answer.text : undefined));
  }

  dispose(): Promise<void> {
    this.stop(new Error('The text recogniser was closed.'));
    return Promise.resolve();
  }

  /** Queues a picture; `take` reads the answer of its kind, and any other answer rejects. */
  private ask<T>(kind: Job['kind'], image: GrayImage, take: (answer: OcrAnswer) => T | undefined): Promise<T> {
    return new Promise((resolve, reject) => {
      this.add({
        kind,
        image,
        reject,
        settle: (answer) => {
          const value = take(answer);
          if (value === undefined) reject(new Error('The text recogniser gave another answer.'));
          else resolve(value);
        },
      });
    });
  }

  private add(job: Job): void {
    const { width, height, data } = job.image;
    if (this.failure) job.reject(this.failure);
    else if (width < 1 || height < 1 || data.length !== width * height) job.reject(new Error('Not a grey picture of the size it names.'));
    else {
      this.waiting.push(job);
      this.pump();
    }
  }

  private pump(): void {
    if (this.failure) return;
    let starting = 0;
    for (const slot of this.slots) {
      if (!slot.ready) starting++;
      else if (!slot.pending) {
        const job = this.waiting.shift();
        if (!job) return;
        this.read(slot, job);
      }
    }
    // A worker that is starting will take a picture; more are started only for what waits beyond that.
    for (let missing = Math.min(this.size - this.slots.size, this.waiting.length - starting); missing > 0; missing--) this.start();
  }

  private start(): void {
    const slot: Slot = { worker: this.setup.createWorker(), ready: false, pending: null, timer: null };
    slot.worker.addEventListener('message', (event) => this.onMessage(slot, event.data));
    slot.worker.addEventListener('error', (event) => {
      event.preventDefault();
      this.onFailure(slot, new Error(event.message || 'The text recogniser stopped unexpectedly.'));
    });
    this.slots.add(slot);
    this.payload ??= this.setup.loadPayload();
    this.payload.then(
      (payload) => {
        if (this.slots.has(slot)) this.send(slot, null, { kind: 'start', wasm: payload.wasm, model: payload.model }, []);
      },
      (reason: unknown) => this.stop(asError(reason)),
    );
  }

  private read(slot: Slot, job: Job): void {
    // A copy of exactly the picture's bytes, handed over: `data` may be a view of a whole page, and the caller keeps it.
    const data = job.image.data.slice();
    this.send(slot, job, { kind: job.kind, image: { width: job.image.width, height: job.image.height, data } }, [data.buffer]);
  }

  private send(slot: Slot, job: Job | null, request: OcrRequest, transfer: Transferable[]): void {
    const id = this.nextId++;
    slot.pending = { id, job };
    slot.timer = window.setTimeout(() => this.onFailure(slot, new Error('The text recogniser took too long.')), this.hangMs);
    slot.worker.postMessage({ id, request }, transfer);
  }

  private onMessage(slot: Slot, message: OcrResponseMessage): void {
    const pending = slot.pending;
    if (!this.slots.has(slot) || !pending || message.id !== pending.id) return;
    if (!message.ok) {
      this.onFailure(slot, new Error(message.message));
      return;
    }
    this.clearTimer(slot);
    slot.pending = null;
    if (pending.job) pending.job.settle(message.answer);
    else slot.ready = true;
    this.pump();
  }

  private onFailure(slot: Slot, error: Error): void {
    if (!this.slots.has(slot)) return;
    if (!slot.ready) {
      this.stop(error);
      return;
    }
    const job = slot.pending?.job;
    this.retire(slot);
    job?.reject(error);
    this.pump();
  }

  /** Ends every worker and rejects every picture, now and from now on. */
  private stop(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    for (const slot of [...this.slots]) {
      const job = slot.pending?.job;
      this.retire(slot);
      job?.reject(error);
    }
    for (const job of this.waiting.splice(0)) job.reject(error);
  }

  private retire(slot: Slot): void {
    this.clearTimer(slot);
    slot.pending = null;
    slot.worker.terminate();
    this.slots.delete(slot);
  }

  private clearTimer(slot: Slot): void {
    if (slot.timer !== null) window.clearTimeout(slot.timer);
    slot.timer = null;
  }
}
