// @vitest-environment jsdom
import React, { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App, Notice } from '../mocks/obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import type { BookSession } from '../../src/book/BookSession';
import type { Highlight } from '../../src/read/readerTypes';
import { ReaderProvider, type Reader } from '../../src/ui/read/ReaderContext';
import { HighlightPopover } from '../../src/ui/read/ReaderPopover';
import { IDLE } from '../../src/ui/read/readerFocus';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { panelOf } from '../support/panelStandIn';
import { bookPdf } from '../scanJob/scanFixtures';
import { BookReader } from '../../src/read/BookReader';
import { newReaderRecord } from '../../src/read/readerRecord';
import { memoryReader } from './readerFixtures';
import { sessionStandIn } from '../support/sessionStandIn';

/**
 * A highlight's note in its popover, on one live-editable surface (the plain field where Obsidian's editor is absent):
 * an empty highlight opens no note until its button is pressed; a highlight with a note shows the live editor at once,
 * unfocused until clicked or focused from its button; keys stay isolated only while focused, Escape blurs a non-empty
 * note (saving it at once) and closes an empty one, and a highlight removed with its note comes back from the notice.
 */

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGE = { width: 600, height: 800 };
const DATA = { lines: [], links: [], toPage: null };
const HIGHLIGHT: Highlight = { id: 'h1', page: 2, rects: [[100, 100, 200, 120]], text: 'old gate', color: 'green', createdAt: 1 };

let root: Root | null = null;
beforeEach(() => {
  vi.stubGlobal('activeDocument', document);
  Notice.shown.length = 0;
  Notice.fragments.length = 0;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

/** The popover of the book's one highlight, drawn as the record has it now, as the page draws it. */
function Open({ job }: { job: BookSession }): React.JSX.Element | null {
  const highlight = useSyncExternalStore(job.reader.store.subscribe, () => job.reader.store.getState().highlights[0]);
  return highlight ? React.createElement(HighlightPopover, { highlight, data: DATA, page: PAGE }) : null;
}

function opened(note?: string, reader0: BookReader = memoryReader(bookPdf('f00d', 'Book.pdf', 9))): { host: HTMLElement; job: BookSession; app: App } {
  const job = sessionStandIn({ reader: reader0 }, { extracted: false }).session;
  job.reader.edit({ type: 'highlight', highlight: { ...HIGHLIGHT, ...(note ? { note } : {}) } });
  const app = new App();
  const reader: Reader = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: () => undefined, link: () => null };
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job, { app: app as never }), children: React.createElement(ReaderProvider, { value: reader, children: React.createElement(Open, { job }) }) })));
  return { host, job, app };
}

const button = (host: HTMLElement, label: string): HTMLElement | null => host.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const field = (host: HTMLElement): HTMLTextAreaElement | null => host.querySelector('textarea');

function type(input: HTMLTextAreaElement, text: string): void {
  act(() => {
    Reflect.get(Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value') ?? {}, 'set')?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(target: Element, key: string, ctrlKey = false): void {
  act(() => target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true })));
}

