import { isElementShown } from '../platform/elementShown';

/**
 * Menus that are in the page only while they are open: Obsidian's (`Menu`), a child of the body until it closes, and
 * Atlas's context menus and dropdowns. The class `menu` elsewhere tells of no open menu: a note or another plugin may
 * use it, shown or hidden. Nor does `role="menu"` alone: another plugin may give it to a list that always stands in
 * the page (the statblock importer's bookmarks did, in the layer Atlas lays over the view).
 */
export const OPEN_MENUS = 'body > .menu, .atlas-ctx-menu';

/** An exiting overlay can stay mounted alongside its replacement until its animation finishes. */
export function hasOpenOverlay(root: ParentNode, selector: string): boolean {
  return Array.from(root.querySelectorAll(selector)).some((layer) =>
    !layer.closest('[hidden], [inert], .atlas-panel-leaving, .atlas-ctx-menu[data-state="closed"]')
    && isElementShown(layer) && layer.win.getComputedStyle(layer).visibility === 'visible');
}

/** Whether a menu is open over `root`: Obsidian's or one of Atlas's anywhere in `doc`, or any menu inside `root` itself. */
export function isMenuOpenOver(doc: Document, root: Element | null): boolean {
  return hasOpenOverlay(doc, OPEN_MENUS) || (root !== null && hasOpenOverlay(root, '[role="menu"]'));
}
