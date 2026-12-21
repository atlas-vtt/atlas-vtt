/** Where a view of a book can have a window of its own instead of a panel (`BookWindows`), by the view's key. */
export interface BookWindowsLink {
  available(): boolean;
  has(sha256: string): boolean;
  open(sha256: string): void;
  focus(sha256: string): void;
  close(sha256: string): void;
  release(): void;
}
