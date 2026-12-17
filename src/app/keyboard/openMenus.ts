/**
 * Menus that are in the page only while they are open, wherever they hang: Obsidian's (`Menu`) and Atlas's context menus
 * and dropdowns. `role="menu"` alone tells of no open menu: another plugin may give it to a list that always stands in
 * the page (the statblock importer's bookmarks did, in the layer Atlas lays over the view).
 */
const OPEN_MENUS = '.menu, .atlas-ctx-menu';

/** Whether a menu is open over `root`: Obsidian's or one of Atlas's anywhere in `doc`, or any menu inside `root` itself. */
export function isMenuOpenOver(doc: Document, root: Element | null): boolean {
  return doc.querySelector(OPEN_MENUS) !== null || (root?.querySelector('[role="menu"]') ?? null) !== null;
}
