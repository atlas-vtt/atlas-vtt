import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { App, EventRef, WorkspaceLeaf } from 'obsidian';
import type { OverlayHost } from '../atlas/atlasViews';
import { t } from '../i18n';
import { PortalRoot } from '../ui/common/PortalRoot';
import { isTextField } from '../ui/common/viewKeys';
import { LayerPanel, type PanelHandle, type PanelLayerLink, type PanelOptions } from './LayerPanel';
import { followHostModal } from './hostModal';
import { closeOnEscape, inActiveTab } from './overlayEscape';
import { BookFlights } from './flight/BookFlights';
import type { CoverPictures } from './flight/coverPictures';
import { atlasCardLook } from './flight/flightPlaces';
import { cascadeRect, clampRect, firstRect, widened, type Frame, type Rect, type WidenFrom } from './panelGeometry';
import { frontOf, isModal, isShowing, type PanelPlace, type PlaceEvent } from './panelPlace';
import { LayerGeometry } from './layerGeometry';
import { mountBehindFlight } from './mountBehindFlight';
import { keptBoxes, readPanelPrefs, writePanelPrefs } from './panelPrefs';
import type { PanelShape } from './panelShape';
import { PanelStore } from './panelStore';
import { PanelLayerView, type PanelActions } from './PanelLayerView';
import { cardFlightsOf, ExternalStash, type StashCardSpec } from './externalStash';
import { PanelTravels } from './travel/PanelTravels';
import { showNotice } from '../ui/notice/notices';

let nextPanelId = 0;

/** What a layer needs besides Obsidian and the host Atlas gave. */
export interface LayerDeps {
  /** Runs before a panel opens or comes out of the stash: what lies over the view (Atlas's asset manager) makes way. */
  readonly beforeShow: () => void;
  /** Runs as a panel opens or shows again and as the stash opens. */
  readonly seen: () => void;
  /** The layer's last panel has gone, or its view has: the layer is gone. */
  readonly onGone: (layer: PanelLayer) => void;
  /** The covers its books' flights show, decoded ahead. */
  readonly pictures: CoverPictures;
}

/**
 * Every panel of the importer over one Atlas view, in one layer inside the host Atlas lays over that view: its store,
 * the React root that draws the panels and the stash from it, and what follows from where panels stand (Escape, the
 * page hearing of its panel's place). It goes with its view, or once its last panel has gone.
 */
export class PanelLayer implements PanelLayerLink {
  readonly store = new PanelStore();
  readonly element: HTMLElement;
  private readonly panels = new Map<number, LayerPanel>();
  private readonly stashed: ExternalStash;
  private readonly root: Root;
  private readonly watches: EventRef[];
  private readonly stops: (() => void)[];
  private readonly flights: BookFlights;
  private readonly travels: PanelTravels;
  private gone = false;
  private readonly geometry: LayerGeometry;

  constructor(private readonly app: App, readonly host: OverlayHost, private readonly deps: LayerDeps) {
    this.element = host.el.createDiv({ cls: 'asi-importer asi-panel-layer' });
    this.root = createRoot(this.element);
    this.travels = new PanelTravels(this.element);
    this.flights = new BookFlights({
      element: this.element,
      record: (id) => this.store.get(id),
      frameOf: (id) => this.panels.get(id)?.host?.parentElement ?? null,
      frameBox: (record) => this.geometry.frameBox(record),
      landed: (id) => this.landed(id),
      subscribe: this.store.subscribe,
    }, deps.pictures);
    this.stashed = new ExternalStash(
      this.store,
      () => deps.beforeShow(),
      () => { if (this.panels.size === 0 && this.stashed.size === 0) this.destroy(); },
      cardFlightsOf(this.flights, (id) => this.landed(id), flushSync),
    );
    // A full panel left open in a tab behind another stands over nothing the user sees: no modal layer then.
    this.watches = [app.workspace.on('active-leaf-change', (leaf: WorkspaceLeaf | null) => {
      const tab = this.element.closest('.workspace-leaf');
      this.store.dispatch({ type: 'tab', active: tab === null || (leaf !== null && tab.contains(leaf.view.containerEl)) });
    })];
    this.geometry = new LayerGeometry(host.el, () => this.store.dispatch({ type: 'fit', frame: this.frame() }));
    this.stops = [host.onGone(() => this.dismiss()), closeOnEscape(app, this.element, (target) => this.escape(target)), () => this.geometry.dispose(), followHostModal(this.store, host), this.store.subscribe(() => this.followModal())];
    this.store.dispatch({ type: 'tab', active: inActiveTab(this.element) || this.element.closest('.workspace-leaf') === null });
    const actions: PanelActions = {
      frame: () => this.frame(),
      hostRef: (id) => this.panels.get(id)?.hostRef ?? (() => undefined),
      place: (id, event) => this.asked(id, event),
      front: (id) => { this.store.dispatch({ type: 'front', id }); },
      rect: (id, rect) => this.moved(id, rect),
      finished: (id) => this.finished(id),
      stashOpened: () => this.deps.seen(),
      popOut: (id) => this.panels.get(id)?.options.popOut ?? null,
    };
    const view = React.createElement(PanelLayerView, { store: this.store, actions });
    flushSync(() => this.root.render(React.createElement(PortalRoot, { host: this.element, children: view })));
  }