describe('a highlight\'s note', () => {
  it('opens on its button alone, with the caret in it, and keeps what is typed in the book\'s record', () => {
    const { host, job } = opened();
    const before = host.querySelector('.asi-reader-note');
    act(() => button(host, t('reader.note.add'))?.click());
    const input = field(host);
    if (!input) throw new Error('no note');
    act(() => input.focus());
    type(input, '## Lair\n- cold');
    expect([before, document.activeElement === input, job.reader.store.getState().highlights[0]?.note, button(host, t('reader.note.edit')) !== null]).toEqual([null, true, '## Lair\n- cold', true]);
  });

  it('keeps every key only while focused: Escape blurs a non-empty note without hiding it and pops its scope', () => {
    const { host, job, app } = opened();
    let heard = 0;
    const count = (): void => {
      heard++;
    };
    document.addEventListener('keydown', count);
    act(() => button(host, t('reader.note.add'))?.click());
    const input = field(host);
    if (!input) throw new Error('no note');
    act(() => input.focus());
    type(input, 'Dark');
    const scopes = app.keymap.scopes.map((scope) => scope.parent === app.scope);
    for (const key of ['ArrowRight', ' ', 'Home', 'PageDown']) press(input, key);
    press(input, 'f', true);
    press(input, 'Escape');
    const heardWhileFocused = heard;
    // Once blurred, keys outside the note reach the reader again.
    press(document.body, 'ArrowRight');
    document.removeEventListener('keydown', count);
    expect([
      heardWhileFocused, heard, scopes,
      document.activeElement === input,
      field(host)?.value,
      host.querySelector('.asi-reader-note__text'),
      job.reader.store.getState().highlights[0]?.note,
      app.keymap.scopes.length,
    ]).toEqual([0, 1, [true], false, 'Dark', null, 'Dark', 0]);
  });

  it('closes an empty note on Escape or a second press of its button, and focuses a non-empty one from its button', () => {
    const { host, app } = opened();
    act(() => button(host, t('reader.note.add'))?.click());
    const empty = field(host);
    if (!empty) throw new Error('no note');
    act(() => empty.focus());
    press(empty, 'Escape');
    const afterEscape = host.querySelector('.asi-reader-note');
    act(() => button(host, t('reader.note.add'))?.click());
    const reopened = field(host) !== null;
    act(() => button(host, t('reader.note.add'))?.click());
    const afterSecondClick = host.querySelector('.asi-reader-note');
    expect([afterEscape, reopened, afterSecondClick, app.keymap.scopes.length]).toEqual([null, true, null, 0]);
  });

  it('is written to the book\'s file at once on blur/Escape and as its window closes, not a moment after the last key', async () => {
    const notes: (string | undefined)[] = [];
    const pdf = bookPdf('f00d', 'Book.pdf', 9);
    const files = { write: async (record: { highlights: readonly Highlight[] }) => void notes.push(record.highlights[0]?.note), remove: async () => undefined };
    const { host } = opened(undefined, new BookReader(newReaderRecord(pdf), { files, page: () => new Promise(() => undefined) }));
    act(() => button(host, t('reader.note.add'))?.click());
    const input = field(host);
    if (!input) throw new Error('no note');
    act(() => input.focus());
    type(input, 'Gone at');
    await act(async () => void window.dispatchEvent(new Event('beforeunload')));
    const atUnload = [...notes];
    type(input, 'Gone at dusk');
    press(input, 'Escape');
    await act(async () => undefined);
    expect([atUnload.at(-1), notes.at(-1)]).toEqual(['Gone at', 'Gone at dusk']);
  });

  it('shows the live editor immediately for an existing note without reading-mode toggle, unfocused until clicked or focused by its button', () => {
    const { host, app } = opened('Bones in the **moss**');
    const input = field(host);
    const initiallyFocused = document.activeElement === input;
    const scopesBefore = app.keymap.scopes.length;
    const readingNode = host.querySelector('.asi-reader-note__text');
    act(() => button(host, t('reader.note.edit'))?.click());
    const focusedByButton = document.activeElement === input;
    const scopesWhileFocused = app.keymap.scopes.length;
    expect([readingNode, input?.value, initiallyFocused, scopesBefore, focusedByButton, scopesWhileFocused]).toEqual([
      null, 'Bones in the **moss**', false, 0, true, 1,
    ]);
  });

  it('follows an internal link inside the live note in a new tab, leaving external links to the browser', () => {
    const { host, app } = opened('See [[Hag lair]]');
    const followed: unknown[] = [];
    app.workspace = { openLinkText: (...args: unknown[]) => void followed.push(args) };
    // As Obsidian's Live Preview widgets draw a wikilink.
    const link = Object.assign(document.createElement('a'), { className: 'internal-link', textContent: 'Hag lair' });
    link.setAttribute('data-href', 'Hag lair');
    const ext = Object.assign(document.createElement('a'), { href: '#external', textContent: 'Site' });
    act(() => void host.querySelector('.asi-reader-note')?.append(link, ext));
    const internalEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => void link.dispatchEvent(internalEvent));
    const extEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => void ext.dispatchEvent(extEvent));
    expect([followed, internalEvent.defaultPrevented, extEvent.defaultPrevented]).toEqual([[['Hag lair', '', 'tab']], true, false]);
  });

  it('comes back with its highlight from the notice once the highlight is removed, and a highlight with none leaves no notice', () => {
    const plain = opened();
    act(() => button(plain.host, t('reader.highlight.remove'))?.click());
    const quiet = Notice.fragments.length;
    act(() => root?.unmount());
    const noted = opened('Keep me');
    act(() => button(noted.host, t('reader.highlight.remove'))?.click());
    const gone = noted.job.reader.store.getState().highlights.length;
    act(() => Notice.fragments.at(-1)?.querySelector<HTMLButtonElement>('.asi-notice__undo')?.click());
    expect([quiet, gone, Notice.shown.at(-1), noted.job.reader.store.getState().highlights.map((each) => each.note)]).toEqual([0, 0, `${t('reader.note.removed')} ${t('reader.note.undo')}`, ['Keep me']]);
  });
});
