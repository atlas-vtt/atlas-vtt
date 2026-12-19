import type { WidenFrom } from './panelGeometry';
import type { PanelMode, PanelPlace, PlaceEvent } from './panelPlace';
import type { PanelShape } from './panelShape';

/** Why a panel goes: it was closed (by its button, Escape, or whoever holds it), or its view or the importer went. */
export type PanelEnd = 'closed' | 'gone';

/** A page shown in a panel over the Atlas view. */
export interface PanelOptions {
  /** One panel per key: opening a key already open shows that panel again. */
  readonly key: string;
  /** Names the panel for screen readers and on its stash card, as it is when the panel opens; the page keeps it so after (`setLabel`). */
  readonly label: () => string;
  /** The address of the picture on its stash card as it is when the panel opens; `null`: the card shows a book. */
  readonly cover: () => string | null;
  /** Fills `host`; what it returns takes the page out again, once the panel has gone. */
  readonly mount: (host: HTMLElement, panel: PanelHandle) => () => void;
  /** Called once as the panel starts to go, with why. */
  readonly onClose: (end: PanelEnd) => void;
  /** Moves the page into a window of its own, where it can have one (`PanelButtons`). */
  readonly popOut?: () => void;
}

/** What a page holds of its panel; once the panel has gone, every call does nothing. */
export interface PanelHandle {
  close(): void;
  /** Brings the panel out of the stash, in the mode it had, and to the front. */
  show(): void;
  stash(): void;
  /** Floats the panel or shows it over the whole view; a stashed panel comes back in it. */
  setMode(mode: PanelMode): void;
  readonly place: PanelPlace;
  /** Calls `listener` on every change of place. */
  onPlace(listener: (place: PanelPlace) => void): () => void;
  /** Whether the panel is a modal layer now: shown over the whole view of the active tab. A dialog of the page is modal only then. */
  readonly modal: boolean;
  /** Calls `listener` whenever that changes. */
  onModal(listener: (modal: boolean) => void): () => void;
  /** Calls `listener` once as the panel starts to go: the page stays while it fades. */
  onClosing(listener: () => void): () => void;
  setLabel(label: string): void;
  setCover(cover: string | null): void;
  /** The panel's own element, its buttons with the page: focus anywhere in it is in the panel. */
  readonly frame: HTMLElement | null;
  /**
   * The page is busy with something it must not be left during: until every hold is let go (the function returned), the
   * user can neither close, stash, switch nor move or resize the panel, and Escape closes nothing.
   */
  hold(): () => void;
  /** Keeps the panel's floating box in `shape`, or in none: the box takes it and gives back the one it had before as it goes. */
  setShape(shape: PanelShape | null): void;
  /** Widens the floating panel `by` pixels around its middle, or to the right from its left edge staying put (`start`), where the view has the room; a negative `by` narrows it. Whether it had the room. */
  widen(by: number, from?: WidenFrom): boolean;
  /** Whether the floating panel could be widened `by` pixels, the view having the room. */
  canWiden(by: number, from?: WidenFrom): boolean;
}

/** Calls what the page handed in; its throw goes no further than the console. */
export function quietly(call: (() => void) | null | undefined, part: string): void {
  try {
    call?.();
  } catch (error) {
    console.error(`[Atlas Statblock Importer] A panel failed in ${part}:`, error);
  }
}

/** What a panel asks of the layer it stands in. */
export interface PanelLayerLink {
  place(id: number, event: PlaceEvent): void;
  placeOf(id: number): PanelPlace | null;
  meta(id: number, change: { label?: string; cover?: string | null }): void;
  busy(id: number, busy: boolean): void;
  shape(id: number, shape: PanelShape | null): void;
  /** Widens floating panel `id` `by` pixels where the view has the room, or only says whether it could (`asking`). */
  widen(id: number, by: number, from: WidenFrom, asking?: boolean): boolean;
}

