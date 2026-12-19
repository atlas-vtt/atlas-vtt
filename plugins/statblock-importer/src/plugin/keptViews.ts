import { freshView, type KeptView } from '../ui/panel/keptView';

/**
 * What each book's last view left for the next (`keptView.ts`), while the importer runs. The tool that was on passes
 * only to the view a book moves into, between a panel and a window of its own.
 */
export class KeptViews {
  private readonly kept = new Map<string, KeptView>();
  private readonly moving = new Set<string>();

  /** The book moves: the view it comes to next keeps the tool that was on. */
  moved(sha256: string): void {
    this.moving.add(sha256);
  }

  /** What the book's next view starts from. */
  next(sha256: string): KeptView {
    const kept = this.kept.get(sha256) ?? freshView();
    this.kept.set(sha256, kept);
    if (!this.moving.delete(sha256)) kept.tool = null;
    return kept;
  }
}
