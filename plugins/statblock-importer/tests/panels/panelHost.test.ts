// @vitest-environment jsdom
import { act } from 'react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MotionGlobalConfig } from 'framer-motion';
import postcss from 'postcss';
import { compile } from 'sass';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { atlasView, layersOver, page, workspaceOf } from './panelHarness';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

const STYLESHEET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../styles/importer.scss');

describe('Atlas\'s view under the panels', () => {
  it('is inert while a full panel shows over it, whichever tab or pane is active, and given back once none does or the importer goes', async () => {
    const { app, activate } = workspaceOf('full');
    const { stand, leafEl } = await atlasView();
    const content = stand.views.front()!.content;
    const inert = (): boolean => content.hasAttribute('inert');
    const layers = layersOver(app, stand);
    const first = page();
    const second = page({ key: 'book:2', label: () => 'Second book' });
    await act(() => layers.open(first.panel));
    await act(() => layers.open(second.panel));
    // Opened over a full panel, the second floats until it is made full too.
    act(() => second.handle()!.setMode('full'));
    expect([stand.modal, inert()]).toEqual([[true], true]);

    act(() => first.handle()!.stash());
    expect(stand.modal).toEqual([true]);
    act(() => second.handle()!.setMode('floating'));
    expect([stand.modal, inert()]).toEqual([[true, false], false]);
    act(() => first.handle()!.show());
    expect([stand.modal, inert()]).toEqual([[true, false, true], true]);

    // Focus in a sidebar or another pane: the full panel still covers the view, and Tab from there must not reach under it.
    const other = document.body.createDiv({ cls: 'workspace-leaf' });
    act(() => activate(other));
    expect([stand.modal, inert()]).toEqual([[true, false, true], true]);
    act(() => activate(leafEl));

    act(() => layers.release());
    expect([stand.modal, inert()]).toEqual([[true, false, true, false], false]);
  });
});

/** Whether a rule of the stylesheet that matches `element` hides it. jsdom lays nothing out, so the rules are matched here. */
function hidden(element: Element, css: postcss.Root): boolean {
  let found = false;
  css.walkDecls('visibility', (declaration) => {
    const rule = declaration.parent;
    if (declaration.value !== 'hidden' || rule?.type !== 'rule') return;
    // Only the stash's own rules: jsdom cannot parse some selectors elsewhere in the stylesheet.
    const own = (rule as postcss.Rule).selectors.filter((selector) => selector.includes('.asi-stash'));
    if (own.some((selector) => element.matches(selector))) found = true;
  });
  return found;
}

/** Whether a rule of the stylesheet outside any media query shows `element` (`display: flex`); hover rules match nothing in jsdom. */
function shown(element: Element, css: postcss.Root): boolean {
  let found = false;
  css.walkDecls('display', (declaration) => {
    const rule = declaration.parent;
    if (declaration.value !== 'flex' || rule?.type !== 'rule' || rule.parent?.type !== 'root') return;
    const own = (rule as postcss.Rule).selectors.filter((selector) => selector.includes('.asi-stash__close'));
    if (own.some((selector) => element.matches(selector))) found = true;
  });
  return found;
}

// Compiling the stylesheet takes a while on a busy machine.
describe('the stash over Atlas\'s view', { timeout: 60_000 }, () => {
  const css = postcss.parse(compile(STYLESHEET, { quietDeps: true, silenceDeprecations: ['import', 'slash-div', 'global-builtin'], logger: { warn: () => undefined } }).css);

  it('stands above the room Atlas\'s own controls take at the corner, and hides while a menu of theirs is open', async () => {
    const { app } = workspaceOf('floating');
    const { stand } = await atlasView();
    const shown = page();
    await act(() => layersOver(app, stand).open(shown.panel));
    act(() => shown.handle()!.stash());
    const stash = stand.overlay()!.querySelector<HTMLElement>('.asi-stash')!;
    const bottoms: string[] = [];
    css.walkDecls('bottom', (declaration) => {
      const rule = declaration.parent as postcss.Rule;
      if (rule.selectors?.some((selector) => selector.includes('.asi-stash') && stash.matches(selector))) bottoms.push(declaration.value);
    });
    expect(bottoms).toEqual([expect.stringMatching(/^calc\(\d+px \+ var\(--atlas-overlay-corner-room, 0px\)\)$/)]);

    expect(hidden(stash, css)).toBe(false);
    stand.setCornerBusy(true);
    expect(hidden(stash, css)).toBe(true);
    stand.setCornerBusy(false);
    expect(hidden(stash, css)).toBe(false);
  });

  it('shows an open card\'s close button at once under a finger, where Atlas marks the pointer coarse', async () => {
    const { app } = workspaceOf('floating');
    const { stand } = await atlasView();
    const layers = layersOver(app, stand);
    for (const stashed of [page(), page({ key: 'book:2' })]) {
      await act(() => layers.open(stashed.panel));
      act(() => stashed.handle()!.stash());
    }
    act(() => stand.overlay()!.querySelector<HTMLButtonElement>('.asi-stash__heap')!.click());
    const close = stand.overlay()!.querySelector('.asi-stash__card[data-open] .asi-stash__close')!;
    expect(shown(close, css)).toBe(false);
    document.body.setAttribute('data-atlas-pointer', 'coarse');
    try {
      expect(shown(close, css)).toBe(true);
    } finally {
      document.body.removeAttribute('data-atlas-pointer');
      act(() => layers.release());
    }
  });

  it('closes its open column when a menu of Atlas\'s controls opens, so the hidden column keeps no Escape from that menu', async () => {
    const { app } = workspaceOf('floating');
    const { stand } = await atlasView();
    const layers = layersOver(app, stand);
    for (const shown of [page(), page({ key: 'book:2' })]) {
      await act(() => layers.open(shown.panel));
      act(() => shown.handle()!.stash());
    }
    const heap = stand.overlay()!.querySelector<HTMLButtonElement>('.asi-stash__heap')!;
    act(() => heap.click());
    expect(heap.getAttribute('aria-expanded')).toBe('true');
    await act(async () => { stand.setCornerBusy(true); await Promise.resolve(); });
    expect(heap.getAttribute('aria-expanded')).toBe('false');
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => { document.body.dispatchEvent(escape); });
    expect(escape.defaultPrevented).toBe(false);
  });
});

describe('a page in its panel', () => {
  it('hears once that its panel starts to go, closed or with the importer, and before it is taken out', async () => {
    const { app } = workspaceOf('floating');
    const { stand } = await atlasView();
    const layers = layersOver(app, stand);
    const heard: string[] = [];
    for (const key of ['book:1', 'book:2']) {
      const shown = page({ key, mount: (into, panel) => {
        panel.onClosing(() => heard.push(`${key} goes`));
        return () => heard.push(`${key} taken out`);
      } });
      await act(() => layers.open(shown.panel));
    }
    act(() => layers.close('book:1'));
    act(() => layers.release());
    expect(heard).toEqual(['book:1 goes', 'book:1 taken out', 'book:2 goes', 'book:2 taken out']);
  });
});
