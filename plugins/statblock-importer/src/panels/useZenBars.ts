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
    let cachedBars: HTMLElement[] = [];
    let panelBox: BarBox | null = null;
    let panelReach: BarBox | null = null;
    let barBoxes: BarBox[] = [];
    let barsDirty = true;
    let geoDirty = true;
    let holdDirty = false;
    let settledOnce = false;
    let lastPointed: string[] = [];

    const nameOf = (bar: Element): string => bar.getAttribute(BAR_ATTRIBUTE) ?? '';
    const hasBarNode = (node: Node): boolean => node.instanceOf(win.Element) && (node.hasAttribute(BAR_ATTRIBUTE) || node.querySelector(`[${BAR_ATTRIBUTE}]`) !== null);

    let resizeObserver: ResizeObserver | null = null;
    const observeGeometry = (barsNow: readonly HTMLElement[]): void => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      resizeObserver.observe(element);
      const layer = element.closest('.asi-panels');
      if (layer) resizeObserver.observe(layer);
      for (const bar of barsNow) resizeObserver.observe(bar);
    };
    const markGeoDirty = (): void => { geoDirty = true; };
    if (typeof win.ResizeObserver === 'function') {
      resizeObserver = new win.ResizeObserver(markGeoDirty);
    }

    const readBars = (): HTMLElement[] => {
      if (!barsDirty) return cachedBars;
      cachedBars = [...element.querySelectorAll<HTMLElement>(`[${BAR_ATTRIBUTE}]`)];
      barsDirty = false;
      geoDirty = true;
      observeGeometry(cachedBars);
      return cachedBars;
    };
    const ensureGeometry = (barsNow: readonly HTMLElement[]): boolean => {
      if (!geoDirty && panelBox && panelReach) return true;
      const box = element.getBoundingClientRect();
      panelBox = { name: '', left: box.left, top: box.top, right: box.right, bottom: box.bottom };
      const reach = reachOf(panelBox, panelBox);
      panelReach = { name: '', left: reach.left, top: reach.top, right: reach.right, bottom: reach.bottom };
      barBoxes = barsNow.map((bar) => {
        const rect = bar.getBoundingClientRect();
        return { name: nameOf(bar), left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      });
      const animating = element.hasAttribute('data-flying') || (typeof element.getAnimations === 'function' && element.getAnimations().length > 0);
      if (!animating) geoDirty = false;
      return true;
    };

    const handleFrameMutations = (records: readonly MutationRecord[]): void => {
      if (records.length > 0) geoDirty = true;
    };
    const handleTreeMutations = (records: readonly MutationRecord[]): void => {
      let scheduleSoon = false;
      for (const record of records) {
        if (record.type === 'childList') {
          if ([...record.addedNodes].some(hasBarNode) || [...record.removedNodes].some(hasBarNode)) {
            barsDirty = true;
            geoDirty = true;
          }
        } else if (record.attributeName === BAR_ATTRIBUTE) {
          barsDirty = true;
          geoDirty = true;
        } else if (record.attributeName === 'data-atlas-panel-hold' || record.attributeName === 'aria-expanded') {
          holdDirty = true;
          scheduleSoon = true;
        }
      }
      if (scheduleSoon) schedule();
    };
    const frameObserver = typeof win.MutationObserver === 'function' ? new win.MutationObserver(handleFrameMutations) : null;
    frameObserver?.observe(element, {
      subtree: false,
      attributes: true,
      attributeFilter: ['style', 'class', 'data-flying', 'data-place'],
    });
    const treeObserver = typeof win.MutationObserver === 'function' ? new win.MutationObserver(handleTreeMutations) : null;
    treeObserver?.observe(element, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [BAR_ATTRIBUTE, 'data-atlas-panel-hold', 'aria-expanded'],
    });
    const drainMutations = (): void => {
      const pendingFrame = frameObserver?.takeRecords();
      if (pendingFrame && pendingFrame.length > 0) handleFrameMutations(pendingFrame);
      const pendingTree = treeObserver?.takeRecords();
      if (pendingTree && pendingTree.length > 0) handleTreeMutations(pendingTree);
    };

    // Until the pointer first moves, the bars it is over are the ones the browser says it hovers.
    let hovered = readBars().filter((bar) => bar.matches(':hover')).map(nameOf);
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

    const pointed = (barsNow: readonly HTMLElement[]): string[] => {
      if (!point) return hovered;
      ensureGeometry(barsNow);
      if (!panelBox || !panelReach) return [];
      if (point.x < panelReach.left || point.x >= panelReach.right || point.y < panelReach.top || point.y >= panelReach.bottom) return [];
      const matched = barsAt(point.x, point.y, panelBox, barBoxes, resting);
      if (matched.length === 0) return [];
      // Under another panel the pointer is that panel's; hit-test only once a bar box or its reach matches.
      const over = doc.elementFromPoint(point.x, point.y)?.closest('.asi-panel');
      if (over && over !== element) return [];
      return matched;
    };
    const inUse = (bar: HTMLElement): boolean => {
      const active = doc.activeElement;
      if (active && bar.contains(active) && (active.matches(EDITABLE) || active.matches(':focus-visible'))) return true;
      return bar.querySelector(OPEN) !== null || (menuFrom === nameOf(bar) && doc.body.querySelector(':scope > .menu') !== null);
    };
    const armRest = (): void => {
      win.clearTimeout(restTimer);
      restTimer = win.setTimeout(() => {
        restTimer = 0;
        resting = true;
        fresh.clear();
        schedule();
      }, REST_MS);
    };
    const settle = (): void => {
      frameId = 0;
      if (!live) return;
      drainMutations();
      holdDirty = false;
      const all = readBars();
      const now = new Set(all.map(nameOf));
      for (const name of now) if (present && !present.has(name)) fresh.add(name);
      for (const name of fresh) if (!now.has(name)) fresh.delete(name);
      present = now;
      const hit = tapped ? [...now] : kept ?? pointed(all);
      lastPointed = tapped || kept ? [] : hit;
      for (const name of hit) fresh.delete(name);
      if ((fresh.size > 0 || lastPointed.length > 0) && !resting && !restTimer) armRest();
      const mark = shownMark([...hit, ...fresh, ...all.filter(inUse).map(nameOf)]);
      if (!settledOnce || mark !== last) {
        settledOnce = true;
        last = mark;
        setShown(mark);
      }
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
      const x = event.clientX;
      const y = event.clientY;
      point = { x, y };
      tapped = false;
      resting = false;
      drainMutations();
      // While a press holds the shown bars (e.g. panel drag/resize), skip per-frame bar evaluation until release.
      if (kept !== null && !barsDirty && !holdDirty) return;
      // Fast path when geometry is fresh and nothing is shown by pointer hover: check cached boxes in JS without layout reads or rAF.
      if (!barsDirty && !geoDirty && !holdDirty && kept === null && fresh.size === 0 && lastPointed.length === 0 && panelBox && panelReach) {
        const outside = x < panelReach.left || x >= panelReach.right || y < panelReach.top || y >= panelReach.bottom;
        if (outside || barsAt(x, y, panelBox, barBoxes, false).length === 0) return;
      }
      armRest();
      schedule();
    };
    const press = (event: PointerEvent): void => {
      menuFrom = barOf(event.target);
      if (event.pointerType === 'touch') {
        tap = { x: event.clientX, y: event.clientY };
        return;
      }
      point = { x: event.clientX, y: event.clientY };
      tapped = false;
      resting = false;
      drainMutations();
      kept = [...(last ? last.split(' ') : []), ...pointed(readBars())];
      armRest();
      schedule();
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
    win.addEventListener('resize', markGeoDirty, { passive: true });
    doc.addEventListener('pointerout', away as EventListener);
    element.addEventListener('pointerenter', markGeoDirty, { passive: true });
    element.addEventListener('focusin', later);
    element.addEventListener('focusout', later);
    settle();
    return () => {
      live = false;
      win.cancelAnimationFrame(frameId);
      win.clearTimeout(restTimer);
      frameObserver?.disconnect();
      treeObserver?.disconnect();
      resizeObserver?.disconnect();
      setShown(null);
      for (const [type, listener] of onWindow) win.removeEventListener(type, listener, { capture: true });
      win.removeEventListener('resize', markGeoDirty);
      doc.removeEventListener('pointerout', away as EventListener);
      element.removeEventListener('pointerenter', markGeoDirty);
      element.removeEventListener('focusin', later);
      element.removeEventListener('focusout', later);
    };
  }, [frame, zen]);

  return zen ? shown : null;
}
