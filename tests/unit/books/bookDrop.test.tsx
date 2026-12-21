// @vitest-environment jsdom
import React, { useRef } from 'react';
import { flushSync } from 'react-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TFile, type App } from 'obsidian';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { useBookDrop } from '../../../src/app/packages/components/asset-manager/hooks/useBookDrop';

function Manager({ app, active }: { app: App; active: boolean }): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null);
  useBookDrop(app, active, 'Bestiary', container);
  return <div ref={container}><span>Books</span></div>;
}

/** A drag event as the browser sends it, carrying `files` from the computer. */
function dragEvent(type: 'dragover' | 'drop', files: readonly File[]): DragEvent {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true }) as DragEvent;
  const items = files.map((file) => ({ kind: 'file', type: file.type }));
  Object.defineProperty(event, 'dataTransfer', { value: { files, items, dropEffect: 'none' } });
  return event;
}

const pdf = new File(['%PDF'], 'Field Guide.pdf', { type: 'application/pdf' });
const png = new File([''], 'map.png', { type: 'image/png' });

function setup(active = true, dragged: unknown = null): { drop: ReturnType<typeof vi.fn>; target: HTMLElement } {
  const drop = vi.fn();
  bookProvider.set({ id: 'reader', drop } as unknown as BookProvider);
  render(<Manager app={{ dragManager: { draggable: dragged } } as unknown as App} active={active} />);
  return { drop, target: screen.getByText('Books') };
}

afterEach(() => { cleanup(); bookProvider.clear(); });

describe('PDFs dropped on the Books tab', () => {
  it('go to the provider for the selected collection, other files left where they went', () => {
    const { drop, target } = setup();
    const event = dragEvent('drop', [png, pdf]);
    target.dispatchEvent(event);
    expect(drop.mock.calls).toEqual([[pdf, 'Bestiary']]);
    expect(event.defaultPrevented).toBe(true);
  });

  it('are offered a copy while dragged over, and a drag of no PDF is not', () => {
    const { target } = setup();
    const over = dragEvent('dragover', [pdf]);
    target.dispatchEvent(over);
    expect([over.defaultPrevented, over.dataTransfer?.dropEffect]).toEqual([true, 'copy']);
    const other = dragEvent('dragover', [png]);
    target.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
  });

  it('are taken though the images dropped with them open a dialog over the tab first', () => {
    const drop = vi.fn();
    bookProvider.set({ id: 'reader', drop } as unknown as BookProvider);
    const app = { dragManager: { draggable: null } } as unknown as App;
    let view: ReturnType<typeof render> | null = null;
    // The map import listens on the document too and opens its creator with the images, which closes the tab's drop.
    const openCreator = (): void => { flushSync(() => view?.rerender(<Manager app={app} active={false} />)); };
    document.addEventListener('drop', openCreator, true);
    try {
      view = render(<Manager app={app} active />);
      screen.getByText('Books').dispatchEvent(dragEvent('drop', [png, pdf]));
    } finally {
      document.removeEventListener('drop', openCreator, true);
    }
    expect(drop.mock.calls).toEqual([[pdf, 'Bestiary']]);
  });

  it('come from the vault\'s file explorer as its files', () => {
    const guide = new TFile('Books/Field Guide.pdf');
    const { drop, target } = setup(true, { type: 'files', files: [guide, new TFile('Notes/Hag.md')] });
    target.dispatchEvent(dragEvent('drop', []));
    expect(drop.mock.calls).toEqual([[guide, 'Bestiary']]);
  });

  it('are left alone while the tab does not show, and outside the manager', () => {
    const { drop } = setup(false);
    screen.getByText('Books').dispatchEvent(dragEvent('drop', [pdf]));
    cleanup();
    const shown = setup();
    const outside = dragEvent('drop', [pdf]);
    document.body.dispatchEvent(outside);
    expect([...drop.mock.calls, ...shown.drop.mock.calls]).toEqual([]);
    expect(outside.defaultPrevented).toBe(false);
  });
});
