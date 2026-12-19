// @vitest-environment jsdom
import { act } from 'react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MotionGlobalConfig } from 'framer-motion';
import postcss from 'postcss';
import { compile } from 'sass';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { PanelMode } from '../../src/panels/panelPlace';
import { cascaded } from '../support/cascade';
import { declarations } from '../support/stylesheet';
import { atlasView, layersOver, page, workspaceOf } from './panelHarness';
import { pointer } from './render';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

const STYLESHEET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../styles/importer.scss');

/** What sets the box a panel's frame stands in. */
const BOX = ['position', 'inset', 'left', 'top', 'width', 'height', 'min-width', 'max-width', 'max-height', 'padding'] as const;

/**
 * The box `frame` gets from the importer's whole stylesheet and its inline style: the whole host for a full panel, the
 * rectangle the layer gives it for a floating one, and nothing else capping or padding it.
 */
function boxOf(frame: HTMLElement, css: postcss.Root): Record<string, string | null> {
  return cascaded(frame, css, BOX);
}

function expectedBox(frame: HTMLElement, mode: PanelMode): Record<string, string | null> {
  const none = Object.fromEntries(BOX.map((prop) => [prop, null]));
  if (mode === 'full') return { ...none, position: 'absolute', inset: '0' };
  const { left, top, width, height } = frame.style;
  return { ...none, position: 'absolute', left, top, width, height };
}

async function panelIn(mode: PanelMode) {
  const { app } = workspaceOf(mode);
  const { stand } = await atlasView();
  const shown = page();
  await act(() => layersOver(app, stand).open(shown.panel));
  const frame = (): HTMLElement => shown.host()!.closest<HTMLElement>('.asi-panel')!;
  return { shown, frame };
}

// Compiling the stylesheet takes a while on a busy machine.
describe('a panel\'s box', { timeout: 60_000 }, () => {
  const css = postcss.parse(compile(STYLESHEET, { quietDeps: true, silenceDeprecations: ['import', 'slash-div', 'global-builtin'], logger: { warn: () => undefined } }).css);

  it.each(['full', 'floating'] as const)('is the one its mode gives inside Atlas\'s host, while it shows, stashes and comes back: %s', async (mode) => {
    const { shown, frame } = await panelIn(mode);
    expect(frame().closest('.atlas-vtt-plugin')).not.toBeNull();
    expect(boxOf(frame(), css)).toEqual(expectedBox(frame(), mode));
    act(() => shown.handle()!.stash());
    expect(frame().dataset.place).toBe('stashed');
    expect(boxOf(frame(), css)).toEqual(expectedBox(frame(), mode));
    act(() => shown.handle()!.show());
    expect(boxOf(frame(), css)).toEqual(expectedBox(frame(), mode));
  });

  it('takes the width it is given when a floating panel is resized wider', async () => {
    const { frame } = await panelIn('floating');
    const east = frame().querySelector<HTMLElement>('.asi-panel__edge[data-edge="e"]')!;
    const start = parseFloat(frame().style.width);
    pointer(east, 'pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    pointer(document, 'pointermove', { pointerId: 1, clientX: 300, clientY: 0 });
    pointer(document, 'pointerup', { pointerId: 1, clientX: 300, clientY: 0 });
    expect(parseFloat(frame().style.width)).toBeGreaterThan(start);
    expect(boxOf(frame(), css)).toEqual(expectedBox(frame(), 'floating'));
  });
});

/** Whether `element` matches `selector`; one jsdom cannot read (a pseudo-element) matches nothing. */
function matches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
}

/** The declarations of the stylesheet's rules for the importer's close button that match `element`. */
function closeButtonRules(element: Element, css: postcss.Root): string[] {
  const found: string[] = [];
  css.walkRules((rule) => {
    if (!rule.selectors.some((selector) => selector.includes('.asi-close-btn') && matches(element, selector))) return;
    rule.walkDecls((declaration) => { found.push(`${declaration.prop}: ${declaration.value}`); });
  });
  return found;
}

describe('a panel\'s close buttons inside Atlas\'s host', { timeout: 60_000 }, () => {
  const css = postcss.parse(compile(STYLESHEET, { quietDeps: true, silenceDeprecations: ['import', 'slash-div', 'global-builtin'], logger: { warn: () => undefined } }).css);

  it('are drawn by the importer\'s close button rule, which Atlas has none of: on the panel and on its stash card', async () => {
    const { shown, frame } = await panelIn('floating');
    const close = frame().querySelector('.asi-panel__close')!;
    expect(close.closest('.atlas-vtt-plugin')).not.toBeNull();
    expect(closeButtonRules(close, css)).toContain('width: var(--atlas-close-button-size, var(--input-height))');
    act(() => shown.handle()!.stash());
    const card = document.querySelector('.asi-stash__close')!;
    expect(closeButtonRules(card, css)).toContain('width: var(--atlas-close-button-size, var(--input-height))');
  });
});

describe('the layer over Atlas\'s view', () => {
  it('takes no presses, though Atlas gives every direct child of its host presses: it has no box, and the panels\' box lets presses through', () => {
    expect(declarations('.asi-importer.asi-panel-layer')).toContain('display: contents');
    expect(declarations('.asi-importer.asi-panel-layer .asi-panels')).toContain('pointer-events: none');
    expect(declarations('.asi-importer.asi-panel-layer .asi-panel')).toContain('pointer-events: auto');
  });
});
