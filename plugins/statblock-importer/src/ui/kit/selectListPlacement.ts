import type React from 'react';
import { useLayoutEffect, useState } from 'react';

/** Room between a select's trigger and its list (`atlas-select-popover`), and between the list and the edge of what it can be seen in. */
const LIST_GAP = 4;
const VIEW_MARGIN = 8;

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Where a list opens: `up` above its trigger, from the trigger's end (`alignEnd`), no taller than `maxHeight`; `null` where it fits. */
export interface ListPlacement {
  readonly up: boolean;
  readonly alignEnd: boolean;
  readonly maxHeight: number | null;
}

const HANGING: ListPlacement = { up: false, alignEnd: false, maxHeight: null };

/**
 * Below the trigger, above it where below is too short and above is roomier, and no taller than the room there; from the
 * trigger's start, or from its end where it would pass the frame's. As Atlas places its own selects' lists. Pure.
 */
export function placeList(trigger: Box, list: { readonly width: number; readonly height: number }, frame: Box): ListPlacement {
  const below = frame.bottom - VIEW_MARGIN - trigger.bottom - LIST_GAP;
  const above = trigger.top - LIST_GAP - frame.top - VIEW_MARGIN;
  const up = list.height > below && above > below;
  const room = Math.max(0, Math.floor(up ? above : below));
  return { up, alignEnd: trigger.left + list.width > frame.right && trigger.right - list.width >= frame.left, maxHeight: list.height > room ? room : null };
}

/** The window an element is shown in, a popout's too. */
const windowOf = (element: HTMLElement): Window => element.ownerDocument.defaultView ?? window;

const meet = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });

/** What a list can be seen in: the window, cut by the layer it lies in, or by every ancestor of its trigger that clips. */
function frameOf(trigger: HTMLElement, layer: HTMLElement | null): Box {
  const win = windowOf(trigger);
  const window: Box = { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight };
  if (layer) return meet(window, layer.getBoundingClientRect());
  let frame = window;
  for (let node = trigger.parentElement; node !== null; node = node.parentElement) {
    const { overflowX, overflowY } = win.getComputedStyle(node);
    if ([overflowX, overflowY].some((value) => value !== '' && value !== 'visible')) frame = meet(frame, node.getBoundingClientRect());
  }
  return frame;
}

/** The place of the list as inline styles: in a layer by the trigger's box, which it is at least as wide as. */
function styleOf(trigger: Box, layer: Box | null, { up, alignEnd, maxHeight }: ListPlacement): React.CSSProperties {
  const cap = maxHeight === null ? {} : { maxHeight };
  if (!layer) return cap;
  return {
    ...cap,
    ...(alignEnd ? { left: 'auto', right: layer.right - trigger.right } : { left: trigger.left - layer.left, right: 'auto' }),
    ...(up ? { top: 'auto', bottom: layer.bottom - trigger.top + LIST_GAP } : { top: trigger.bottom - layer.top + LIST_GAP, bottom: 'auto' }),
    minWidth: trigger.right - trigger.left,
  };
}

/** Places an open select's list before it is painted, and in a layer again while anything scrolls or the window resizes. */
export function useListPlacement(open: boolean, trigger: React.RefObject<HTMLElement | null>, list: React.RefObject<HTMLElement | null>, layer: HTMLElement | null, count: number): ListPlacement & { readonly style: React.CSSProperties } {
  const [placed, setPlaced] = useState<ListPlacement & { readonly style: React.CSSProperties }>({ ...HANGING, style: {} });
  useLayoutEffect(() => {
    const [button, options] = [trigger.current, list.current];
    if (!open || !button || !options) {
      setPlaced({ ...HANGING, style: {} });
      return undefined;
    }
    // As it opens, before any placement capped it.
    const size = { width: options.offsetWidth, height: options.offsetHeight };
    const place = (): void => {
      const box = button.getBoundingClientRect();
      const placement = placeList(box, size, frameOf(button, layer));
      setPlaced({ ...placement, style: styleOf(box, layer?.getBoundingClientRect() ?? null, placement) });
    };
    place();
    if (!layer) return undefined;
    const scrolled = (event: Event): void => {
      if (!options.contains(event.target as Node | null)) place();
    };
    const win = windowOf(button);
    win.addEventListener('resize', place);
    win.addEventListener('scroll', scrolled, true);
    return () => {
      win.removeEventListener('resize', place);
      win.removeEventListener('scroll', scrolled, true);
    };
  }, [open, trigger, list, layer, count]);
  return placed;
}
