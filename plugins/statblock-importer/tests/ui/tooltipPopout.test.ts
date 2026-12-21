// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LabelTooltip, TooltipPortalContainer, TooltipProvider } from '../../src/ui/kit/tooltip';

describe('LabelTooltip in a popout document', () => {
  let popout: Document;
  let host: HTMLElement;
  let portal: HTMLElement;
  let root: Root | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    popout = document.implementation.createHTMLDocument('popout');
    host = popout.createElement('div');
    portal = popout.createElement('div');
    portal.className = 'asi-importer asi-portal';
    popout.body.append(host, portal);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    vi.useRealTimers();
  });

  it('closes immediately on pointerleave without relying on main-window document pointermove and switches cleanly between buttons', () => {
    act(() => {
      root!.render(
        React.createElement(
          TooltipPortalContainer.Provider,
          { value: portal },
          React.createElement(
            TooltipProvider,
            {
              delayDuration: 0,
              children: [
                React.createElement(LabelTooltip, { key: 'a', label: 'First action', children: React.createElement('button', { type: 'button' }, 'A') }),
                React.createElement(LabelTooltip, { key: 'b', label: 'Second action', children: React.createElement('button', { type: 'button' }, 'B') }),
              ],
            },
          ),
        ),
      );
    });

    const [btnA, btnB] = [...host.querySelectorAll('button')];
    const pointer = (type: string, relatedTarget: EventTarget | null = null): Event => {
      const event = new MouseEvent(type, { bubbles: true, relatedTarget });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      return event;
    };

    // Hover button A → tooltip opens in the popout portal.
    act(() => { btnA!.dispatchEvent(pointer('pointermove')); vi.advanceTimersByTime(50); });
    expect(portal.querySelector('[role="tooltip"]')?.textContent).toBe('First action');

    // Leave button A (React maps onPointerLeave to pointerout) without touching the main window's `document` → closes immediately.
    act(() => { btnA!.dispatchEvent(pointer('pointerout', popout.body)); vi.advanceTimersByTime(50); });
    expect(portal.querySelector('[role="tooltip"]')).toBeNull();

    // Hover button B → opens its tooltip cleanly (not blocked by stuck pointer-in-transit state).
    act(() => { btnB!.dispatchEvent(pointer('pointermove')); vi.advanceTimersByTime(50); });
    expect(portal.querySelector('[role="tooltip"]')?.textContent).toBe('Second action');

    // Leave button B → closes cleanly.
    act(() => { btnB!.dispatchEvent(pointer('pointerout', popout.body)); vi.advanceTimersByTime(50); });
    expect(portal.querySelector('[role="tooltip"]')).toBeNull();
  });
});
