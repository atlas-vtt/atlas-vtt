/**
 * Gives the focus back to the pages of the reader `from` stands in (in a panel or a box of Atlas's DM screen), else of
 * its book, where the arrow keys and Space turn them: for a control that is done with the keyboard (a name typed and
 * kept, a search let go), so the next key is the book's again.
 */
export function focusPages(from: Element): void {
  (from.closest('.asi-reader') ?? from.closest('.asi-scan'))?.querySelector<HTMLElement>('.asi-book-spread')?.focus({ preventScroll: true });
}
