import { useEffect, useState, type RefObject } from 'react';

/** How long the pointer stays away before the chrome hides, so passing over the panel's edge never flickers it. */
export const IDLE_DELAY_MS = 500;

/** Where typing goes: the chrome stays while focus is in one, even with the pointer away. */
const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * Whether a floating panel in Zen mode (`zen`), which shows its pages alone at rest, rests: the pointer (mouse or
 * pen) is not over it, no press that began in it is held (a move, a resize, a selection), and focus is not in a field
 * inside it. Outside Zen mode a panel keeps its bars whether the pointer is over it or not. It wakes at once on the pointer's return and
 * rests only `IDLE_DELAY_MS` after it left. A touch shows it and leaves no hover to lose, so touch alone never idles it; a
 * window with no hover at all starts shown.
 */
export function usePanelIdle(frame: RefObject<HTMLElement | null>, zen: boolean): boolean {
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    const element = frame.current;
    if (!element || !zen) return undefined;
    const win = element.ownerDocument.defaultView;
    if (!win) return undefined;
    let hovered = element.matches(':hover') || win.matchMedia('(hover: none)').matches;
    let pressed = false;
    let timer = 0;
    let live = true;

    const typing = (): boolean => {
      const active = element.ownerDocument.activeElement;
      return !!active && element.contains(active) && active.matches(EDITABLE);
    };
    const resting = (): boolean => !hovered && !pressed && !typing();
    const settle = (): void => {
      if (!live) return;
      if (!resting()) {
        win.clearTimeout(timer);
        timer = 0;
        setIdle(false);
      } else if (!timer) {
        timer = win.setTimeout(() => {
          timer = 0;
          if (resting()) setIdle(true);
        }, IDLE_DELAY_MS);
      }
    };

    const enter = (): void => {
      hovered = true;
      settle();
    };
    const leave = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      hovered = false;
      settle();
    };
    const press = (event: PointerEvent): void => {
      hovered = true;
      pressed = event.pointerType !== 'touch';
      settle();
    };
    const release = (): void => {
      if (!pressed) return;
      pressed = false;
      settle();
    };
    // Focus moves after `focusout`: read where it went once it has.
    const refocus = (): void => { win.setTimeout(settle, 0); };

    element.addEventListener('pointerenter', enter);
    element.addEventListener('pointerleave', leave);
    element.addEventListener('pointerdown', press);
    element.addEventListener('focusin', settle);
    element.addEventListener('focusout', refocus);
    win.addEventListener('pointerup', release);
    win.addEventListener('pointercancel', release);
    settle();
    return () => {
      live = false;
      win.clearTimeout(timer);
      setIdle(false);
      element.removeEventListener('pointerenter', enter);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('pointerdown', press);
      element.removeEventListener('focusin', settle);
      element.removeEventListener('focusout', refocus);
      win.removeEventListener('pointerup', release);
      win.removeEventListener('pointercancel', release);
    };
  }, [frame, zen]);

  return idle;
}
