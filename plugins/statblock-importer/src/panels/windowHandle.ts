import type { PanelHandle } from './LayerPanel';

/** A window's side of its page: the handle a page is given, and what the window tells the page. */
export interface WindowHandle {
  readonly handle: PanelHandle;
  /** The window starts to go: the page hears it once. */
  readonly closing: () => void;
  /** Whether the page holds its window now (`PanelHandle.hold`). */
  readonly held: () => boolean;
}

/**
 * The handle of a page shown in a window of its own (`BookWindows`): it shows over the whole window as a full panel does
 * over the view, and has no stash, no other mode, no shape and no room to widen into. `close` closes the window; `show`
 * brings it to the front; `frame` is the window's element around the page and its buttons. `holding` hears each change of
 * whether the page holds it.
 */
export function windowHandle(frame: HTMLElement, close: () => void, show: () => void, holding: (held: boolean) => void): WindowHandle {
  const closingListeners = new Set<() => void>();
  let holds = 0;
  let closed = false;
  const handle: PanelHandle = Object.freeze({
    close: () => { if (!closed) close(); },
    show: () => { if (!closed) show(); },
    stash: () => undefined,
    setMode: () => undefined,
    place: 'full' as const,
    onPlace: () => () => undefined,
    modal: false,
    onModal: () => () => undefined,
    onClosing: (listener: () => void): (() => void) => {
      closingListeners.add(listener);
      return () => { closingListeners.delete(listener); };
    },
    setLabel: () => undefined,
    setCover: () => undefined,
    frame,
    hold: (): (() => void) => {
      if (++holds === 1) holding(true);
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        if (--holds === 0) holding(false);
      };
    },
    setShape: () => undefined,
    widen: () => false,
    canWiden: () => false,
  });
  return {
    handle,
    closing: () => {
      if (closed) return;
      closed = true;
      for (const listener of [...closingListeners]) listener();
    },
    held: () => holds > 0,
  };
}
