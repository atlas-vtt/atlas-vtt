import { act } from 'react';
import { App, type Scope } from 'obsidian';
import { assetManagerOf, viewsOf } from '../../src/atlas/atlasViews';
import type { PanelHandle, PanelOptions } from '../../src/panels/LayerPanel';
import { PanelLayers } from '../../src/panels/PanelLayers';
import type { PanelMode } from '../../src/panels/panelPlace';
import { PANEL_PREFS_KEY } from '../../src/panels/panelPrefs';
import { atlasWith } from '../scanJob/scanFixtures';
import { atlasStandIn, type AtlasStandIn } from '../support/atlasApi';
import { unloadAfterTest } from '../support/unloadAfterTest';
import '../support/panelDom';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** Obsidian's workspace as the layer follows it: tabs, the active one, and its events. */
export interface TestWorkspace {
  readonly app: App;
  /** Makes the tab of `leafEl` the active one, as Obsidian marks it, and says so. */
  readonly activate: (leafEl: HTMLElement) => void;
}

/** An Obsidian whose device left its last panel in `mode`: full by default, as books showed before panels floated. */
export function workspaceOf(mode: PanelMode = 'full'): TestWorkspace {
  const listeners = new Map<string, Set<(...data: unknown[]) => void>>();
  const app = new App();
  app.workspace = {
    on: (name: string, listener: (...data: unknown[]) => void) => {
      listeners.set(name, (listeners.get(name) ?? new Set()).add(listener));
      return listener;
    },
    offref: (listener: (...data: unknown[]) => void) => listeners.forEach((each) => each.delete(listener)),
  } as unknown as App['workspace'];
  app.saveLocalStorage(PANEL_PREFS_KEY, { mode, rect: null });
  const activate = (leafEl: HTMLElement): void => {
    for (const leaf of document.querySelectorAll('.workspace-leaf')) leaf.classList.toggle('mod-active', leaf === leafEl);
    const view = { containerEl: leafEl.querySelector('.workspace-leaf-content') ?? leafEl };
    listeners.get('active-leaf-change')?.forEach((listener) => listener({ view }));
  };
  return { app, activate };
}

/** Lays out the host of an Atlas view at 1600 × 1000 px, as the view fills its tab (jsdom lays nothing out). */
export function laidOut(host: HTMLElement): HTMLElement {
  Object.defineProperties(host, { clientWidth: { value: 1600 }, clientHeight: { value: 1000 } });
  return host;
}

/** Atlas's API 0.3 with one map view in the active tab, and the host Atlas lays over it. */
export async function atlasView(): Promise<{ stand: AtlasStandIn; leafEl: HTMLElement; host: HTMLElement }> {
  const stand = atlasStandIn();
  stand.views.open();
  const host = laidOut((await stand.api.views.overlayHost())!.el);
  return { stand, leafEl: stand.views.front()!.leaf, host };
}

/** The importer's panel layers over `stand`, as the importer reads Atlas. */
export function layersOver(app: App, stand: AtlasStandIn | null): PanelLayers {
  const atlas = stand && atlasWith({ views: viewsOf(stand.api as never), assetManager: assetManagerOf(stand.api as never) });
  return unloadAfterTest(new PanelLayers(app, () => atlas));
}

/** A page that records what became of it; a `mount` handed in fills the host instead of the default content. */
export function page(options: Partial<PanelOptions> = {}) {
  const log: string[] = [];
  let host: HTMLElement | null = null;
  let handle: PanelHandle | null = null;
  const { mount: fill, ...rest } = options;
  const panel: PanelOptions = {
    key: 'book:1',
    label: () => 'Book',
    cover: () => null,
    mount: (into, given) => {
      host = into;
      handle = given;
      if (fill) return fill(into, given);
      into.createDiv({ cls: 'page-content', text: 'A page' }).tabIndex = 0;
      log.push('mount');
      return () => log.push('teardown');
    },
    onClose: () => log.push('close'),
    ...rest,
  };
  return { panel, log, host: (): HTMLElement | null => host, handle: (): PanelHandle | null => handle };
}

/** Escape as Obsidian hands it on: its keymap asks the top scope first (`taken` by a layer such as a menu), else the root scope, then the key goes on through the page. */
export function pressEscape(app: App, target: Element, { taken = false, prevented = false } = {}): void {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  if (!taken) for (const binding of (app.scope as Scope & { keys: { key: string; func: (event: KeyboardEvent) => unknown }[] }).keys.filter((key) => key.key === 'Escape')) binding.func(event);
  if (prevented) target.addEventListener('keydown', (inPage) => inPage.preventDefault(), { once: true });
  act(() => { target.dispatchEvent(event); });
}

/** The button named `name` in `root`, by its label or the element its label is in. */
export function button(root: ParentNode, name: string): HTMLButtonElement {
  const nameOf = (each: HTMLButtonElement): string | null => each.getAttribute('aria-label') ?? document.getElementById(each.getAttribute('aria-labelledby') ?? '')?.textContent ?? null;
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find((each) => nameOf(each) === name);
  if (!found) throw new Error(`No button ${name}.`);
  return found;
}

export const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
