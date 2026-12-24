import type { App } from 'obsidian';

/** How long after a note's last change it is read back, so a run of changes is read once. */
export const NOTE_SETTLE_MS = 500;

/** Calls `changed` a moment after the last change in the vault of a note `followed` names; the function handed back stops it. */
export function watchNotes(app: App, followed: (path: string) => boolean, changed: () => void, delayMs = NOTE_SETTLE_MS): () => void {
  let timer: number | null = null;
  const ref = app.vault.on('modify', (file) => {
    if (!followed(file.path)) return;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      changed();
    }, delayMs);
  });
  return () => {
    app.vault.offref(ref);
    if (timer !== null) window.clearTimeout(timer);
  };
}
