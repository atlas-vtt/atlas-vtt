/**
 * Gives the focus back to the pages of the book `from` stands in, where the arrow keys and Space turn them: for a
 * control that is done with the keyboard (a name typed and kept), so the next key is the book's again.
 */
export function focusPages(from: Element): void {
  from.closest('.asi-scan')?.querySelector<HTMLElement>('.asi-book-spread')?.focus({ preventScroll: true });
}