/**
 * The page's side of one panel: the handle it is given, its listeners, and the page it mounted and must take down.
 * Where the panel stands is the layer's store; this only passes the page's asks on and tells it what changed.
 */
export class LayerPanel {
  readonly handle: PanelHandle;
  /** The element the page is mounted into, once React has made it. */
  host: HTMLElement | null = null;
  readonly hostRef = (element: HTMLDivElement | null): void => {
    if (element) this.host = element;
  };
  private readonly listeners = new Set<(place: PanelPlace) => void>();
  private readonly modalListeners = new Set<(modal: boolean) => void>();
  private readonly closingListeners = new Set<() => void>();
  private modal = false;
  private teardown: (() => void) | null = null;
  private closed = false;
  private lastPlace: PanelPlace | null = null;
  private holds = 0;

  constructor(readonly id: number, readonly options: PanelOptions, layer: PanelLayerLink) {
    const place = (event: PlaceEvent) => (): void => layer.place(id, event);
    // Once closed, where it was last.
    const current = (): PanelPlace => layer.placeOf(id) ?? this.lastPlace ?? 'floating';
    const modal = (): boolean => this.modal;
    const frame = (): HTMLElement | null => this.host?.parentElement ?? null;
    this.handle = Object.freeze({
      close: place('close'),
      show: place('show'),
      stash: place('stash'),
      setMode: (mode: PanelMode): void => layer.place(id, mode),
      get place(): PanelPlace {
        return current();
      },
      onPlace: (listener: (place: PanelPlace) => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
      },
      get modal(): boolean {
        return modal();
      },
      onModal: (listener: (modal: boolean) => void): (() => void) => {
        this.modalListeners.add(listener);
        return () => { this.modalListeners.delete(listener); };
      },
      onClosing: (listener: () => void): (() => void) => {
        this.closingListeners.add(listener);
        return () => { this.closingListeners.delete(listener); };
      },
      setLabel: (label: string): void => layer.meta(id, { label }),
      setCover: (cover: string | null): void => layer.meta(id, { cover }),
      get frame(): HTMLElement | null {
        return frame();
      },
      hold: (): (() => void) => {
        if (++this.holds === 1) layer.busy(id, true);
        let held = true;
        return () => {
          if (!held) return;
          held = false;
          if (--this.holds === 0) layer.busy(id, false);
        };
      },
      setShape: (shape: PanelShape | null): void => layer.shape(id, shape),
      widen: (by: number, from: WidenFrom = 'middle'): boolean => layer.widen(id, by, from),
      canWiden: (by: number, from: WidenFrom = 'middle'): boolean => layer.widen(id, by, from, true),
    });
  }

  /** Mounts the page into its host; throws what the page threw. */
  mount(): void {
    if (!this.host) throw new Error('The panel has no host.');
    this.teardown = this.options.mount(this.host, this.handle);
  }

  /** Tells the listeners where the panel is now, once per change. */
  placed(place: PanelPlace): void {
    if (place === this.lastPlace) return;
    this.lastPlace = place;
    for (const listener of [...this.listeners]) quietly(() => listener(place), 'onPlace');
  }

  /** Tells the listeners whether the panel is a modal layer now, once per change. */
  modalNow(modal: boolean): void {
    if (modal === this.modal) return;
    this.modal = modal;
    for (const listener of [...this.modalListeners]) quietly(() => listener(modal), 'onModal');
  }

  /** It starts to go: the page hears it once, with why. */
  closing(end: PanelEnd): void {
    if (this.closed) return;
    this.closed = true;
    quietly(() => this.options.onClose(end), 'onClose');
    for (const listener of [...this.closingListeners]) quietly(listener, 'onClosing');
    this.closingListeners.clear();
  }

  /** It has gone: the page comes down and hears no more; one that was not closed went with its view or the importer. */
  finish(): void {
    this.closing('gone');
    this.listeners.clear();
    this.modalListeners.clear();
    const teardown = this.teardown;
    this.teardown = null;
    quietly(teardown, 'its teardown');
  }
}
