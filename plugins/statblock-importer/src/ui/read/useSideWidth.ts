import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore, type RefObject } from 'react';
import type { ImporterSettings } from '../../plugin/importerSettings';
import { clampSideWidth, maxSideWidth, SIDE_WIDTH, SIDE_WIDTH_PROPERTY, sideWidthHost } from './sideWidth';

const NOOP_SUBSCRIBE = (): (() => void) => () => undefined;

export interface SideWidthControl {
  /** The persisted width chosen by the user. */
  readonly stored: number;
  /** The clamped width currently shown for the reader's available space. */
  readonly shown: number;
  /** The upper bound for the reader's current width and layout mode. */
  readonly max: number;
  readonly overlay: boolean;
  readonly endDocked: boolean;
  /** Returns the element carrying `SIDE_WIDTH_PROPERTY` for live drag measurements and writes. */
  readonly host: () => HTMLElement | null;
  /** Writes a live width straight to the host without triggering a React render per pointer move. */
  readonly apply: (width: number) => void;
  /** Persists a new width after drag end or keyboard adjustment. */
  readonly commit: (width: number) => void;
  /** Resets the sidebar width to its default. */
  readonly reset: () => void;
}

/**
 * Tracks and applies the reader's left sidebar width, clamping it automatically when the reader resizes narrower and
 * restoring the user's chosen width once room returns. Uses the element's own window so pop-out windows work alike.
 */
export function useSideWidth(
  root: RefObject<HTMLElement | null>,
  overlay: boolean,
  endDocked: boolean,
  settings: ImporterSettings | undefined,
): SideWidthControl {
  const subscribe = typeof settings?.subscribe === 'function' ? settings.subscribe : NOOP_SUBSCRIBE;
  const fromSettings = useSyncExternalStore(
    subscribe,
    () => (typeof settings?.getSnapshot === 'function' ? settings.getSnapshot().sideWidth : SIDE_WIDTH.default),
  );
  // Fallback state for standalone views or tests whose panel passes a settings stand-in without `setSideWidth`.
  const hasStore = typeof settings?.setSideWidth === 'function';
  const [local, setLocal] = useState<number>(SIDE_WIDTH.default);
  const stored = hasStore ? fromSettings : local;
  const [room, setRoom] = useState(0);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    const host = sideWidthHost(element);
    const read = (): void => {
      const next = host.clientWidth;
      setRoom((previous) => (previous === next ? previous : next));
    };
    read();
    const view = element.ownerDocument.defaultView;
    const observer = view && typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(read) : null;
    observer?.observe(host);
    return () => observer?.disconnect();
  }, [root]);

  const max = maxSideWidth(room, overlay, endDocked);
  const shown = clampSideWidth(stored, room, overlay, endDocked);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    const host = sideWidthHost(element);
    host.style.setProperty(SIDE_WIDTH_PROPERTY, `${shown}px`);
    return () => {
      host.style.removeProperty(SIDE_WIDTH_PROPERTY);
    };
  }, [root, shown]);

  const host = useCallback((): HTMLElement | null => (root.current ? sideWidthHost(root.current) : null), [root]);
  const apply = useCallback((width: number): void => {
    host()?.style.setProperty(SIDE_WIDTH_PROPERTY, `${width}px`);
  }, [host]);
  const commit = useCallback((width: number): void => {
    const clamped = Math.round(Math.max(SIDE_WIDTH.min, Math.min(SIDE_WIDTH.max, width)));
    if (hasStore) settings.setSideWidth(clamped);
    else setLocal(clamped);
  }, [hasStore, settings]);
  const reset = useCallback((): void => {
    const currentRoom = host()?.clientWidth ?? room;
    apply(clampSideWidth(SIDE_WIDTH.default, currentRoom, overlay, endDocked));
    commit(SIDE_WIDTH.default);
  }, [host, room, overlay, endDocked, apply, commit]);

  return useMemo(
    () => ({ stored, shown, max, overlay, endDocked, host, apply, commit, reset }),
    [stored, shown, max, overlay, endDocked, host, apply, commit, reset],
  );
}
