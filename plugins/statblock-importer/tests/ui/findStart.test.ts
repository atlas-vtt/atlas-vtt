// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ExtractView } from '../../src/ui/scan/ExtractView';
import { initialViewer } from '../../src/ui/scan/book/viewerState';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let mounted: { root: Root; host: HTMLElement } | null = null;
afterEach(() => {
  if (mounted) act(() => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
});

describe('the start of Extract for a book never read', () => {
  it('asks for no game system and no template: one button reads the book', () => {
    const goOn = vi.fn();
    const { session } = sessionStandIn({ extractable: true, extract: () => ({ goOn }) }, { extracted: false });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    mounted = { root, host };
    act(() => root.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(ExtractView, { viewer: initialViewer(0), dispatch: () => undefined }) })));
    expect(host.querySelectorAll('[role="combobox"], select, input')).toHaveLength(0);
    const buttons = [...host.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['Find statblocks']);
    act(() => buttons[0]?.click());
    expect(goOn).toHaveBeenCalledTimes(1);
  });
});
