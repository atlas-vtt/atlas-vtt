import type { StoreApi } from 'zustand/vanilla';
import type { LayerLine } from '../scan/scanTypes';
import type { BookRecognition } from '../scanJob/recognition/bookRecognition';
import { ocrLayerLines } from '../textReader/ocr/ocrText';
import type { ReadStatblock } from '../scanJob/scanJobTypes';
import type { BookTeaching } from '../teach/bookTeaching';
import { overScanned } from '../teach/overScanned';
import type { TeachReply } from '../worker/protocol';
import type { ExtractionState } from './extractionState';

/**
 * A scanned Book's recognition as its Extraction runs it: in the background once the Book is read, on again whenever
 * it is opened before every page is recognised, and told in the Extraction's state. A teaching step over a Book the scan
 * reader read is laid as `overScanned` says.
 */

export interface ExtractionRecognitionDeps {
  readonly recognition: BookRecognition;
  readonly store: StoreApi<ExtractionState>;
  /** The Book was read: its statblocks are there to teach from. */
  readonly read: () => boolean;
  /** The scan reader's reading of the Book, where teaching goes over it; `null` where the Book was read from its text. */
  readonly scanned: () => readonly ReadStatblock[] | null;
  /**
   * Has the worker lay the Book out from its recognised pages, as the first step of teaching would: 20 s for a book of
   * 400 pages, spent once every page is recognised rather than after the user's first box.
   */
  readonly layOut: (signal: AbortSignal) => Promise<unknown>;
}

/** The statblocks whose edges the user set, or that they made of several boxes. */
const setByHand = ({ boxes }: BookTeaching): ReadonlySet<string> => new Set(boxes.flatMap(({ id, exact, parts }) => (id !== undefined && (exact || parts.length > 1) ? [id] : [])));

export class ExtractionRecognition {
  private readonly off: () => void;
  private closed = false;
  private readonly laying = new AbortController();
  private layingOut = false;

  constructor(private readonly deps: ExtractionRecognitionDeps) {
    this.off = deps.recognition.subscribe((recognition) => {
      deps.store.setState({ recognition });
      this.layOut();
    });
    void deps.recognition.load().then(() => {
      this.go();
      this.layOut();
    });
  }

  /** Every page is recognised: the Book can be taught. */
  get done(): boolean {
    return this.deps.recognition.state.kind === 'done';
  }

  /** Recognises the pages left, once the Book was read; a recognition that runs or is done is left alone. */
  go(): void {
    const { kind } = this.deps.recognition.state;
    if (this.closed || !this.deps.read() || kind === 'running' || kind === 'done') return;
    void this.deps.recognition.start();
  }

  stop(): void {
    this.deps.recognition.stop();
  }

  /** A page's lines as our recogniser read them, which teaching reads; `null` until every page is recognised. */
  lines(page: number): LayerLine[] | null {
    const recognised = this.deps.recognition.page(page);
    return recognised && ocrLayerLines(recognised);
  }

  /** Once every page is recognised and the Book was read, the worker lays it out for teaching, once. */
  private layOut(): void {
    if (this.closed || this.layingOut || !this.done || !this.deps.read()) return;
    this.layingOut = true;
    this.deps.layOut(this.laying.signal).catch((error: unknown) => {
      if (!this.laying.signal.aborted) console.error('[Atlas Books] The recognised pages could not be laid out', error);
    });
  }

  /** The step's reading as the Draft takes it. */
  laid(reply: TeachReply, teaching: BookTeaching): TeachReply {
    const scanned = this.deps.scanned();
    return scanned ? { ...reply, read: { ...reply.read, statblocks: overScanned(reply.read.statblocks, scanned, teaching.fixes ?? [], setByHand(teaching)) } } : reply;
  }

  /** The Book is forgotten, or its job ends: nothing more is recognised, and once forgotten nothing written. */
  close(forgotten: boolean): void {
    this.closed = true;
    this.off();
    this.laying.abort();
    if (forgotten) this.deps.recognition.close();
    else this.deps.recognition.stop();
  }
}