  /** The open panel with `key`, if any. */
  panelWithKey(key: string): LayerPanel | undefined {
    const record = this.store.getSnapshot().panels.find((panel) => panel.key === key && panel.place !== 'closing');
    return record ? this.panels.get(record.id) : undefined;
  }

  /** The keys of the panels open, stashed ones included. */
  keys(): string[] {
    return this.store.getSnapshot().panels.filter((panel) => panel.place !== 'closing' && !panel.stashOnly).map((panel) => panel.key);
  }

  /** Adds a stash-only card into this layer's `PanelStash`; returns a silent one-shot remover. */
  stashCard(card: StashCardSpec): () => void {
    return this.stashed.add(++nextPanelId, card);
  }

  /**
   * Opens a new panel in the mode and box the device kept, and mounts the page into it. While another panel stands full
   * over the view, the new one floats in front of it, so the book the user is in stays where it was. Opened `from` a
   * cover on Atlas's Books tab, the book flies from there into it where it can (`BookFlights`).
   */
  open(options: PanelOptions, from: Rect | null = null): PanelHandle {
    const id = ++nextPanelId;
    const panel = new LayerPanel(id, options, this);
    this.panels.set(id, panel);
    const prefs = readPanelPrefs(this.app);
    const frame = this.frame();
    const showing = this.store.getSnapshot().panels.filter(isShowing);
    const mode = showing.some((each) => each.place === 'full') ? 'floating' : prefs.mode;
    const taken = showing.map((each) => each.rect);
    const rect = cascadeRect(prefs.rect ? clampRect(prefs.rect, frame) : firstRect(frame), taken, frame);
    const cover = options.cover();
    const flies = from !== null && this.flights.flies(cover);
    // Read before the panel renders: read after it, the card's corners wait for the whole window's style.
    const look = flies ? atlasCardLook(this.element.ownerDocument) : null;
    this.flights.know(cover);
    this.deps.beforeShow();
    this.deps.seen();
    flushSync(() => this.store.dispatch({
      type: 'add',
      panel: { id, key: options.key, label: options.label(), cover, mode, place: mode, rect, ...(flies && { flight: 'flying' as const }) },
    }));
    panel.placed(mode);
    const failed = (error: unknown): void => {
      console.error('[Atlas Books] A book could not be shown:', error);
      showNotice(t('panel.failed'));
      this.place(id, 'close');
    };
    const win = this.element.ownerDocument.defaultView;
    if (flies && win) mountBehindFlight(panel, win, () => this.panels.get(id) === panel && this.placeOf(id) !== null, failed);
    else {
      try {
        panel.mount();
      } catch (error) {
        failed(error);
        return panel.handle;
      }
    }
    if (from && look) this.flights.arrive(id, from, look);
    if (this.placeOf(id)) this.giveKeys(panel);
    return panel.handle;
  }

  placeOf(id: number): PanelPlace | null { const place = this.store.get(id)?.place; return place && place !== 'closing' ? place : null; }
  meta(id: number, change: { label?: string; cover?: string | null }): void {
    if (change.cover !== undefined) this.flights.know(change.cover);
    this.store.dispatch({ type: 'meta', id, ...change });
  }
  busy(id: number, busy: boolean): void { this.store.dispatch({ type: 'busy', id, busy }); }
  widen(id: number, by: number, from: WidenFrom, asking = false): boolean {
    const record = this.store.get(id);
    const rect = record?.mode === 'floating' && this.panels.has(id) ? widened(record.rect, by, this.frame(), from) : null;
    if (rect && !asking) this.moved(id, rect);
    return rect !== null;
  }
  shape(id: number, shape: PanelShape | null): void {
    if (this.panels.has(id)) this.store.dispatch({ type: 'shape', id, shape, frame: this.frame(), opened: readPanelPrefs(this.app).shapedHeight });
  }

