import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** `element` drawn into a fresh container in the document; `rerender` draws another in its place. */
export function render(element: React.ReactElement): { container: HTMLElement; rerender: (next: React.ReactElement) => void; unmount: () => void } {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  act(() => root.render(element));
  return {
    container,
    rerender: (next) => act(() => root.render(next)),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** Sends a pointer event of `type` at `target`, as a mouse unless `init` says otherwise. */
export function pointer(target: EventTarget, type: string, init: PointerEventInit = {}): void {
  act(() => { target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', ...init })); });
}
