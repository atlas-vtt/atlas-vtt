import { TaskQueue, type Lane } from './taskQueue';
import { HANG_MS, WorkerTaskError, type RequestMessage, type ResponseMessage, type WorkerMethod, type WorkerProgress, type WorkerRequest, type WorkerResults } from './protocol';
import { transferOf } from './openBytes';
import { buildPictureBatch, buildRegionBatch, closeUnusedBitmaps, isBatchableRender, isPictureRender, isRegionRender, MAX_REGION_BATCH } from './regionBatch';

/**
 * The main thread's handle on the PDF worker. One task runs at a time, beside at most one that
 * reports its steps (`onProgress`), which gives way between them so other tasks run meanwhile;
 * waiting tasks are ordered by `TaskQueue` (open/close, then renders, then analysis) and can be
 * cancelled with an `AbortSignal`. MuPDF calls are synchronous, so a task cannot be interrupted: a
 * task that gives no answer within its time (`HANG_MS`, longer for opening, or what its step says;
 * for a task beside the one that reports its steps, counted from when the worker starts it) is
 * reported as hung, the worker is terminated and started again, the task under way beside it is told
 * it was interrupted (so it can be asked for again as it was), the open document is opened again, and
 * the queue goes on with the next task; an open whose bytes were handed over is asked for again
 * (`reopen`). `dispose` (on unload) terminates the worker and rejects what is left.
 */

export const OPEN_HANG_MS = 120_000;

export interface WorkerLike {
  postMessage(message: RequestMessage, options?: StructuredSerializeOptions): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<ResponseMessage>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

export interface CallOptions {
  readonly lane?: Lane;
  readonly signal?: AbortSignal;
  readonly transfer?: Transferable[];
  /** Overrides the time after which the task counts as hung. */
  readonly hangMs?: number;
  /** Hears of each step the task comes to; such a task runs beside the others. */
  readonly onProgress?: (progress: WorkerProgress) => void;
  /** Hears how many of the PDF's bytes an open has hashed, of `total`. */
  readonly onRead?: (read: number, total: number) => void;
  /**
   * For an open that hands its bytes over (`transfer`), which a worker started again cannot be given twice: the
   * request again, with the bytes read anew; `null` where they are gone.
   */
  readonly reopen?: Reopen;
}

export type RequestOf<M extends WorkerMethod> = Extract<WorkerRequest, { method: M }>;
type Reopen = () => Promise<RequestOf<'open'> | null>;

interface Task {
  readonly id: number;
  readonly request: WorkerRequest;
  readonly transfer: Transferable[];
  readonly reopen: Reopen | null;
  readonly hangMs: number;
  readonly onProgress: ((progress: WorkerProgress) => void) | null;
  readonly onRead: ((read: number, total: number) => void) | null;
  readonly resolve: (result: WorkerResults[WorkerMethod]) => void;
  readonly reject: (error: WorkerTaskError) => void;
  lane: Lane;
  settled: boolean;
  /** Whether the worker has begun it: a task beside the one that reports its steps waits there until that one gives way. */
  started: boolean;
  retried: boolean;
  timer: number | null;
  cleanup: () => void;
}

export class PdfWorkerClient {
  private worker: WorkerLike | null = null;
  private readonly queue = new TaskQueue<Task>();
  private running: Task | null = null;
  /** The task that reports its steps, which `running` tasks run beside. */
  private stepping: Task | null = null;
  private nextId = 1;
  private reopen: Reopen | null = null;
  private openedSha256: string | null = null;
  /** A started worker's document being read again: nothing else runs before it is opened. */
  private reopening: Promise<void> | null = null;
  private disposed = false;
  private pumpQueued = false;
  /** Hung or crashed tasks since the client started, for the reading's report. */
  restarts = 0;

  constructor(private readonly createWorker: () => WorkerLike) {}

