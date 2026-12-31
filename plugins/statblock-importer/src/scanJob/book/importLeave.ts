import type { SavingState } from '../../extract/extractionState';

/** How an import ended. */
export type ImportOutcome =
  /** Everything was imported; `tokens`: Atlas's ids of the tokens made or changed, all of the book's where it had none to change. */
  | { readonly kind: 'imported'; readonly tokens: readonly string[] }
  /** The user closed Atlas's token creator without making a token. */
  | { readonly kind: 'declined' }
  /** Something could not be written, and the book says what. */
  | { readonly kind: 'failed'; readonly saving: SavingState }
  /** The book was closed for good, or the import waits for the user's answer in it. */
  | { readonly kind: 'stopped' };

/** Called as an import leaves the book for Atlas, with how it will end. */
export type LeaveListener = (outcome: Promise<ImportOutcome>) => void;

/**
 * One import's way out of the book: it leaves as Atlas's token creator opens, else once everything is imported. One that
 * fails or asks something before that stays, as the book is where the user reads it.
 */
export class ImportLeave {
  private settle: ((outcome: ImportOutcome) => void) | null = null;

  constructor(private readonly listeners: ReadonlySet<LeaveListener>) {}

  readonly leave = (): void => {
    if (this.settle) return;
    const outcome = new Promise<ImportOutcome>((resolve) => { this.settle = resolve; });
    for (const listener of [...this.listeners]) listener(outcome);
  };

  end(outcome: ImportOutcome): void {
    if (outcome.kind === 'imported') this.leave();
    this.settle?.(outcome);
  }
}
