import type { KeptRecognition, RecognitionFiles } from '../../store/recognitionFiles';
import { OCR_TEXT_VERSION, type OcrTextJson, type OcrTextPage } from '../../textReader/ocr/ocrText';
import type { PageDrawer, PageRecogniser } from '../../textReader/ocr/readOcrPage';
import { recogniseBook } from '../../textReader/ocr/recogniseBook';

/**
 * A scanned Book's pages recognised by our own recogniser, for its job: once, in the background, going on after a stop
 * or a restart from what was kept, and told as it goes. Teaching the Book reads these lines, as a Book with text is
 * taught by its own; until every page is recognised there is nothing to teach from.
 */

export type RecognitionState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running' | 'stopped'; readonly done: number; readonly total: number }
  | { readonly kind: 'failed'; readonly done: number; readonly total: number; readonly message: string }
  | { readonly kind: 'done' };

/** Our recogniser of whole pages, as one run takes it: the reader, how many pages it reads at once, and its end. */
export interface RunRecogniser {
  readonly reader: PageRecogniser;
  readonly size: number;
  dispose(): Promise<void>;
}

export interface BookRecognitionDeps {
  readonly sha256: string;
  readonly pageCount: number;
  pageWidth(page: number): number;
  readonly files: Pick<RecognitionFiles, 'read' | 'write'>;
  /** The Book's pages drawn for the recogniser while `use` runs. */
  readonly pages: <T>(signal: AbortSignal, use: (draw: PageDrawer) => Promise<T>) => Promise<T>;
  /** A recogniser for one run, made when the run starts. */
  readonly recogniser: () => RunRecogniser;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class BookRecognition {
  private readonly pages = new Map<number, OcrTextPage>();
  /** Each page as the file holds it, made once per page. */
  private readonly pageJson = new Map<number, string>();
  /** The whole recognition as JSON, while no page was added since it was made. */
  private whole: OcrTextJson | null = null;
  private current: RecognitionState = { kind: 'idle' };
  private loading: Promise<void> | null = null;
  private running: { readonly controller: AbortController; readonly done: Promise<OcrTextJson | null> } | null = null;
  private closed = false;
  private readonly listeners = new Set<(state: RecognitionState) => void>();

  constructor(private readonly deps: BookRecognitionDeps) {}

  /** Hears every change of the state. */
  subscribe(listener: (state: RecognitionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get state(): RecognitionState {
    return this.current;
  }

  /** What was kept of the Book's recognition, read once. */
  load(): Promise<void> {
    this.loading ??= this.deps.files.read(this.deps.sha256).then((kept) => this.take(kept), (error: unknown) => {
      console.error('[Atlas Statblock Importer] The recognition could not be read', error);
    });
    return this.loading;
  }

  /**
   * Recognises the pages not recognised yet, on the pages `draw` draws where a reading has them open; resolves with the
   * whole recognition, or `null` where it was stopped or failed. Asked again while it runs, it hears the same run.
   */
  async start(draw?: PageDrawer): Promise<OcrTextJson | null> {
    await this.load();
    if (this.closed) return null;
    if (this.current.kind === 'done') return this.json();
    this.running ??= this.run(draw);
    return this.running.done;
  }

  /** Stops the recognition; what was recognised is kept, and a later start goes on from it. */
  stop(): void {
    this.running?.controller.abort();
  }

  /** The Book is forgotten: nothing more is recognised or written. */
  close(): void {
    this.closed = true;
    this.stop();
  }

  /** Every page as recognised, as JSON for the worker; `null` until every page is. */
  json(): OcrTextJson | null {
    if (this.current.kind !== 'done') return null;
    this.whole ??= this.joined();
    return this.whole;
  }

  /** A page as recognised, once every page is. */
  page(page: number): OcrTextPage | null {
    return this.current.kind === 'done' ? this.pages.get(page) ?? null : null;
  }

  private take(kept: KeptRecognition | null): void {
    if (!kept) return;
    for (const page of kept.text.pages) if (page.page < this.deps.pageCount) this.pages.set(page.page, page);
    if (this.pages.size === this.deps.pageCount && kept.text.pages.length === this.pages.size) this.whole = kept.json;
    this.set(this.pages.size === this.deps.pageCount ? { kind: 'done' } : this.pages.size > 0 ? { kind: 'stopped', done: this.pages.size, total: this.deps.pageCount } : { kind: 'idle' });
  }

  private run(draw?: PageDrawer): { readonly controller: AbortController; readonly done: Promise<OcrTextJson | null> } {
    const controller = new AbortController();
    const done = (async (): Promise<OcrTextJson | null> => {
      const recogniser = this.deps.recogniser();
      const total = this.deps.pageCount;
      this.set({ kind: 'running', done: this.pages.size, total });
      const recognise = (drawer: PageDrawer): Promise<void> => recogniseBook({
        pageCount: total,
        pageWidth: (page) => this.deps.pageWidth(page),
        draw: drawer,
        recogniser: recogniser.reader,
        pagesInFlight: recogniser.size,
        done: new Set(this.pages.keys()),
        signal: controller.signal,
        onPage: (page) => {
          this.add(page);
          if (!controller.signal.aborted) this.set({ kind: 'running', done: this.pages.size, total });
        },
        keep: () => this.keep(),
      });
      try {
        await (draw ? recognise(draw) : this.deps.pages(controller.signal, recognise));
        this.set({ kind: 'done' });
        return this.json();
      } catch (error: unknown) {
        const stopped = controller.signal.aborted || this.closed;
        if (!stopped) console.error('[Atlas Statblock Importer] The pages could not be recognised', error);
        this.set(stopped ? { kind: 'stopped', done: this.pages.size, total } : { kind: 'failed', done: this.pages.size, total, message: messageOf(error) });
        return null;
      } finally {
        await recogniser.dispose().catch(() => undefined);
        this.running = null;
      }
    })();
    return { controller, done };
  }

  private add(page: OcrTextPage): void {
    this.pages.set(page.page, page);
    this.pageJson.set(page.page, JSON.stringify(page));
    this.whole = null;
  }

  private joined(): OcrTextJson {
    const pages = [...this.pages.keys()].sort((a, b) => a - b).map((at) => {
      const known = this.pageJson.get(at);
      if (known !== undefined) return known;
      const made = JSON.stringify(this.pages.get(at));
      this.pageJson.set(at, made);
      return made;
    });
    return `{"version":${OCR_TEXT_VERSION},"pages":[${pages.join(',')}]}` as OcrTextJson;
  }

  private async keep(): Promise<void> {
    if (this.closed) return;
    try {
      await this.deps.files.write(this.deps.sha256, this.joined(), () => !this.closed);
    } catch (error: unknown) {
      console.error('[Atlas Statblock Importer] The recognition could not be kept', error);
    }
  }

  private set(state: RecognitionState): void {
    this.current = state;
    for (const listener of this.listeners) listener(state);
  }
}
