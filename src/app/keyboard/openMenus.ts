/**
 * Menus that are in the page only while they are open: Obsidian's (`Menu`), a child of the body until it closes, and
 * Atlas's context menus and dropdowns. The class `menu` elsewhere tells of no open menu: a note or another plugin may
 * use it, shown or hidden. Nor does `role="menu"` alone: another plugin may give it to a list that always stands in
 * the page (the statblock importer's bookmarks did, in the layer Atlas lays over the view).
 */
const OPEN_MENUS = 'body > .menu, .atlas-ctx-menu';

/** Whether a menu is open over `root`: Obsidian's or one of Atlas's anywhere in `doc`, or any menu inside `root` itself. */
export function isMenuOpenOver(doc: Document, root: Element | null): boolean {
  return doc.querySelector(OPEN_MENUS) !== null || (root?.querySelector('[role="menu"]') ?? null) !== null;
}
