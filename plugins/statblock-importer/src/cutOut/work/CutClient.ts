import type { CutAnswer, CutAnswerMessage, CutRequest, CutRequestMessage } from './cutProtocol';
import { pixelsOf } from './figurePixels';
import type { PointAnswer, PointRequest } from './pointProtocol';

/** The worker as the client uses it. */
export interface CutWorkerLike {
  postMessage(message: CutRequestMessage, options?: StructuredSerializeOptions): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<CutAnswerMessage>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

/** A cut that gives no answer for this long hangs, on the slowest device there is. */
export const CUT_HANG_MS = 60_000;
/** The worker holds the figure finder and pixels of the last figures: it goes once nothing was cut for this long. */
export const CUT_IDLE_MS = 90_000;

interface Waiting {
  readonly resolve: (answer: CutAnswerMessage['answer']) => void;
  readonly reject: (error: Error) => void;
  readonly deadline: number;
}

/**
 * The main thread's handle on the worker that cuts figures: started with the first cut, let go once none was asked for a
 * while, and started anew after one that crashed or hung, whose questions are told.
 */
export class CutClient {
  private worker: CutWorkerLike | null = null;
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;
  private workers = 0;
  private timer: number | null = null;
  private disposed = false;
  /** True once the worker has been stopped for being idle (`CUT_IDLE_MS`). */
  private wentIdle = false;
  /** True once `wake()` has already re-warmed the worker after an idle shutdown with no cut since. */
  private rewarmed = false;

  constructor(private readonly makeWorker: () => CutWorkerLike) {}

  /** Which worker answers, counted: a new one knows nothing of what the last one found. */
  get life(): number {
    return this.workers;
  }

  ask(request: CutRequest, transfer: Transferable[] = []): Promise<CutAnswer> {
    return this.send(request, transfer) as Promise<CutAnswer>;
  }

  /** What lies at a place of page art (`PointHost`). */
  point(request: PointRequest): Promise<PointAnswer> {
    return this.send(request, pixelsOf(request.art)) as Promise<PointAnswer>;
  }

  /** A request is answered in its kind. */
  private send(request: CutRequestMessage['request'], transfer: Transferable[]): Promise<CutAnswerMessage['answer']> {
    if (this.disposed) return Promise.reject(new Error('The figure cutter was closed.'));
    if (!('wish' in request) || request.wish.kind !== 'warm') {
      this.wentIdle = false;
      this.rewarmed = false;
    }
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.waiting.set(id, { resolve, reject, deadline: Date.now() + CUT_HANG_MS });
      this.started().postMessage({ id, request }, { transfer });
      this.watch();
    });
  }

  /** Starts the worker and pre-loads the model & shaders when the token tool opens; no-op once already running or closed. */
  warm(): void {
    this.rewarmed = false;
    this.wentIdle = false;
    if (this.disposed || this.worker) return;
    void this.ask({ key: '', strokes: [], wish: { kind: 'warm' } }).catch(() => undefined);
  }

  /** True when the worker shut down for being idle and has not yet been re-warmed once for the next pointer return. */
  needsWake(): boolean {
    return !this.disposed && !this.worker && this.wentIdle && !this.rewarmed;
  }

  /** Re-warms the worker once after an idle shutdown (e.g. on first pointer move over a page) without thrashing if nothing is cut. */
  wake(): void {
    if (!this.needsWake()) return;
    this.rewarmed = true;
    this.wentIdle = false;
    void this.ask({ key: '', strokes: [], wish: { kind: 'warm' } }).catch(() => undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.stop(new Error('The figure cutter was closed.'));
  }

  private started(): CutWorkerLike {
    if (this.worker) return this.worker;
    const worker = this.makeWorker();
    this.worker = worker;
    this.workers++;
    worker.addEventListener('message', ({ data: { id, answer } }) => {
      if (this.worker !== worker) return;
      const asked = this.waiting.get(id);
      this.waiting.delete(id);
      if (answer.kind === 'failed') asked?.reject(new Error(answer.message));
      else asked?.resolve(answer);
      this.watch();
    });
    worker.addEventListener('error', (event) => {
      if (this.worker === worker) this.stop(new Error(event.message || 'The figure cutter crashed.'));
    });
    return worker;
  }

  /** Counts per question to its own hang deadline, or while nothing is waiting, until the idle worker is let go. */
  private watch(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    const oldest = this.waiting.values().next().value;
    const delay = oldest ? Math.max(0, oldest.deadline - Date.now()) : CUT_IDLE_MS;
    this.timer = window.setTimeout(() => this.stop(new Error('The figure cutter gave no answer.'), !oldest), delay);
  }

  private stop(reason: Error, idle = false): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.worker?.terminate();
    this.worker = null;
    this.wentIdle = idle && !this.disposed;
    const left = [...this.waiting.values()];
    this.waiting.clear();
    for (const { reject } of left) reject(reason);
  }
}
