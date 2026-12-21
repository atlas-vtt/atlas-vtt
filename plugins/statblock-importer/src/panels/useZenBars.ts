import { useEffect, useState, type RefObject } from 'react';
import { BAR_ATTRIBUTE, barsAt, REST_MS, reachOf, shownMark, type BarBox } from './zenBars';

/** Where typing goes: a bar holding the focus in one stays. */
const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
/** What a bar has open stays with it: a popover or a menu of its own, or anything its page marks as held. */
const OPEN = '[data-atlas-panel-hold], [aria-haspopup][aria-expanded="true"]';
/** A tap on these does what they do and leaves the bars as they are. */
const CONTROL = `[${BAR_ATTRIBUTE}], a, button, input, select, textarea, [role="button"], [role="link"], [contenteditable]:not([contenteditable="false"])`;
/** How far a touch may travel and still be a tap. */
const TAP_SLOP_PX = 10;

/**
 * Which of its page's bars (`BAR_ATTRIBUTE`) a floating panel in Zen mode (`zen`) shows: null outside Zen mode, else
 * the bars' names as `shownMark` writes them. A bar shows while the pointer (mouse or pen) is over it, or over its reach
 * past the panel's edge until the pointer rests there, and while it is in use: a field or the keyboard's focus in it,
 * something of it open (`OPEN`, or an Obsidian menu opened from it), or a press that began while it showed. A bar that
 * comes while the pointer is elsewhere shows until the pointer comes over it or rests. The pointer is found by where it
 * is, not by `:hover`, as a hidden bar takes no pointer. A tap on the page shows them all or hides them, as touch has
 * no hover; a window without hover starts with them shown.
 */
export function useZenBars(frame: RefObject<HTMLElement | null>, zen: boolean): string | null {
  const [shown, setShown] = useState<string | null>(null);

  useEffect(() => {
    const element = frame.current;
    const doc = element?.ownerDocument;
    const win = doc?.defaultView;
    if (!element || !doc || !win || !zen) return undefined;
    const bars = (): HTMLElement[] => [...element.querySelectorAll<HTMLElement>(`[${BAR_ATTRIBUTE}]`)];
    const nameOf = (bar: Element): string => bar.getAttribute(BAR_ATTRIBUTE) ?? '';
    // Until the pointer first moves, the bars it is over are the ones the browser says it hovers.
    let hovered = bars().filter((bar) => bar.matches(':hover')).map(nameOf);
    let point: { x: number; y: number } | null = null;
    let resting = false;
    let tapped = win.matchMedia('(hover: none)').matches;
    let kept: string[] | null = null;
    let menuFrom: string | null = null;
    // The bars there at the last look, to tell one that comes, as the side panel opened from the reader's bar.
    let present: Set<string> | null = null;
    const fresh = new Set<string>();
    let tap: { x: number; y: number } | null = null;
    let last = '';
    let frameId = 0;
    let restTimer = 0;
    let live = true;

    const pointed = (): string[] => {
      if (!point) return hovered;
      const box = element.getBoundingClientRect();
      const reach = reachOf(box, box);
      if (point.x < reach.left || point.x >= reach.right || point.y < reach.top || point.y >= reach.bottom) return [];
      // Under another panel the pointer is that panel's.
      const over = doc.elementFromPoint(point.x, point.y)?.closest('.asi-panel');
      if (over && over !== element) return [];
      const boxes: BarBox[] = bars().map((bar) => {
        const { left, top, right, bottom } = bar.getBoundingClientRect();
        return { name: nameOf(bar), left, top, right, bottom };
      });
      return barsAt(point.x, point.y, box, boxes, resting);
    };
    const inUse = (bar: HTMLElement): boolean => {
      const active = doc.activeElement;
      if (active && bar.contains(active) && (active.matches(EDITABLE) || active.matches(':focus-visible'))) return true;
      return bar.querySelector(OPEN) !== null || (menuFrom === nameOf(bar) && doc.body.querySelector(':scope > .menu') !== null);
    };
    const settle = (): void => {
      frameId = 0;
      if (!live) return;
      const all = bars();
      const now = new Set(all.map(nameOf));
      for (const name of now) if (present && !present.has(name)) fresh.add(name);
      for (const name of fresh) if (!now.has(name)) fresh.delete(name);
      present = now;
      const names = tapped ? [...now] : kept ?? pointed();
      for (const name of names) fresh.delete(name);
      const mark = shownMark([...names, ...fresh, ...all.filter(inUse).map(nameOf)]);
      last = mark;
      setShown(mark);
    };
    const schedule = (): void => {
      if (live && !frameId) frameId = win.requestAnimationFrame(settle);
    };
    const barOf = (target: EventTarget | null): string | null => {
      const bar = target instanceof win.Element ? target.closest(`[${BAR_ATTRIBUTE}]`) : null;
      return bar && element.contains(bar) ? nameOf(bar) : null;
    };

    const move = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      point = { x: event.clientX, y: event.clientY };
      tapped = false;
      resting = false;
      win.clearTimeout(restTimer);
      restTimer = win.setTimeout(() => {
        resting = true;
        fresh.clear();
        schedule();
      }, REST_MS);
      schedule();
    };
    const press = (event: PointerEvent): void => {
      menuFrom = barOf(event.target);
      if (event.pointerType === 'touch') {
        tap = { x: event.clientX, y: event.clientY };
        return;
      }
      move(event);
      kept = [...(last ? last.split(' ') : []), ...pointed()];
    };
    const release = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') {
        const target = event.target instanceof win.Element ? event.target : null;
        const still = tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= TAP_SLOP_PX;
        tap = null;
        if (event.type !== 'pointerup' || !still || !target || !element.contains(target) || target.closest(CONTROL)) return;
        tapped = !tapped;
      }
      kept = null;
      schedule();
    };
    const away = (event: PointerEvent): void => {
      if (event.relatedTarget !== null || event.pointerType === 'touch') return;
      point = null;
      hovered = [];
      schedule();
    };
    const menu = (event: MouseEvent): void => {
      menuFrom = barOf(event.target);
    };
    // Focus moves after `focusout`, and a popover opens after the click: read them once they have.
    const later = (): void => { win.setTimeout(schedule, 0); };

    const onWindow: [string, EventListener][] = [
      ['pointermove', move as EventListener], ['pointerdown', press as EventListener], ['pointerup', release as EventListener],
      ['pointercancel', release as EventListener], ['contextmenu', menu as EventListener], ['click', later], ['keydown', later], ['keyup', later],
    ];
    for (const [type, listener] of onWindow) win.addEventListener(type, listener, { capture: true, passive: true });
    doc.addEventListener('pointerout', away as EventListener);
    element.addEventListener('focusin', later);
    element.addEventListener('focusout', later);
    settle();
    return () => {
      live = false;
      win.cancelAnimationFrame(frameId);
      win.clearTimeout(restTimer);
      setShown(null);
      for (const [type, listener] of onWindow) win.removeEventListener(type, listener, { capture: true });
      doc.removeEventListener('pointerout', away as EventListener);
      element.removeEventListener('focusin', later);
      element.removeEventListener('focusout', later);
    };
  }, [frame, zen]);

  return zen ? shown : null;
}
