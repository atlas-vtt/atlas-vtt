import '../support/panelDom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Scope } from 'obsidian';
import { vi } from 'vitest';
import { t } from '../../src/i18n';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { PlaceInbox } from '../../src/read/placeInbox';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider, type Panel } from '../../src/ui/panel/PanelContext';
import { registerScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import { panelOf } from '../support/panelStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';
import type { TokenBookRig } from './tokenBookRig';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** What a build that extracts no statblocks never says: what extracting them is about. */
export const EXTRACTION_WORDS = /statblock|extract|template|game system|\bfix|\bcheck/i;

/** A page on screen: 300 by 400 pixels, for a page of 600 by 800 points. */
const PAGE_BOX = { left: 0, top: 0, right: 300, bottom: 400, x: 0, y: 0, width: 300, height: 400, toJSON: () => ({}) };

/** What a user reads in the panel: its text, and the names its controls give themselves. */
export function shownTexts(root: ParentNode): string[] {
  const named = [...root.querySelectorAll('[aria-label], [placeholder], [title]')].flatMap((element) => ['aria-label', 'placeholder', 'title'].flatMap((name) => element.getAttribute(name) ?? []));
  const inputs = [...root.querySelectorAll('input')].map((input) => input.value);
  return [root.textContent ?? '', ...named, ...inputs].filter((text) => text.trim() !== '');
}

/** The name a token drawn on `page` (zero-based) of the book `session` takes, as `mountPanel` names the book, counted where taken. */
export function drawnName(session: { readonly fileName: string }, page: number, count?: number): string {
  const name = t('book.token.fromPage', { book: session.fileName.replace(/\.pdf$/i, ''), page: page + 1 });
  return count === undefined ? name : t('book.token.counted', { name, count });
}

export interface MountedPanel {
  readonly host: HTMLElement;
  readonly click: (element: Element | null | undefined) => void;
  /** A drag on a page from one point to another, in the page's pixels on screen. */
  readonly drag: (page: Element | null | undefined, from: readonly [number, number], to: readonly [number, number]) => void;
  /** Types `text` into a field, as the user does. */
  readonly type: (input: HTMLInputElement | HTMLTextAreaElement | null | undefined, text: string) => void;
  readonly settle: () => Promise<void>;
  readonly unmount: () => void;
  /** An arrow key or Space pressed on `target`, bound as the overlay binds the book's keys: whether the book took it. */
  readonly key: (target: Element | null | undefined, key: string) => boolean;
}

/**
 * The book of `rig` in its panel, as `BookPage` shows it: its header and the reader, laid out on a wide screen;
 * `parts` of its panel are what the test reads or counts.
 */
export function mountPanel(rig: Pick<TokenBookRig, 'job'> & { readonly vault: Pick<TokenBookRig['vault'], 'app'> }, parts: Partial<Pick<Panel, 'hold' | 'collectionId' | 'close'>> = {}): MountedPanel {
  const layout = [
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null),
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600),
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1000),
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(PAGE_BOX as DOMRect),
  ];
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  const settings = new ImporterSettings({ loadData: () => Promise.resolve(null), saveData: () => Promise.resolve() });
  // jsdom has no Web Animations: the pages turn at once.
  settings.setPageTurnAnimation(false);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const keys = new ScanKeys();
  const bindings = new Map<string, (event: KeyboardEvent) => unknown>();
  const scope = {
    register: (modifiers: string[], name: string, func: (event: KeyboardEvent) => unknown) => {
      bindings.set(`${modifiers.join('+')}|${name}`, func);
      return name;
    },
    unregister: (name: string) => bindings.delete(`|${name}`),
  };
  registerScanKeys(scope as unknown as Scope, keys);
  const panel = React.createElement(PanelProvider, { value: panelOf(rig.job, { settings, app: rig.vault.app, keys, ...parts }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) });
  act(() => root.render(panel));
  let mounted = true;
  const unmount = (): void => {
    if (!mounted) return;
    mounted = false;
    act(() => root.unmount());
    host.remove();
    for (const spy of layout) spy.mockRestore();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, 'win');
    Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
  };
  unloadAfterTest(unmount);
  return {
    host,
    click: (element) => act(() => (element as HTMLElement | null | undefined)?.click()),
    drag: (page, from, to) => {
      const at = (type: string, [x, y]: readonly [number, number]): void => act(() => {
        page?.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y }));
      });
      at('pointerdown', from);
      at('pointermove', to);
      at('pointerup', to);
    },
    type: (input, text) => act(() => {
      if (!input) return;
      const field = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(field.prototype, 'value')?.set?.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }),
    settle: () => act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }),
    unmount,
    key: (target, name) => {
      let taken = false;
      act(() => {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true });
        target?.addEventListener('keydown', () => {
          taken = bindings.get(`|${name}`)?.(event) === false;
        }, { once: true });
        target?.dispatchEvent(event);
      });
      return taken;
    },
  };
}
