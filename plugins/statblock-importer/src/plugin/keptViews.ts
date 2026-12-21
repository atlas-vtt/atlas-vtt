import { freshView, type KeptView } from '../ui/panel/keptView';

/**
 * What each view of a book left for its next mount (`keptView.ts`), by the view's key, while the importer runs. The tool
 * that was on and the page pass only to the mount a view moves into, between a panel and a window of its own; a view
 * opened at a place starts on its page.
 */
export class KeptViews {
  private readonly kept = new Map<string, KeptView>();
  private readonly moving = new Set<string>();
  private readonly starting = new Set<string>();

  /** The book moves: the view it comes to next keeps the tool that was on. */
  moved(sha256: string): void {
    this.moving.add(sha256);
  }

  /** The view's next mount starts on `page`: a new view opened at a place. */
  startAt(key: string, page: number): void {
    const kept = this.kept.get(key) ?? freshView();
    this.kept.set(key, kept);
    kept.page = page;
    this.starting.add(key);
  }

  /** Drops what a closed further view left behind, so a new view in its slot starts fresh. */
  forget(key: string): void {
    this.kept.delete(key);
    this.moving.delete(key);
    this.starting.delete(key);
  }

  /** The page the view shows now, as its shell writes it; `null` before it shows one. */
  pageOf(key: string): number | null {
    return this.kept.get(key)?.page ?? null;
  }

  /** What the view's next mount starts from. */
  next(key: string): KeptView {
    const kept = this.kept.get(key) ?? freshView();
    this.kept.set(key, kept);
    if (!this.moving.delete(key)) {
      kept.tool = null;
      if (!this.starting.delete(key)) kept.page = null;
    }
    return kept;
  }
}
