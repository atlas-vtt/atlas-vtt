import type { App, Scope } from 'obsidian';

/** Read by shape: a node of a popout window is no `Node` of this window. */
function isNode(target: EventTarget | null): target is Node {
  return target !== null && typeof Reflect.get(target, 'nodeType') === 'number';
}

/** A scope pushed while focus is in its host. */
export interface FocusedScope {
  /** Pops the scope until focus comes back into the host: the host was hidden, and focus fell from it to the body. */
  readonly leave: () => void;
  /** Pops the scope for good. */
  readonly stop: () => void;
}

/**
 * Pushes `scope` while focus is in `host`, as Obsidian pushes a view's scope while its tab has focus: its keys win over
 * Obsidian's hotkeys there, and nowhere else. Focus moving to an element outside pops it; focus falling to the body (a
 * press on nothing, a menu closing) leaves it, but for a host hidden with focus in it (`leave`).
 */
export function scopeWhileFocused(app: App, host: HTMLElement, scope: Scope): FocusedScope {
  let pushed = false;
  const follow = (inside: boolean): void => {
    if (inside === pushed) return;
    pushed = inside;
    if (inside) app.keymap.pushScope(scope);
    else app.keymap.popScope(scope);
  };
  const doc = host.ownerDocument;
  const onFocusIn = (event: FocusEvent): void => follow(isNode(event.target) && host.contains(event.target));
  doc.addEventListener('focusin', onFocusIn, true);
  follow(host.contains(doc.activeElement));
  return {
    leave: () => follow(false),
    stop: () => {
      doc.removeEventListener('focusin', onFocusIn, true);
      follow(false);
    },
  };
}
