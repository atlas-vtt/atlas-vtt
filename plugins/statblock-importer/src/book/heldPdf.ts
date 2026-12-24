import type { PdfWorkers } from './pdfDocument';
import type { PdfDocInfo } from '../source/pdfTypes';
import { openBytes } from '../worker/openBytes';
import type { PdfWorkerClient } from '../worker/PdfWorkerClient';
import { WorkerTaskError, type PdfFileInput } from '../worker/protocol';

export interface HeldPdfDeps {
  readonly workers: PdfWorkers;
  /** The PDF's file path, Blob/File, or bytes, to open it again once its worker was let go. */
  readonly file: () => Promise<PdfFileInput | null>;
  /** Says why the PDF could not be opened again. */
  readonly missingFile: string;
  /** The book's hash: a file that no longer has it is not the book's PDF. */
  readonly sha256: string;
  /** What the PDF was found to be, while its file has not changed since. */
  readonly known: () => PdfDocInfo | null;
  readonly sampleText?: boolean;
  /** The file is no longer the book's PDF (gone, or another PDF put in its place): told once each time it goes. */
  readonly lost?: () => void;
  /** Active PDF layer overrides to re-apply whenever the PDF is opened again in a worker. */
  readonly layers?: () => Readonly<Record<string, boolean>> | undefined;
}

/**
 * A book's PDF open in a worker: the worker its probe opened, let go while nothing needs it and opened again from the
 * PDF's bytes when something does; a file that changed meanwhile into another PDF is refused. A worker that finds the
 * file gone or another PDF under a request has closed it (`PdfWorkerClient`): it is let go, the book is told, and the
 * next request opens the file again, which serves once the book's PDF is back. Once closed it opens nothing.
 */
export class HeldPdf {
  private opening: Promise<PdfWorkerClient> | null = null;
  private closed = false;
  /** The file was found not to be the book's PDF, and no opening found it since. */
  private gone = false;

  constructor(private client: PdfWorkerClient | null, private readonly deps: HeldPdfDeps) {}

  /** The currently held worker if open, without starting a reopen. */
  current(): PdfWorkerClient | null {
    return this.client;
  }

  /** The worker with the PDF open, opened again where it was let go. */
  opened(): Promise<PdfWorkerClient> {
    if (this.client) return Promise.resolve(this.client);
    this.opening ??= this.open().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  /** What `client`, the worker this holds, answers to a request: one that found the PDF gone lets the worker go. */
  async answer<T>(client: PdfWorkerClient, request: Promise<T>): Promise<T> {
    try {
      return await request;
    } catch (error: unknown) {
      if (error instanceof WorkerTaskError && error.kind === 'file-gone' && this.client === client) {
        this.release();
        this.lose();
      }
      throw error;
    }
  }

  /** Lets the worker go; the next call opens the PDF again. */
  release(): void {
    if (this.client) this.deps.workers.release(this.client);
    this.client = null;
  }

  close(): void {
    this.closed = true;
    this.release();
  }

  private async open(): Promise<PdfWorkerClient> {
    if (this.closed) throw new Error(this.deps.missingFile);
    const client = this.deps.workers.create();
    client.start();
    try {
      const opened = await openBytes(client, this.deps.file, this.deps.known, this.deps.sampleText !== false, undefined, this.deps.layers);
      if (opened?.kind !== 'opened' || opened.info.sha256 !== this.deps.sha256) {
        this.lose();
        throw new WorkerTaskError('file-gone', this.deps.missingFile);
      }
    } catch (error: unknown) {
      this.deps.workers.release(client);
      throw error;
    }
    if (this.closed) {
      this.deps.workers.release(client);
      throw new WorkerTaskError('disposed', 'The PDF reader was closed.');
    }
    this.client = client;
    this.gone = false;
    return client;
  }

  private lose(): void {
    if (this.gone) return;
    this.gone = true;
    this.deps.lost?.();
  }
}
