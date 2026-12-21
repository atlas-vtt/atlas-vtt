import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from 'react';

/**
 * One cheat sheet per window (`Document`), never per book: opening the sheet from a second book in the same window
 * closes the first book's sheet, while a pop-out window keeps its own independent sheet.
 */
export class WindowCheatSheetStore {
  private owner: object | null = null;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getOwner = (): object | null => this.owner;

  open(owner: object): void {
    if (this.owner === owner) return;
    this.owner = owner;
    this.notify();
  }

  close(owner: object): void {
    if (this.owner !== owner) return;
    this.owner = null;
    this.notify();
  }

  toggle(owner: object): void {
    if (this.owner === owner) this.close(owner);
    else this.open(owner);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

const stores = new WeakMap<Document, WindowCheatSheetStore>();

/** The single cheat-sheet store for `doc` (the main Obsidian window or a pop-out window). */
export function cheatSheetStoreFor(doc: Document): WindowCheatSheetStore {
  let store = stores.get(doc);
  if (!store) {
    store = new WindowCheatSheetStore();
    stores.set(doc, store);
  }
  return store;
}

const NEVER_SUBSCRIBE = (): (() => void) => () => undefined;
const NO_OWNER = (): object | null => null;

export interface CheatSheetControl {
  readonly open: boolean;
  readonly openSheet: () => void;
  readonly closeSheet: () => void;
  readonly toggleSheet: () => void;
}

/** Tracks whether this book view (`root`) owns the one cheat sheet of its window (`root.ownerDocument`). */
export function useWindowCheatSheet(root: RefObject<HTMLElement | null>): CheatSheetControl {
  const [owner] = useState<object>(() => ({}));
  const [doc, setDoc] = useState<Document | null>(null);
  useLayoutEffect(() => {
    setDoc(root.current?.ownerDocument ?? null);
  }, [root]);
  const store = doc ? cheatSheetStoreFor(doc) : null;
  const active = useSyncExternalStore(store?.subscribe ?? NEVER_SUBSCRIBE, store?.getOwner ?? NO_OWNER);
  useEffect(() => () => {
    store?.close(owner);
  }, [store, owner]);

  const currentStore = useCallback((): WindowCheatSheetStore | null => {
    const activeDoc = root.current?.ownerDocument ?? doc;
    return activeDoc ? cheatSheetStoreFor(activeDoc) : null;
  }, [root, doc]);

  const openSheet = useCallback((): void => {
    currentStore()?.open(owner);
  }, [currentStore, owner]);
  const closeSheet = useCallback((): void => {
    currentStore()?.close(owner);
  }, [currentStore, owner]);
  const toggleSheet = useCallback((): void => {
    currentStore()?.toggle(owner);
  }, [currentStore, owner]);

  return { open: active === owner, openSheet, closeSheet, toggleSheet };
}