  call<M extends WorkerMethod>(request: RequestOf<M>, options: CallOptions = {}): Promise<WorkerResults[M]> {
    if (this.disposed) return Promise.reject(new WorkerTaskError('disposed', 'The PDF reader was closed.'));
    if (options.signal?.aborted) return Promise.reject(new WorkerTaskError('aborted', 'Cancelled.'));
    return new Promise<WorkerResults[M]>((resolve, reject) => {
      const lane = options.lane ?? (request.method === 'open' || request.method === 'close' ? 'control' : 'analysis');
      const task: Task = {
        id: this.nextId++, request, transfer: options.transfer ?? [], reopen: options.reopen ?? null,
        hangMs: options.hangMs ?? (request.method === 'open' ? OPEN_HANG_MS : HANG_MS), onProgress: options.onProgress ?? null, onRead: options.onRead ?? null, lane,
        resolve: (result) => resolve(result as WorkerResults[M]), reject,
        settled: false, started: false, retried: false, timer: null, cleanup: () => {},
      };
      const signal = options.signal;
      if (signal) {
        const onAbort = (): void => {
          this.queue.remove(task);
          this.settle(task, new WorkerTaskError('aborted', 'Cancelled.'));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        task.cleanup = () => signal.removeEventListener('abort', onAbort);
      }
      this.queue.push(lane, task);
      // Coalesce region and picture renders queued in the same microtask so same-page crops share one display list in the worker.
      if (isBatchableRender(request) && !this.running) this.schedulePump();
      else this.pump();
    });
  }

  private schedulePump(): void {
    if (this.pumpQueued) return;
    this.pumpQueued = true;
    queueMicrotask(() => { this.pumpQueued = false; this.pump(); });
  }

  /** Starts the worker now, so MuPDF's wasm is made ready while the PDF is still being read. */
  start(): void { if (!this.disposed) this.ensureWorker(); }

  /** Promotes waiting tasks matching `match` from any lower-priority lane into `lane`. */
  promote(match: (request: WorkerRequest) => boolean, lane: Lane): boolean {
    return this.queue.promote((task) => !task.settled && match(task.request), lane, (task) => { task.lane = lane; });
  }

  /** Whether this client holds a live, healthy, idle worker that can be pooled and reused for another book. */
  isIdleReusable(): boolean { return !this.disposed && this.worker !== null && this.restarts === 0 && !this.running && !this.stepping && this.queue.size === 0 && !this.reopening; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    const error = new WorkerTaskError('disposed', 'The PDF reader was closed.');
    for (const task of this.underWay()) { this.finish(task); this.settle(task, error); }
    for (const task of this.queue.drain()) this.settle(task, error);
  }

  private underWay(): Task[] { return [this.running, this.stepping].filter((task): task is Task => task !== null); }

  private pump(): void {
    if (this.disposed || this.running || this.reopening) return;
    const picked = this.stepping ? this.queue.shift((waiting) => !waiting.onProgress) : this.queue.shift();
    if (!picked) return;
    if (picked.settled) { this.pump(); return; }
    const task = this.batchRegions(picked);
    if (task.onProgress) this.stepping = task;
    else this.running = task;
    const worker = this.ensureWorker();
    task.started = task.onProgress !== null || this.stepping === null;
    if (task.started) this.arm(task, task.hangMs);
    const message = { id: task.id, request: task.request };
    try {
      worker.postMessage(message, { transfer: task.transfer });
    } catch (error: unknown) {
      // Bytes that cannot be handed over (an ArrayBuffer that cannot be detached) are copied instead.
      if (task.transfer.length === 0) throw error;
      worker.postMessage(message);
    }
    if (task.onProgress) this.pump();
  }

  private arm(task: Task, hangMs: number): void {
    if (task.timer !== null) window.clearTimeout(task.timer);
    task.timer = window.setTimeout(() => this.fail(task, 'hung'), hangMs);
  }

  private finish(task: Task): void {
    if (task.timer !== null) window.clearTimeout(task.timer);
    task.timer = null;
    if (this.running === task) this.running = null;
    if (this.stepping === task) this.stepping = null;
  }

  private ensureWorker(): WorkerLike {
    if (this.worker) return this.worker;
    const worker = this.createWorker();
    worker.addEventListener('message', (event) => this.onMessage(worker, event.data));
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      if (this.worker !== worker) return;
      const task = this.running?.started ? this.running : this.stepping ?? this.running;
      if (task) this.fail(task, 'crashed');
      else { worker.terminate(); this.worker = null; }
    });
    this.worker = worker;
    return worker;
  }

  private onMessage(worker: WorkerLike, message: ResponseMessage): void {
    const task = this.underWay().find((entry) => entry.id === message.id);
    if (worker !== this.worker || !task) return;
    if ('started' in message) {
      if (!task.started) this.arm(task, task.hangMs);
      task.started = true;
      return;
    }
    if ('progress' in message) {
      this.arm(task, message.hangMs);
      if (!task.settled) task.onProgress?.(message.progress);
      return;
    }
    if ('read' in message) {
      if (!task.settled) task.onRead?.(message.read, message.total);
      return;
    }
    this.finish(task);
    if (message.ok) {
      this.track(task, message.result);
      if (task.settled) closeUnusedBitmaps(message.result);
      else this.settle(task, message.result);
    } else if (message.kind === 'file-gone' && task.request.method !== 'open' && !task.retried && this.reopen) {
      this.recoverMovedFile(task, message.message, this.reopen);
      return;
    } else {
      this.settle(task, new WorkerTaskError(message.kind, message.message));
    }
    this.pump();
  }

