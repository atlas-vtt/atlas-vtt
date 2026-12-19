import { useEffect, type RefObject } from 'react';

/** The reader's pages, which take the focus a control of the reader lets fall. */
const PAGES = '.asi-book-spread';

/** Read by shape: an element of a popout window is no `Element` of this window. */
function elementOf(target: EventTarget | null): Element | null {
  return target !== null && typeof Reflect.get(target, 'closest') === 'function' ? (target as Element) : null;
}

/** Whether the focus can no longer be on `element`: it left the page, was disabled or hidden. */
function lost(element: Element): boolean {
  return !element.isConnected || element.matches(':disabled') || element.closest('[hidden], [inert]') !== null;
}

/**
 * Keeps the focus in the reader when a control of it that had the focus goes, as a search, a popover, a name being typed
 * or the side panel closes, or a button is disabled: the focus would fall to the document's body, where neither the
 * panel's keys nor those Atlas's DM screen hears in its box reach the book, and it goes to the book's pages instead. A
 * focus the user moved elsewhere stays there.
 */
export function useFocusKept(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    const doc = element.ownerDocument;
    let last: Element | null = null;
    const onFocusIn = (event: FocusEvent): void => {
      last = elementOf(event.target);
    };
    const keep = (): void => {
      const active = doc.activeElement;
      if (!last || (active !== null && active !== doc.body) || !lost(last)) return;
      last = null;
      element.querySelector<HTMLElement>(PAGES)?.focus({ preventScroll: true });
    };
    const watch = new MutationObserver(keep);
    watch.observe(element, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'inert'] });
    element.addEventListener('focusin', onFocusIn);
    return () => {
      watch.disconnect();
      element.removeEventListener('focusin', onFocusIn);
    };
  }, [root]);
}
