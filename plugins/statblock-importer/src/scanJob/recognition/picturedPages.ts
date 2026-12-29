import type { LayerLine } from '../../scan/scanTypes';
import type { RecognitionFiles } from '../../store/recognitionFiles';
import { OCR_TEXT_VERSION, ocrLayerLines, packOcrText, type OcrTextJson, type OcrTextPage } from '../../textReader/ocr/ocrText';
import { recogniseBook } from '../../textReader/ocr/recogniseBook';
import type { ReaderPages } from '../reading/statblockReader';
import type { RunRecogniser } from './bookRecognition';

/**
 * The pages of a Book with text that are pictures themselves, each recognised by our own recogniser once the user boxes a
 * statblock on it, and kept as a scanned Book's are. The Book's other pages are read by their text, always.
 */

/** Pages as recognised, and their lines as they cross to the worker. */
export interface RecognisedPages {
  readonly pages: ReadonlySet<number>;
  readonly json: OcrTextJson;
}

export interface PicturedPagesDeps {
  readonly sha256: string;
  readonly files: Pick<RecognitionFiles, 'read' | 'write'>;
  /** A recogniser for one run, made when a page is to be recognised. */
  readonly recogniser: () => RunRecogniser;
}

export class PicturedPages {
  private readonly recognised = new Map<number, OcrTextPage>();
  /** Whether a page asked about lacks text. */
  private readonly lacking = new Map<number, boolean>();
  private loading: Promise<void> | null = null;
  private listener: ((pages: readonly number[]) => void) | null = null;

  constructor(private readonly deps: PicturedPagesDeps) {}

  /** Hears which pages are recognised, whenever they are more. */
  onRecognised(listener: (pages: readonly number[]) => void): void {
    this.listener = listener;
    if (this.recognised.size > 0) this.tell();
  }

  /** A page's lines as our recogniser read them; `null` for a page read by its text, or not recognised yet. */
  lines(page: number): LayerLine[] | null {
    const recognised = this.recognised.get(page);
    return recognised ? ocrLayerLines(recognised) : null;
  }

  /** Those of the zero-based pages `asked` that show no text, recognised; `null` where none does. A page that could not be recognised is left out, and tried again next time. */
  async of(asked: readonly number[], pages: ReaderPages, signal: AbortSignal): Promise<RecognisedPages | null> {
    const wanted = await this.withoutText([...new Set(asked)].sort((a, b) => a - b), pages, signal);
    if (wanted.length === 0) return null;
    await this.load();
    const missing = wanted.filter((page) => !this.recognised.has(page));
    if (missing.length > 0) await this.recognise(missing, pages, signal);
    signal.throwIfAborted();
    const read = wanted.flatMap((page) => this.recognised.get(page) ?? []);
    return read.length > 0 ? { pages: new Set(read.map(({ page }) => page)), json: packOcrText({ version: OCR_TEXT_VERSION, pages: read }) } : null;
  }

  private async withoutText(asked: readonly number[], pages: ReaderPages, signal: AbortSignal): Promise<number[]> {
    const unknown = asked.filter((page) => !this.lacking.has(page));
    if (unknown.length > 0) {
      const lacking = await pages.worker.call({ method: 'pages-without-text', pages: unknown }, { signal });
      for (const page of unknown) this.lacking.set(page, lacking.includes(page));
    }
    return asked.filter((page) => this.lacking.get(page));
  }

  private load(): Promise<void> {
    this.loading ??= this.deps.files.read(this.deps.sha256).then((kept) => {
      for (const page of kept?.text.pages ?? []) this.recognised.set(page.page, page);
      if (this.recognised.size > 0) this.tell();
    }, (error: unknown) => console.error('[Atlas Books] The recognition could not be read', error));
    return this.loading;
  }

  private async recognise(missing: readonly number[], pages: ReaderPages, signal: AbortSignal): Promise<void> {
    const recogniser = this.deps.recogniser();
    const others = Array.from({ length: pages.pageCount() }, (_, page) => page).filter((page) => !missing.includes(page));
    try {
      await recogniseBook({
        pageCount: pages.pageCount(),
        pageWidth: (page) => pages.pageSize(page).width,
        draw: (page, width) => pages.renderGray(page, width),
        recogniser: recogniser.reader,
        pagesInFlight: Math.min(recogniser.size, missing.length),
        done: new Set(others),
        signal,
        onPage: (page) => {
          this.recognised.set(page.page, page);
          this.tell();
        },
        keep: () => this.keep(),
      });
    } catch (error: unknown) {
      if (!signal.aborted) console.error('[Atlas Books] A pictured page could not be recognised', error);
    } finally {
      await recogniser.dispose().catch(() => undefined);
    }
  }

  private async keep(): Promise<void> {
    const pages = [...this.recognised.values()].sort((a, b) => a.page - b.page);
    await this.deps.files.write(this.deps.sha256, packOcrText({ version: OCR_TEXT_VERSION, pages }))
      .catch((error: unknown) => console.error('[Atlas Books] The recognition could not be kept', error));
  }

  private tell(): void {
    this.listener?.([...this.recognised.keys()].sort((a, b) => a - b));
  }
}
