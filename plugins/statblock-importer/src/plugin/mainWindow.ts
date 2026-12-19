/** The window the GM works in: the workspace's root's, never the one Obsidian counts active. */
let mainWindow: () => Window = () => window;

/** Where the workspace's root lies, from `find`; the returned function lets it go. */
export function followMainWindow(find: () => Window): () => void {
  mainWindow = find;
  return () => {
    if (mainWindow === find) mainWindow = () => window;
  };
}

/**
 * Runs `show` while Obsidian counts the GM's main window active. Obsidian shows a notice, and opens a modal, in the
 * window it counts active at that moment (`activeWindow`), which is Atlas's player window from the moment Atlas opens
 * or restores it until the GM's window takes the system's focus again: the players would read the importer's notices
 * and its prompts. What `show` makes lands in the GM's window; the active window is Obsidian's again after.
 */
export function inMainWindow<T>(show: () => T): T {
  // No window at all only where Obsidian is stood in for outside a browser.
  if (typeof window === 'undefined') return show();
  const main = mainWindow();
  const active = window.activeWindow;
  const activeDoc = window.activeDocument;
  window.activeWindow = main;
  window.activeDocument = main.document;
  try {
    return show();
  } finally {
    window.activeWindow = active;
    window.activeDocument = activeDoc;
  }
}
