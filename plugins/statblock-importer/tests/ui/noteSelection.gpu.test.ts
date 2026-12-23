import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * Text selected in a highlight's note with the browser's own mouse: a drag begun in the note belongs to it wherever it
 * ends, and what an editor lays over the text never moves it.
 */

const NOTE = Array.from({ length: 4 }, (_, at) => `Line ${at + 1} of the ferryman's record.`).join('\n');

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
  document.body.replaceChildren();
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

async function mouse(type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number): Promise<void> {
  const host = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  const held = type === 'mouseMoved' ? 1 : 0;
  await act(async () => {
    await (cdp() as unknown as { send(method: string, params: Record<string, unknown>): Promise<unknown> }).send('Input.dispatchMouseEvent', {
      type, button: 'left', buttons: type === 'mousePressed' ? 1 : held, clickCount: 1,
      x: host.left + x * host.width / window.innerWidth, y: host.top + y * host.height / window.innerHeight,
    });
  });
}

async function drag(from: readonly [number, number], to: readonly [number, number]): Promise<void> {
  await mouse('mousePressed', ...from);
  await mouse('mouseMoved', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  await mouse('mouseMoved', ...to);
  await mouse('mouseReleased', ...to);
  await settle();
}

async function opened(): Promise<{ readonly note: () => HTMLElement | null; readonly sheet: DOMRectReadOnly }> {
  const one = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 4, layout: 'single' });
  book = one;
  act(() => one.job.reader.edit({ type: 'highlight', highlight: { id: 'h', page: 4, rects: [[70, 99, 191, 113]], text: 'Open the gate', color: 'yellow', createdAt: 1, note: NOTE } }));
  await settle(600);
  await userEvent.click(one.host.querySelector('.asi-reader-note-badge')!);
  await settle();
  return {
    note: () => one.host.querySelector<HTMLElement>('.asi-reader-popover:not([data-exiting]) .asi-reader-note'),
    sheet: one.host.querySelector('.asi-reader-page[data-reader-page]')!.getBoundingClientRect(),
  };
}

describe('a selection in a highlight\'s note', () => {
  it('leaves the note open when it is let go over the page, and keeps the text selected', async () => {
    const { note, sheet } = await opened();
    const field = note()!.querySelector('textarea')!;
    const [left, top] = box(field);
    await drag([left + 2, top + 8], [left + 120, sheet.bottom - 12]);
    expect([note() !== null, field.selectionEnd - field.selectionStart > 60]).toEqual([true, true]);
  });

  it('leaves the note open even after a press on the page was let go outside the book', async () => {
    const { note, sheet } = await opened();
    const [left, top] = box(note()!.querySelector('textarea')!);
    await drag([sheet.right - 12, sheet.bottom - 12], [1275, 895]);
    await drag([left + 2, top + 8], [left + 120, sheet.bottom - 12]);
    expect(note()).not.toBeNull();
  });

  it('closes with a press on the page itself', async () => {
    const { note, sheet } = await opened();
    await drag([sheet.right - 12, sheet.bottom - 12], [sheet.right - 12, sheet.bottom - 12]);
    expect(note()).toBeNull();
  });
});

describe('what an editor lays over a highlight\'s note', () => {
  it('adds nothing to scroll to below the text', () => {
    document.body.innerHTML = `<div class="asi-importer"><div class="asi-reader-note"><div class="asi-reader-note__editor">
      <div class="markdown-source-view mod-cm6"><div class="cm-editor"><div class="cm-scroller" style="position: relative">
        <div style="height: 500.4px"></div>
        <div class="over" style="position: absolute; top: 0; left: 0; width: 10px; height: 100px"></div>
      </div></div></div></div></div></div>`;
    const note = document.querySelector<HTMLElement>('.asi-reader-note')!;
    const plain = note.scrollHeight;
    document.querySelector<HTMLElement>('.over')!.style.height = '520px';
    expect([plain > note.clientHeight, note.scrollHeight]).toEqual([true, plain]);
  });
});
