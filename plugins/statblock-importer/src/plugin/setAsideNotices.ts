import type { DraftPdf } from '../book/pdfRecord';
import type { SetAsidePart } from '../store/bookStore';

/** Where the books are shown: whether a view shows one now, and each book a view starts to show. */
export interface ShownBooks {
  shows(sha256: string): boolean;
  onShown(listener: (sha256: string) => void): () => void;
}

/**
 * Tells the GM of a book's file that could not be read and was set aside (`StoreNotices.setAside`), once, while a view,
 * a panel or Atlas's DM screen, shows the book: at once where one does, else as the GM opens it. A file set aside as
 * the book's PDF was looked at for something no view shows, as a watched folder adds a PDF at start, is told no sooner.
 */
export class SetAsideNotices {
  private readonly untold = new Map<string, { readonly pdf: DraftPdf; readonly parts: Set<SetAsidePart> }>();
  private shown: ShownBooks | null = null;

  constructor(private readonly tell: (pdf: DraftPdf, part: SetAsidePart) => void) {}

  readonly setAside = (pdf: DraftPdf, part: SetAsidePart): void => {
    const entry = this.untold.get(pdf.sha256) ?? { pdf, parts: new Set<SetAsidePart>() };
    entry.parts.add(part);
    this.untold.set(pdf.sha256, entry);
    if (this.shown?.shows(pdf.sha256)) this.told(pdf.sha256);
  };

  /** Follows where the books are shown; the returned function stops following. */
  follow(shown: ShownBooks): () => void {
    this.shown = shown;
    const stop = shown.onShown((sha256) => this.told(sha256));
    return () => {
      stop();
      if (this.shown === shown) this.shown = null;
    };
  }

  private told(sha256: string): void {
    const entry = this.untold.get(sha256);
    if (!entry) return;
    this.untold.delete(sha256);
    for (const part of entry.parts) this.tell(entry.pdf, part);
  }
}
