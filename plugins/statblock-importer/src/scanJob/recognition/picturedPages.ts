import type { LayerLine } from '../../scan/scanTypes';
import type { RecognitionFiles } from '../../store/recognitionFiles';
import { OCR_TEXT_VERSION, ocrLayerLines, packOcrText, type OcrTextJson, type OcrTextPage } from '../../textReader/ocr/ocrText';
import { recogniseBook } from '../../textReader/ocr/recogniseBook';
import type { ReaderPages } from '../reading/statblockReader';
import type { PagesWithoutText } from '../../worker/protocol';
import type { RunRecogniser } from './bookRecognition';

/**
 * The pages of a Book with text that our own recogniser reads, kept as a scanned Book's are: those that are pictures
 * themselves, each once the user boxes a statblock on it, and of a Book whose fonts say none of their letters a few pages
 * to learn those from. Every other page is read by its text, always.
 */

/** Pages as recognised, as they cross to the worker, and which of those asked about are pictures. */
export interface RecognisedPages {
  readonly pictured: ReadonlySet<number>;
  readonly json: OcrTextJson;
}

export interface PicturedPagesDeps {
  readonly sha256: string;
  /** Pages looked at whose fonts say none of their letters. */
  readonly unlettered: readonly number[];
  readonly files: Pick<RecognitionFiles, 'read' | 'write'>;
  /** A recogniser for one run, made when a page is to be recognised. */
  readonly recogniser: () => RunRecogniser;
}

export class PicturedPages {
  private readonly recognised = new Map<number, OcrTextPage>();
  /** Whether a page asked about is a picture, and what to recognise for the letters of one that is set in letterless fonts. */
  private readonly asked = new Map<number, { readonly pictured: boolean; readonly learning: readonly number[] }>();
  private readonly pictured = new Set<number>();
  /** The pages the Book's letters are learned from. */
  private readonly learned = new Set<number>();
  private taught: OcrTextJson | null = null;
  private loading: Promise<void> | null = null;
  private listener: ((pages: readonly number[]) => void) | null = null;

  constructor(private readonly deps: PicturedPagesDeps) {
    // The Book's words are pointed at before anything is read again.
    if (deps.unlettered.length > 0) void this.load();
  }

  /** Hears which pages are recognised, whenever they are more. */
  onRecognised(listener: (pages: readonly number[]) => void): void {
    this.listener = listener;
    if (this.recognised.size > 0) this.tell();
  }

  /** A page's lines as our recogniser read them; `null` for a page read by its text, or not recognised yet. */
  lines(page: number): LayerLine[] | null {
    const recognised = this.isPicture(page) ? this.recognised.get(page) : undefined;
    return recognised ? ocrLayerLines(recognised) : null;
  }

  /** The recognised pages that teach the letters of the Book's fonts; `null` for one whose fonts say theirs, or while none is recognised. */
  get teaching(): OcrTextJson | null {
    if (this.deps.unlettered.length === 0 || this.recognised.size === 0) return null;
    this.taught ??= this.packed();
    return this.taught;
  }

  /** Those of the zero-based pages `asked` that show no text, recognised, and the pages that teach the Book's letters; `null` where none is needed. A page that could not be recognised to learn letters from is left out, and tried again next time; one asked about for what it shows has nothing else to be read by, and rejects. */
  async of(asked: readonly number[], pages: ReaderPages, signal: AbortSignal): Promise<RecognisedPages | null> {
    const told = await this.withoutText([...new Set(asked)].sort((a, b) => a - b), pages, signal);
    for (const page of told.pictured) this.pictured.add(page);
    for (const page of told.learning) this.learned.add(page);
    const wanted = [...new Set([...told.pictured, ...this.learned])].sort((a, b) => a - b);
    if (wanted.length === 0) return null;
    await this.load();
    const missing = wanted.filter((page) => !this.recognised.has(page));
    const failure = missing.length > 0 ? await this.recognise(missing, pages, signal) : null;
    signal.throwIfAborted();
    if (failure && told.pictured.some((page) => !this.recognised.has(page))) throw failure.error;
    const read = wanted.flatMap((page) => this.recognised.get(page) ?? []);
    return read.length > 0 ? { pictured: new Set(told.pictured.filter((page) => this.recognised.has(page))), json: packOcrText({ version: OCR_TEXT_VERSION, pages: read }) } : null;
  }

