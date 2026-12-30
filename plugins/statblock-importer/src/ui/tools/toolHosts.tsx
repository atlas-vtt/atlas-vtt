import React, { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { SpreadMover } from '../read/useSpreadZoom';

/**
 * Where a tool on the reader's pages draws: an element on each page in view, over its text, one over the spread, and
 * one in the reader's bar beside the tools' buttons.
 * The pages own these elements and the tool renders into them (`createPortal`), so the tool keeps its own state and
 * context while the pages stay as they are when it comes and goes.
 */
export interface HostsShown {
  readonly pages: ReadonlyMap<number, HTMLElement>;
  readonly spread: HTMLElement | null;
  /** Element inside `.asi-book-spread__layer` covering both pages together (scales and pans with the spread). */
  readonly spreadLayer: HTMLElement | null;
  readonly bar: HTMLElement | null;
}

const NONE: HostsShown = { pages: new Map(), spread: null, spreadLayer: null, bar: null };

export class ToolHosts {
  private shown: HostsShown = NONE;
  private readonly listeners = new Set<() => void>();
  /** Moves the spread shown, for a tool that zooms to its place or is used with two fingers; `null` while none is. */
  mover: SpreadMover | null = null;

  /** The element over `page`, or `null` once it went; an element that was replaced since is left as it is. */
  page(page: number, element: HTMLElement | null, was: HTMLElement | null = null): void {
    const current = this.shown.pages.get(page) ?? null;
    if (element === current || (element === null && current !== was)) return;
    const pages = new Map(this.shown.pages);
    if (element) pages.set(page, element);
    else pages.delete(page);
    this.set({ ...this.shown, pages });
  }

  spread(element: HTMLElement | null): void {
    if (element !== this.shown.spread) this.set({ ...this.shown, spread: element });
  }

  spreadLayer(element: HTMLElement | null): void {
    if (element !== this.shown.spreadLayer) this.set({ ...this.shown, spreadLayer: element });
  }

  bar(element: HTMLElement | null): void {
    if (element !== this.shown.bar) this.set({ ...this.shown, bar: element });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): HostsShown => this.shown;

  private set(shown: HostsShown): void {
    this.shown = shown;
    for (const listener of this.listeners) listener();
  }
}

const ToolHostsContext = createContext<ToolHosts | null>(null);

export function ToolHostsProvider({ value, children }: { value: ToolHosts; children: React.ReactNode }): React.JSX.Element {
  return <ToolHostsContext.Provider value={value}>{children}</ToolHostsContext.Provider>;
}

/** The hosts the book's shell gives its top row and its reader alike, else the reader's own (Atlas's DM screen has no tools). */
export function useReaderHosts(): ToolHosts {
  const outer = useContext(ToolHostsContext);
  const own = useMemo(() => new ToolHosts(), []);
  return outer ?? own;
}

/** The ref of a page's element for a tool: none where the reader has no tools. */
export function usePageHost(page: number): React.RefCallback<HTMLDivElement> | undefined {
  const hosts = useContext(ToolHostsContext);
  const ref = useCallback((element: HTMLDivElement | null): (() => void) | undefined => {
    if (!hosts || !element) return undefined;
    hosts.page(page, element);
    return () => hosts.page(page, null, element);
  }, [hosts, page]);
  return hosts ? ref : undefined;
}

/** The ref of the spread layer's overlay element (over both pages together): none where the reader has no tools. */
export function useSpreadLayerHost(): React.RefCallback<HTMLDivElement> | undefined {
  const hosts = useContext(ToolHostsContext);
  const ref = useCallback((element: HTMLDivElement | null): void => hosts?.spreadLayer(element), [hosts]);
  return hosts ? ref : undefined;
}

/** Hands the spread's mover to the tools. */
export function useSpreadMoverHost(mover: SpreadMover): void {
  const hosts = useContext(ToolHostsContext);
  useEffect(() => {
    if (!hosts) return undefined;
    hosts.mover = mover;
    return () => {
      if (hosts.mover === mover) hosts.mover = null;
    };
  }, [hosts, mover]);
}

/** The mover of the spread a tool draws over, asked for as it is needed. */
export function useSpreadMover(): () => SpreadMover | null {
  const hosts = useContext(ToolHostsContext);
  return useCallback(() => hosts?.mover ?? null, [hosts]);
}

/** The ref of the bar's element for a tool: none where the reader has no tools. */
export function useBarHost(): React.RefCallback<HTMLDivElement> | undefined {
  const hosts = useContext(ToolHostsContext);
  const ref = useCallback((element: HTMLDivElement | null): void => hosts?.bar(element), [hosts]);
  return hosts ? ref : undefined;
}

/** The elements a tool draws into, followed as the pages turn. */
export function useToolHosts(): HostsShown {
  const hosts = useContext(ToolHostsContext);
  if (!hosts) throw new Error('A tool on the pages needs the reader\'s pages.');
  return useSyncExternalStore(hosts.subscribe, hosts.getSnapshot);
}
