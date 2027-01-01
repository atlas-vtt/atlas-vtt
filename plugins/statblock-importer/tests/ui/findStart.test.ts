// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ExtractView } from '../../src/ui/scan/ExtractView';
import { initialViewer } from '../../src/ui/scan/book/viewerState';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import { scanInfo } from '../scanJob/scanJobFixtures';
import { info } from '../support/jobFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let mounted: { root: Root; host: HTMLElement } | null = null;
afterEach(() => {
  if (mounted) act(() => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
});

/** Extract mode of a book never opened for its statblocks, and how often it was asked to go on. */
function started(info: PdfDocInfo): { readonly host: HTMLElement; readonly goOn: ReturnType<typeof vi.fn> } {
  const goOn = vi.fn();
  const { session } = sessionStandIn({ extractable: true, document: { info }, extract: () => ({ goOn }) }, { extracted: false });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(ExtractView, { viewer: initialViewer(0), dispatch: () => undefined }) })));
  return { host, goOn };
}

describe('the start of Extract', () => {
  it('asks for no game system and no template of a scanned book: one button has its pages read', () => {
    const { host, goOn } = started(scanInfo(4));
    expect(host.querySelectorAll('[role="combobox"], select, input')).toHaveLength(0);
    const buttons = [...host.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['Prepare book']);
    expect(goOn).not.toHaveBeenCalled();
    act(() => buttons[0]?.click());
    expect(goOn).toHaveBeenCalledTimes(1);
  });

  it('opens a book with text at once, with nothing to press', () => {
    const { host, goOn } = started(info(4));
    expect([goOn.mock.calls.length, host.querySelectorAll('button').length]).toEqual([1, 0]);
  });
});