  /** Reopens from the book's current path when a vault PDF moved while open; refuses if gone or replaced by another PDF. */
  private recoverMovedFile(task: Task, reason: string, reopen: Reopen): void {
    const expectedSha = this.openedSha256;
    const gone = (): void => this.settle(task, new WorkerTaskError('file-gone', reason));
    if (this.stepping) this.interrupt([this.stepping]);
    task.retried = true;
    task.started = false;
    this.reopening = reopen().catch(() => null).then((request) => {
      if (!request || this.disposed) { gone(); return; }
      this.queue.unshift('control', this.controlTask(request, reopen, (res) => {
        if (res !== null && 'kind' in res && res.kind === 'opened' && (expectedSha === null || res.info.sha256 === expectedSha)) {
          if (!task.settled) this.queue.unshift(task.lane, task);
          return;
        }
        this.queue.unshift('control', this.controlTask({ method: 'close' }, null));
        gone();
      }, gone));
    }).finally(() => { this.reopening = null; this.pump(); });
  }

  private controlTask(request: RequestOf<'open'> | RequestOf<'close'>, reopen: Reopen | null, resolve: Task['resolve'] = () => {}, reject: Task['reject'] = () => {}): Task {
    return {
      id: this.nextId++, request, transfer: request.method === 'open' ? transferOf(request) : [], reopen,
      hangMs: request.method === 'open' ? OPEN_HANG_MS : HANG_MS, onProgress: null, onRead: null, lane: 'control',
      resolve, reject, settled: false, started: false, retried: false, timer: null, cleanup: () => {},
    };
  }

  private track(task: Task, result: WorkerResults[WorkerMethod]): void {
    const { request } = task;
    if (request.method === 'open') {
      const opened = result !== null && 'kind' in result && result.kind === 'opened';
      this.openedSha256 = opened ? result.info.sha256 : null;
      this.reopen = !opened ? null : task.reopen ?? (task.transfer.length === 0 ? () => Promise.resolve(request) : null);
    }
    if (request.method === 'close') { this.reopen = null; this.openedSha256 = null; }
  }

  private interrupt(beside: readonly Task[]): void {
    for (const entry of beside) this.finish(entry);
    this.worker?.terminate(); this.worker = null;
    for (const entry of beside) this.settle(entry, new WorkerTaskError('interrupted', 'The PDF reader was started again for another task.'));
  }

  private fail(task: Task, kind: 'hung' | 'crashed'): void {
    this.restarts++;
    const beside = this.underWay().filter((entry) => entry !== task);
    this.finish(task); this.interrupt(beside);
    const what = 'page' in task.request ? `Page ${task.request.page + 1}` : 'The PDF reader';
    this.settle(task, new WorkerTaskError(kind, kind === 'hung' ? `${what} took too long and was skipped.` : `${what} stopped unexpectedly.`));
    const reopen = task.request.method === 'open' ? null : this.reopen;
    if (reopen) {
      this.reopening = reopen().catch(() => null).then((request) => {
        if (request && !this.disposed) this.queue.unshift('control', this.controlTask(request, reopen));
      }).finally(() => { this.reopening = null; this.pump(); });
    }
    this.pump();
  }

  /** Merges waiting region or picture renders for the same page into one worker call. */
  private batchRegions(first: Task): Task {
    const picture = isPictureRender(first.request);
    if (!picture && !isRegionRender(first.request)) return first;
    const { page } = first.request as { page: number };
    const lane = first.lane;
    const match = (waiting: Task): boolean => !waiting.settled && (picture ? isPictureRender(waiting.request) : isRegionRender(waiting.request)) && (waiting.request as { page: number }).page === page;
    const siblings = this.queue.shiftMatching(lane, match, MAX_REGION_BATCH - 1);
    if (siblings.length === 0) return first;
    const batch = (picture ? buildPictureBatch : buildRegionBatch)(page, [first, ...siblings], (entry, outcome) => this.settle(entry, outcome));
    return { id: this.nextId++, ...batch, lane, transfer: [], reopen: null, onProgress: null, onRead: null, settled: false, started: false, retried: false, timer: null, cleanup: () => {} };
  }

  private settle(task: Task, outcome: WorkerResults[WorkerMethod] | WorkerTaskError): void {
    if (task.settled) return;
    task.settled = true;
    task.cleanup();
    if (outcome instanceof WorkerTaskError) task.reject(outcome);
    else task.resolve(outcome);
  }
}
