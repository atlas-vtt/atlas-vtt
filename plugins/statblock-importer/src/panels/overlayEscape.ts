import type { App } from 'obsidian';
import { handledByAnotherControl } from '../ui/common/primitives';

/** Whether the tab that holds `element` is the active one; an element in no tab counts while focus is in it. */
export function inActiveTab(element: Element): boolean {
  const leaf = element.closest('.workspace-leaf');
  if (leaf) return leaf.classList.contains('mod-active');
  const active = element.ownerDocument.activeElement;
  return active !== null && element.contains(active);
}

/**
 * Escape closes a panel when nothing over it or in it took the key. Obsidian's keymap, on the window's capture, asks its
 * key layers first: a menu, a modal, a suggestion list, or the scope the book pushes while focus is in it keeps the key
 * there, and a menu closes without preventing the key's default, so it can only be told apart there. A key none of them
 * took falls through to the root scope, which marks it. A control of the page (a dialog, a field putting its text back)
 * prevents its default on the way to the document. So a marked Escape that reaches the document unprevented, pressed in
 * the layer's tab, is offered to `take`, which answers whether it closed something with it.
 */
export function closeOnEscape(app: App, layer: HTMLElement, take: (target: Node) => boolean): () => void {
  const fellThrough = new WeakSet<KeyboardEvent>();
  // Returns nothing, so Obsidian lets the key go on to the page.
  const mark = app.scope.register([], 'Escape', (event) => {
    fellThrough.add(event);
  });
  const doc = layer.ownerDocument;
  // The tab the layer lies over: a key pressed anywhere in it, or on the body, may close a full panel.
  const region = (): Element | null => layer.closest('.workspace-leaf') ?? layer.parentElement;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!fellThrough.has(event) || handledByAnotherControl(event) || !inActiveTab(layer)) return;
    // The layer's own window's `Node`: a popout's elements are none of the main window's.
    const target = doc.defaultView && event.target instanceof doc.defaultView.Node ? event.target : null;
    if (!target || (target !== doc.body && !region()?.contains(target))) return;
    if (take(target)) event.preventDefault();
  };
  doc.addEventListener('keydown', onKeyDown);
  return () => {
    app.scope.unregister(mark);
    doc.removeEventListener('keydown', onKeyDown);
  };
}
