/** What Atlas marks its player window's body with, the players' screen, by which Atlas aims its own notices the same way. */
const PLAYER_WINDOW_CLASS = 'atlas-player-window';

/** The window the GM works in: the workspace's root's, or a book's own window they work in, never the player window. */
let mainWindow: () => Window = () => window;

/** Where the GM works, from `find`; the returned function lets it go. */
export function followMainWindow(find: () => Window): () => void {
  mainWindow = find;
  return () => {
    if (mainWindow === find) mainWindow = () => window;
  };
}

/**
 * Runs `show` while Obsidian counts the GM's main window active, where it counts Atlas's player window active. Obsidian
 * shows a notice, and opens a modal, in the window it counts active at that moment (`activeWindow`), which is the player
 * window from the moment Atlas opens or restores it until the GM's window takes the system's focus again: the players
 * would read the importer's notices and its prompts. What `show` makes lands in the GM's window, as Atlas's notices do
 * by the same mark; the active window is Obsidian's again after. Another window of the GM's, a note's, keeps it.
 */
export function inMainWindow<T>(show: () => T): T {
  // No window at all only where Obsidian is stood in for outside a browser.
  if (typeof window === 'undefined' || !window.activeDocument?.body.classList.contains(PLAYER_WINDOW_CLASS)) return show();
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
