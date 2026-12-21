import type { PdfDocument } from '../book/pdfDocument';
import type { Crop } from '../scanJob/book/bookDraft';
import type { RoutedReader } from '../scanJob/reading/readingRoute';
import type { BoxReading } from '../scanJob/reading/statblockReader';

/**
 * The boxes a user draws around statblocks the reading missed, each read as one statblock with the
 * book's PDF document. While one is read the job keeps the document open; when the job goes, every reading
 * under way ends and hands back nothing.
 */
export class DrawnBoxes {
  private readonly stop = new AbortController();
  private underWay = 0;

  constructor(private readonly reader: RoutedReader, private readonly document: PdfDocument) {}

  get busy(): boolean {
    return this.underWay > 0;
  }

  /** What the box reads as in a book whose notes name `bookTemplate`; `null` as soon as the job goes, whether or not the reader has stopped yet. */
  async read(box: Crop, bookTemplate: string | null): Promise<BoxReading | null> {
    const { signal } = this.stop;
    const gone = new Promise<null>((resolve) => signal.addEventListener('abort', () => resolve(null), { once: true }));
    this.underWay++;
    try {
      const reading = this.document.readPages(signal, 0, (pages) => this.reader.readBox(pages, box.page, box.rect, signal, bookTemplate));
      // A reading that fails after the job went has no one left to tell.
      reading.catch(() => undefined);
      return await Promise.race([reading, gone]);
    } catch (error: unknown) {
      if (signal.aborted) return null;
      throw error;
    } finally {
      this.underWay--;
    }
  }

  dispose(): void {
    this.stop.abort();
  }
}
