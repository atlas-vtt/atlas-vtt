import type { AtlasApi } from './atlasApi';
import './obsidianDom';

/** What Atlas's controls take at a map's bottom left while online play's button shows: the button (51 px) with its 8 px inset. */
export const CORNER_ROOM = '59px';

/** An Atlas view in a tab of its own, as Obsidian lays it out: the tab's element holds the view's element. */
export interface StandInView {
  /** A map, or Atlas's start page. */
  readonly kind: 'map' | 'start';
  /** The tab's element, `.workspace-leaf`. */
  readonly leaf: HTMLElement;
  /** The view's element, which `setModal` makes inert. */
  readonly content: HTMLElement;
  /** The host Atlas lays over the view, made on the first `overlayHost()` that brings it forward; `null` before and once closed. */
  readonly host: () => HTMLElement | null;
}

/** Atlas's views as a test drives them: tabs opened, brought forward and closed. */
export interface StandInViews {
  readonly api: AtlasApi['views'];
  /** Every `setModal` that reached a host, in order. */
  readonly modal: boolean[];
  /** Opens an Atlas view, a map unless `kind` says otherwise, in a tab of its own and makes it the active one. */
  readonly open: (kind?: StandInView['kind']) => StandInView;
  /** The user makes `view`'s tab the active one: `overlayHost` brings it forward from now on. */
  readonly activate: (view: StandInView) => void;
  /** The view in the active tab where it is Atlas's; `null` while no Atlas view is open. */
  readonly front: () => StandInView | null;
  /** Atlas's tabs open now, in the order they opened. */
  readonly tabs: () => readonly StandInView[];
  /** `view` closes, the active one by default: its host leaves with it, its view is no longer inert, `onGone`'s listeners hear it once. */
  readonly close: (view?: StandInView | null) => void;
  /** Online play's button at a map's bottom left shows or hides (the toolbar editor hides it): the corner room follows. */
  readonly showOnlineButton: (view: StandInView, shown: boolean) => void;
  /** Atlas unloads: every host leaves its view, telling its listeners; the tabs stay. */
  readonly release: () => void;
}

interface ViewState {
  readonly view: StandInView;
  onlineButton: boolean;
  host: { el: HTMLElement; gone: Set<() => void> } | null;
}

/** The room Atlas measures at the view's bottom left: online play's button where it shows, on a map; none on a start page. */
const cornerOf = (state: ViewState): string => (state.view.kind === 'map' && state.onlineButton ? CORNER_ROOM : '0px');

/**
 * Atlas's `views` as `src/app/api/viewOverlay.ts` has them: `overlayHost` picks the active Atlas tab, else a map, else a
 * start page, opening a start page where Atlas has no tab, waits while Obsidian loads and reveals it (`turn`, a
 * microtask by default; each await is told which call of `overlayHost` it is, counted from 1), makes it the active tab, and gives the view's host, one per view, made in the tab's element
 * beside the view's element; a tab closed while it waited gives a host that is in no window. Each `onGone` is a listener
 * of its own; one that throws is logged and the others still hear it; `onGone` and `setModal` of a host whose view
 * closed do nothing; once Atlas unloaded (`running`), there is no host.
 */
export function standInViews(running: () => boolean = () => true, turn: (call: number) => Promise<void> = () => Promise.resolve()): StandInViews {
  const states: ViewState[] = [];
  let calls = 0;
  const modal: boolean[] = [];
  let active: ViewState | null = null;
  const activate = (state: ViewState): void => {
    active = state;
    for (const each of states) each.view.leaf.classList.toggle('mod-active', each === state);
  };
  const open = (kind: StandInView['kind'] = 'map'): StandInView => {
    const leaf = document.body.createDiv({ cls: 'workspace-leaf' });
    const content = leaf.createDiv({ cls: 'workspace-leaf-content' });
    const state: ViewState = { view: { kind, leaf, content, host: () => state.host?.el ?? null }, onlineButton: true, host: null };
    states.push(state);
    activate(state);
    return state.view;
  };
  const stateOf = (view: StandInView | null | undefined): ViewState | null => states.find((each) => each.view === view) ?? null;
  const drop = (state: ViewState): void => {
    const { host } = state;
    state.host = null;
    state.view.content.toggleAttribute('inert', false);
    host?.el.remove();
    for (const listener of [...host?.gone ?? []]) {
      try {
        listener();
      } catch (error) {
        console.error('[Atlas] A view overlay\'s onGone failed:', error);
      }
    }
  };
  const close = (view?: StandInView | null): void => {
    const state = view === undefined ? active : stateOf(view);
    if (!state) return;
    states.splice(states.indexOf(state), 1);
    if (active === state) active = null;
    state.view.leaf.remove();
    drop(state);
  };
  const api: AtlasApi['views'] = {
    overlayHost: async () => {
      if (!running()) return null;
      const call = ++calls;
      let state = active ?? states.find((each) => each.view.kind === 'map') ?? states.find((each) => each.view.kind === 'start') ?? null;
      if (!state) {
        await turn(call);
        if (!running()) return null;
        state = stateOf(open('start'));
      }
      if (!state) return null;
      // Obsidian loads the tab where it was deferred, then reveals it; only then does Atlas make it the active one.
      await turn(call);
      if (!running()) return null;
      await turn(call);
      if (!running()) return null;
      if (states.includes(state)) activate(state);
      // A tab closed meanwhile is still the one Atlas brought forward: its host is made in the leaf that left the window.
      state.host ??= { el: state.view.leaf.createDiv({ cls: 'atlas-vtt-plugin atlas-plugin-overlay' }), gone: new Set() };
      state.host.el.style.setProperty('--atlas-overlay-corner-room', cornerOf(state));
      const host = state.host;
      const current = (): boolean => state.host === host && states.includes(state);
      return Object.freeze({
        el: host.el,
        onGone: (listener: () => void): (() => void) => {
          if (typeof listener !== 'function' || !current()) return () => undefined;
          const once = (): void => { Reflect.apply(listener, undefined, []); };
          host.gone.add(once);
          return () => void host.gone.delete(once);
        },
        setModal: (next: boolean): void => {
          if (!current()) return;
          modal.push(next);
          state.view.content.toggleAttribute('inert', next === true);
        },
      });
    },
  };
  return {
    api,
    modal,
    open,
    activate: (view) => {
      const state = stateOf(view);
      if (state) activate(state);
    },
    front: () => active?.view ?? null,
    tabs: () => states.map((state) => state.view),
    close,
    showOnlineButton: (view, shown) => {
      const state = stateOf(view);
      if (!state) return;
      state.onlineButton = shown;
      state.host?.el.style.setProperty('--atlas-overlay-corner-room', cornerOf(state));
    },
    release: () => {
      for (const state of states) drop(state);
    },
  };
}
