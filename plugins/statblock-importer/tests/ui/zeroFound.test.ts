// @vitest-environment jsdom
import React, { act, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScanReading } from '../../src/ui/scan/ScanReading';
import { initialViewer, viewerReducer, type ViewerState } from '../../src/ui/scan/book/viewerState';
import { makeJob, settled } from '../scanJob/scanJobFixtures';
import { panelOf } from '../support/panelStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

describe('a book in which the reading found no statblock', () => {
  it('says in one line that a box drawn around a statblock is the way on, and Add statblock opens the book with the box tool on', async () => {
    const { job } = makeJob([], 4);
    const extraction = job.extract();
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.phase.kind === 'read');
    let viewer: ViewerState = initialViewer(0);
    function Reading(): React.JSX.Element {
      const [state, dispatch] = useReducer(viewerReducer, viewer);
      viewer = state;
      return React.createElement(ScanReading, { onAddStatblock: (purpose) => dispatch({ type: 'addBox', for: purpose }) });
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    unloadAfterTest(() => {
      root.unmount();
      host.remove();
      job.dispose();
    });
    act(() => root.render(React.createElement(PanelProvider, { value: panelOf(job), children: React.createElement(Reading) })));
    expect(host.querySelector('.asi-state .asi-muted')?.textContent).toBe('Draw a box around a statblock on its page, and the importer reads it.');
    const add = [...host.querySelectorAll('button')].find((each) => each.textContent === 'Add statblock');
    await act(async () => {
      add?.click();
      await settled(extraction, (state) => state.step === 'book');
    });
    const { draft, saving, template } = extraction.store.getState();
    expect([draft?.statblocks.length, saving.kind, template !== null, viewer.tool]).toEqual([0, 'idle', true, { kind: 'box', for: 'add', drag: null }]);
  });
});