  /**
   * Changes where panel `id` stands, and what follows: the page hears it, focus follows it, and its book flies where it
   * can. Shown again `from` a cover on Atlas's Books tab, it flies from there.
   */
  place(id: number, event: PlaceEvent, from: Rect | null = null): void {
    const panel = this.panels.get(id);
    const before = this.store.get(id);
    if (!panel || !before) return;
    if (event === 'show') {
      this.deps.beforeShow();
      this.deps.seen();
    }
    const doc = this.element.ownerDocument;
    const hadFocus = panel.host?.parentElement?.contains(doc.activeElement) ?? false;
    const travel = this.travels.before(before, panel.host?.parentElement ?? null, event);
    const fly = this.flights.prepare(id, event, from && { rect: from, ...atlasCardLook(doc) });
    const action = { type: 'place', id, event, flown: fly !== null } as const;
    // Shown at once: a panel out of the stash takes the focus right after. A flight or a travel reads where its panel went at once.
    const changed = event === 'show' || fly || travel ? flushSync(() => this.store.dispatch(action)) : this.store.dispatch(action);
    fly?.();
    if (!changed) {
      this.travels.drop(id);
      if (event !== 'show') return;
      this.store.dispatch({ type: 'front', id });
      this.giveKeys(panel);
      return;
    }
    travel?.();
    const after = this.store.get(id);
    if (!after) return;
    // The mode the user picked opens the next panel; the page's switch (`setMode`) is the page's, not the user's.
    if (event === 'toggleMode') writePanelPrefs(this.app, { mode: after.mode });
    if (after.place === 'closing') panel.closing('closed');
    else panel.placed(after.place);
    if (isShowing(after) && before.place === 'stashed') this.giveKeys(panel);
    else if (!isShowing(after) && hadFocus && doc.activeElement instanceof (doc.defaultView ?? window).HTMLElement) doc.activeElement.blur();
  }

  /** What the user asks of a panel by its controls or its stash card: a busy one stays where it is, and only comes forward. */
  private asked(id: number, event: PlaceEvent): void {
    if (this.stashed.handle(id, event)) return;
    if (this.store.get(id)?.busy && event !== 'show') return;
    this.place(id, event);
  }

  /**
   * A panel's book has landed: its page takes presses again, and in the next frame the keys it could not take while
   * its book flew. Focused now, as it stops being inert, the page's whole style would be worked out at once mid-motion.
   */
  private landed(id: number): void {
    flushSync(() => this.store.dispatch({ type: 'landed', id }));
    const give = (): void => {
      const panel = this.panels.get(id);
      const record = this.store.get(id);
      if (panel && record && isShowing(record)) this.giveKeys(panel);
    };
    const win = this.element.ownerDocument.defaultView;
    if (win) win.requestAnimationFrame(give);
    else give();
  }

  /**
   * The panel the user brought forward takes the focus, and its page's keys with it, unless they type in a field. Not
   * while its book flies: its page is inert, and asking would force a style pass as the flight starts (`landed`).
   */
  private giveKeys(panel: LayerPanel): void {
    if (this.store.get(panel.id)?.flight === 'flying') return;
    const active = this.element.ownerDocument.activeElement;
    if (!panel.host || panel.host.parentElement?.contains(active) || isTextField(active)) return;
    panel.host.focus({ preventScroll: true });
  }

  /** Takes every panel away at once, their teardowns included: the view went, or the importer is unloading. */
  dismiss(): void {
    this.stashed.clear();
    for (const id of [...this.panels.keys()]) this.finished(id);
    this.destroy();
  }

  private moved(id: number, rect: Rect): void { this.store.dispatch({ type: 'rect', id, rect }); writePanelPrefs(this.app, keptBoxes(this.store.get(id), rect)); }
  private frame(): Frame { return this.geometry.frame(); }

  /** After a panel's exit motion, or at once when dismissed. */
  private finished(id: number): void {
    const panel = this.panels.get(id);
    if (!panel) return;
    this.panels.delete(id);
    this.flights.drop(id);
    this.travels.drop(id);
    panel.finish();
    this.store.dispatch({ type: 'remove', id });
    if (this.panels.size === 0 && this.stashed.size === 0) this.destroy();
  }

  private destroy(): void {
    if (this.gone) return;
    this.gone = true;
    this.flights.dispose();
    this.travels.dispose();
    for (const watch of this.watches) this.app.workspace.offref(watch);
    for (const stop of this.stops) stop();
    this.root.unmount();
    this.element.remove();
    this.deps.onGone(this);
  }

  /** Escape closes the front full panel, and a busy one takes it and stays; inside a floating panel the key is the page's. */
  private escape(target: Node): boolean {
    // The target's parent finds the panel for a target in it, the host included, and for a text node.
    if (target.parentElement?.closest('.asi-panel[data-place="floating"]')) return false;
    const front = frontOf(this.store.getSnapshot().panels.filter((panel) => panel.place === 'full'));
    if (!front) return false;
    this.asked(front.id, 'close');
    return true;
  }

  /** Each page hears whether its panel is a modal layer, as places and the active tab change. */
  private followModal(): void {
    const { panels, tabActive } = this.store.getSnapshot();
    for (const record of panels) this.panels.get(record.id)?.modalNow(isModal(record, panels, tabActive));
  }
}