  /** The pages the letters of the Book's fonts are learned from; `null` for one whose fonts say theirs. */
  async letters(pages: ReaderPages, signal: AbortSignal): Promise<OcrTextJson | null> {
    return this.deps.unlettered.length > 0 ? (await this.of(this.deps.unlettered, pages, signal))?.json ?? null : null;
  }

  /** Whether the page was recognised for what it shows: in a Book whose fonts say their letters every recognised page is, else those told to be pictures. */
  private isPicture(page: number): boolean {
    return this.deps.unlettered.length === 0 || this.pictured.has(page);
  }

  private async withoutText(asked: readonly number[], pages: ReaderPages, signal: AbortSignal): Promise<PagesWithoutText> {
    const unknown = asked.filter((page) => !this.asked.has(page));
    if (unknown.length > 0) {
      const { pictured, learning } = await pages.worker.call({ method: 'pages-without-text', pages: unknown }, { signal });
      for (const page of unknown) this.asked.set(page, { pictured: pictured.includes(page), learning });
    }
    return { pictured: asked.filter((page) => this.asked.get(page)?.pictured), learning: asked.flatMap((page) => this.asked.get(page)?.learning ?? []) };
  }

  private load(): Promise<void> {
    this.loading ??= this.deps.files.read(this.deps.sha256).then((kept) => {
      for (const page of kept?.text.pages ?? []) this.recognised.set(page.page, page);
      if (this.recognised.size > 0) this.tell();
    }, (error: unknown) => console.error('[Atlas Books] The recognition could not be read', error));
    return this.loading;
  }

  /** Recognises the pages `missing`, as many as it can; what stopped it, or `null`. */
  private async recognise(missing: readonly number[], pages: ReaderPages, signal: AbortSignal): Promise<{ readonly error: unknown } | null> {
    const recogniser = this.deps.recogniser();
    const others = Array.from({ length: pages.pageCount() }, (_, page) => page).filter((page) => !missing.includes(page));
    try {
      await recogniseBook({
        pageCount: pages.pageCount(),
        pageWidth: (page) => pages.pageSize(page).width,
        draw: (page, width) => pages.renderGray(page, width),
        recogniser: recogniser.reader,
        // The letters of a page's glyphs are told by how often each is read: no number is taken from it.
        checksNumbers: (page) => this.isPicture(page),
        pagesInFlight: Math.min(recogniser.size, missing.length),
        done: new Set(others),
        signal,
        onPage: (page) => {
          this.recognised.set(page.page, page);
          if (this.isPicture(page.page)) this.tell();
        },
        keep: () => this.keep(),
      });
      return null;
    } catch (error: unknown) {
      if (!signal.aborted) console.error('[Atlas Books] A pictured page could not be recognised', error);
      return { error };
    } finally {
      await recogniser.dispose().catch(() => undefined);
      if (missing.some((page) => !this.isPicture(page))) this.tell();
    }
  }

  private async keep(): Promise<void> {
    await this.deps.files.write(this.deps.sha256, this.packed())
      .catch((error: unknown) => console.error('[Atlas Books] The recognition could not be kept', error));
  }

  private packed(): OcrTextJson {
    return packOcrText({ version: OCR_TEXT_VERSION, pages: [...this.recognised.values()].sort((a, b) => a.page - b.page) });
  }

  private tell(): void {
    this.taught = null;
    this.listener?.([...this.recognised.keys()].sort((a, b) => a - b));
  }
}
