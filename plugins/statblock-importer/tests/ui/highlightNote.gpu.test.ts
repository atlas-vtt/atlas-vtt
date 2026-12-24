import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { HighlightPopover } from '../../src/ui/read/ReaderPopover';
import { ReaderProvider, type Reader } from '../../src/ui/read/ReaderContext';
import { IDLE } from '../../src/ui/read/readerFocus';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { App as ObsidianApp } from '../mocks/obsidian';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from '../read/readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * A highlight's note in a real browser: one live-editable surface with zero visual or size jump between viewing and
 * editing (even when Obsidian's global `--font-text-size` is much larger), unfocused until clicked or focused from its
 * button, keeping keys isolated only while focused, and staying inside the view near any edge of the page.
 */

const MIDDLE: readonly Rect[] = [[70, 99, 191, 113]];
const FOOT_RIGHT: readonly Rect[] = [[470, 760, 600, 774]];
const HEAD_LEFT: readonly Rect[] = [[8, 10, 120, 24]];
/** Low on the page, yet high enough that its popover stands under it, where a note runs past the view's foot. */
const LOW: readonly Rect[] = [[300, 580, 420, 594]];

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  document.body.style.removeProperty('--font-text-size');
  document.body.style.removeProperty('--font-ui-small');
  document.body.style.removeProperty('--line-height-normal');
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

interface Opened {
  readonly one: ToolBook;
  readonly sheet: HTMLElement;
  /** The page's place on screen, and how far its view is scrolled. */
  readonly where: () => string;
}

/** A book open at page 4 with one highlight over `rects`, that highlight pressed open. */
async function opened(rects: readonly Rect[], mode: 'floating' | 'full' = 'floating', note?: string): Promise<Opened> {
  const one = await openToolBook({ mode, width: 1100, height: 760, page: 4, layout: 'single' });
  book = one;
  act(() => one.job.reader.edit({ type: 'highlight', highlight: { id: 'h', page: 4, rects, text: 'Open the gate', color: 'yellow', createdAt: 1, ...(note ? { note } : {}) } }));
  await settle(600);
  const sheet = one.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="4"]');
  if (!sheet) throw new Error('no page');
  const [left, top, right, bottom] = box(sheet);
  const [x0, y0, x1, y1] = rects[0] ?? [0, 0, 0, 0];
  const middle = { x: left + (((x0 + x1) / 2) / PAGE.width) * (right - left), y: top + (((y0 + y1) / 2) / PAGE.height) * (bottom - top) };
  await userEvent.pointer([{ coords: middle }, { keys: '[MouseLeft>]' }, { keys: '[/MouseLeft]' }]);
  await settle();
  const scroller = one.host.querySelector('.asi-book-spread');
  const where = (): string => `${box(sheet).map(Math.round).join()} ${scroller?.scrollTop ?? 0},${scroller?.scrollLeft ?? 0}`;
  return { one, sheet, where };
}

const noteButton = (one: ToolBook): HTMLElement | null => one.host.querySelector<HTMLElement>('.asi-reader-popover__note');
const field = (one: ToolBook): HTMLTextAreaElement | null => one.host.querySelector('.asi-reader-note__field');
const shownPage = (one: ToolBook): string | null => one.host.querySelector('.asi-reader-page[data-reader-page]')?.getAttribute('data-reader-page') ?? null;

/** Whether `inner` lies inside `outer` on screen, to the pixel. */
function inside(inner: Element, outer: Element): boolean {
  const [left, top, right, bottom] = box(inner);
  const [oLeft, oTop, oRight, oBottom] = box(outer);
  return left >= oLeft - 0.5 && top >= oTop - 0.5 && right <= oRight + 0.5 && bottom <= oBottom + 0.5;
}

/** Snapshot of typography and rendered height for checking zero jump between unfocused and focused states. */
function metricsOf(el: HTMLElement): { readonly fontSize: string; readonly lineHeight: string; readonly height: number } {
  const style = getComputedStyle(el);
  return { fontSize: style.fontSize, lineHeight: style.lineHeight, height: Math.round(el.getBoundingClientRect().height * 10) / 10 };
}

/** A stand-in Obsidian CM6 editor whose DOM mirrors Obsidian's Live Preview structure (`.markdown-source-view.mod-cm6.is-live-preview`). */
function standInObsidianApp(): ObsidianApp {
  const app = new ObsidianApp();
  app.workspace = { activeEditor: null } as never;
  class MockEditor {
    value = '';
    readonly editor: { cm: { contentDOM: HTMLElement; focus: () => void }; getValue: () => string };
    constructor(_app: ObsidianApp, containerEl: HTMLElement, readonly owner: Record<string, unknown>) {
      containerEl.classList.add('markdown-source-view', 'mod-cm6', 'is-live-preview');
      const cmEditor = containerEl.ownerDocument.createElement('div');
      cmEditor.className = 'cm-editor';
      const scroller = containerEl.ownerDocument.createElement('div');
      scroller.className = 'cm-scroller';
      const sizer = containerEl.ownerDocument.createElement('div');
      sizer.className = 'cm-sizer';
      const content = containerEl.ownerDocument.createElement('div');
      content.className = 'cm-content';
      content.setAttribute('contenteditable', 'true');
      const line = containerEl.ownerDocument.createElement('div');
      line.className = 'cm-line';
      content.append(line);
      sizer.append(content);
      scroller.append(sizer);
      cmEditor.append(scroller);
      containerEl.append(cmEditor);
      content.addEventListener('focusin', () => cmEditor.classList.add('cm-focused'));
      content.addEventListener('focusout', () => cmEditor.classList.remove('cm-focused'));
      this.editor = { cm: { contentDOM: content, focus: () => content.focus() }, getValue: () => this.value };
    }
    set(value: string): void {
      this.value = value;
      const line = this.editor.cm.contentDOM.querySelector('.cm-line');
      if (line) line.textContent = value;
    }
    onUpdate(): void {}
    destroy(): void {}
  }
  class MockEditMode extends MockEditor {}
  const view = {
    editable: false,
    editMode: undefined as object | undefined,
    showEditor(): void {
      this.editMode = Object.create(MockEditMode.prototype) as object;
    },
    unload: () => undefined,
  };
  Reflect.set(app, 'embedRegistry', { embedByExtension: { md: () => view } });
  return app;
}

describe('a highlight\'s note in the live editor', () => {
  it('opens on its button alone, with the caret in it, keeps keys while focused, and Escape blurs it without hiding its text', async () => {
    const { one, where } = await opened(MIDDLE);
    const unopened = one.host.querySelector('.asi-reader-note');
    const before = where();
    noteButton(one)?.click();
    await settle();
    const focused = document.activeElement === field(one);
    await userEvent.keyboard('## Lair{Enter}- cold{PageDown}{ArrowRight}{ArrowDown}{End}{Home} {Backspace}');
    await settle();
    const typed = [one.job.reader.store.getState().highlights[0]?.note, shownPage(one), where() === before];
    await userEvent.keyboard('{Escape}');
    await settle();
    const afterEscape = [
      document.activeElement === field(one),
      field(one)?.value,
      one.host.querySelector('.asi-reader-note__text'),
      one.host.querySelector('.asi-reader-popover') !== null,
    ];
    // Once blurred, Escape closes the popover cleanly.
    const secondEscape = one.escape();
    await settle();
    expect([unopened, focused, typed, afterEscape, secondEscape, one.host.querySelector('.asi-reader-popover')]).toEqual([
      null, true, ['## Lair\n- cold', '4', true], [false, '## Lair\n- cold', null, true], true, null,
    ]);
  });

  it('shows an existing note in the live editor immediately, unfocused, adopting Obsidian editor typography with zero jump on focus/blur', async () => {
    document.body.style.setProperty('--font-text-size', '22px');
    document.body.style.setProperty('--font-ui-small', '13px');
    document.body.style.setProperty('--line-height-normal', '1.8');
    const { one } = await opened(MIDDLE, 'floating', 'Bones in the **moss**');
    const readingNode = one.host.querySelector('.asi-reader-note__text');
    const input = field(one);
    const note = one.host.querySelector<HTMLElement>('.asi-reader-note');
    if (!input || !note) throw new Error('no live note');
    const unfocusedActive = document.activeElement === input;
    const beforeNote = metricsOf(note);
    const beforeInput = metricsOf(input);
    // Reader hotkeys work while the note is visible and unfocused: Ctrl+F opens search, Escape closes search then popover.
    const findOpened = one.press('f', true);
    await settle();
    const findVisible = one.host.querySelector('.asi-book-find[data-open]') !== null;
    one.escape();
    await settle();
    // Clicking inside focuses the editor with zero font-size, line-height, or height jump.
    const unfocusedMetrics = [metricsOf(note), metricsOf(input)];
    await userEvent.click(input);
    await settle();
    const isFocused = document.activeElement === input;
    const focusedMetrics = [metricsOf(note), metricsOf(input)];
    await userEvent.keyboard('{Escape}');
    await settle();
    const blurredActive = document.activeElement === input;
    const blurredMetrics = [metricsOf(note), metricsOf(input)];
    // Once blurred by Escape, a second Escape closes the popover cleanly.
    const closedByEscape = one.escape();
    await settle();
    expect([
      readingNode,
      unfocusedActive,
      findOpened,
      findVisible,
      isFocused,
      blurredActive,
      closedByEscape,
      one.host.querySelector('.asi-reader-popover'),
      beforeNote.fontSize,
      beforeInput.fontSize,
      beforeNote.height < 60,
      focusedMetrics,
      blurredMetrics,
    ]).toEqual([
      null,
      false,
      true,
      true,
      true,
      false,
      true,
      null,
      '22px',
      '22px',
      true,
      unfocusedMetrics,
      unfocusedMetrics,
    ]);
  });

  it('adopts Obsidian Live Preview editor font size, font family, and theme colors with zero jump on focus/blur', async () => {
    const obsidianCss = document.createElement('style');
    obsidianCss.textContent = `
      .markdown-source-view.mod-cm6 .cm-scroller { font-family: Georgia, serif; font-size: var(--font-text-size); line-height: var(--line-height-normal); padding: 16px; color: rgb(210, 180, 140); overflow: auto; scrollbar-gutter: stable; }
      .markdown-source-view.mod-cm6 .cm-editor { font-size: var(--font-text-size); }
      .markdown-source-view.mod-cm6 .cm-content { padding: 4px 0 40px; }
      .markdown-source-view.mod-cm6 .cm-line { padding: 0 2px 0 6px; }
    `;
    document.head.append(obsidianCss);
    document.body.style.setProperty('--font-text-size', '22px');
    document.body.style.setProperty('--font-ui-small', '13px');
    document.body.style.setProperty('--line-height-normal', '1.8');
    const wrap = document.body.appendChild(document.createElement('div'));
    wrap.className = 'asi-importer';
    const app = standInObsidianApp();
    const job = sessionStandIn({ reader: memoryReader(bookPdf('f00d', 'Book.pdf', 9)) }, { extracted: false }).session;
    const reader: Reader = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: () => undefined, link: () => null };
    const highlight = { id: 'h1', page: 2, rects: [[100, 100, 200, 120]] as const, text: 'old gate', color: 'green' as const, createdAt: 1, note: 'Bones in the moss' };
    const root = createRoot(wrap);
    try {
      act(() => root.render(React.createElement(PanelProvider, {
        value: panelOf(job, { app: app as never }),
        children: React.createElement(ReaderProvider, {
          value: reader,
          children: React.createElement(HighlightPopover, { highlight, data: { lines: [], links: [], toPage: null }, page: PAGE }),
        }),
      })));
      // Past the popover's entrance, which scales what is measured.
      await settle();
      const card = wrap.querySelector<HTMLElement>('.asi-reader-note');
      const scroller = wrap.querySelector<HTMLElement>('.cm-scroller');
      const content = wrap.querySelector<HTMLElement>('.cm-content');
      const line = wrap.querySelector<HTMLElement>('.cm-line');
      if (!card || !scroller || !content || !line) throw new Error('no embedded editor');
      const before = [metricsOf(card), metricsOf(scroller), metricsOf(content), metricsOf(line)];
      await userEvent.click(content);
      await settle(100);
      const focused = [metricsOf(card), metricsOf(scroller), metricsOf(content), metricsOf(line)];
      const hasFocusClass = wrap.querySelector('.cm-editor.cm-focused') !== null;
      await userEvent.keyboard('{Escape}');
      await settle(100);
      const after = [metricsOf(card), metricsOf(scroller), metricsOf(content), metricsOf(line)];
      const lineStyle = getComputedStyle(line);
      expect([
        before[1]?.fontSize,
        before[3]?.fontSize,
        lineStyle.color,
        lineStyle.fontFamily.toLowerCase().includes('georgia'),
        before[0]?.height !== undefined && before[0].height < 60,
        hasFocusClass,
        focused,
        after,
        scroller.offsetWidth - scroller.clientWidth,
      ]).toEqual([
        '22px', '22px', 'rgb(210, 180, 140)', true, true, true, before, before, 0,
      ]);
    } finally {
      act(() => root.unmount());
      wrap.remove();
      obsidianCss.remove();
    }
  });

  it('is not the book\'s to search from: Ctrl+F typed in it leaves the book\'s search shut', async () => {
    const { one } = await opened(MIDDLE);
    noteButton(one)?.click();
    await settle();
    await userEvent.keyboard('{Control>}f{/Control}');
    await settle();
    expect([document.activeElement === field(one), one.host.querySelector('.asi-book-find[data-open]') !== null]).toEqual([true, false]);
  });

  for (const [name, rects, mode] of [['the page\'s foot at its right', FOOT_RIGHT, 'floating'], ['the page\'s head at its left', HEAD_LEFT, 'floating'], ['the page\'s foot over the whole view', FOOT_RIGHT, 'full'], ['the last quarter of the page', LOW, 'floating']] as const) {
    it(`stays inside the view near ${name}, grows to its limit and scrolls, and leaves the page where it was`, async () => {
      const { one, where } = await opened(rects, mode);
      const before = where();
      noteButton(one)?.click();
      await settle();
      await userEvent.keyboard(Array.from({ length: 30 }, (_, line) => `line ${line + 1}`).join('{Enter}'));
      await settle();
      const popover = one.host.querySelector('.asi-reader-popover');
      const note = one.host.querySelector<HTMLElement>('.asi-reader-note');
      const view = one.host.querySelector('.asi-book-spread');
      if (!popover || !note || !view) throw new Error('no note');
      expect([inside(popover, view), note.scrollHeight > note.clientHeight + 20, note.getBoundingClientRect().height <= 322, where() === before]).toEqual([true, true, true, true]);
    });
  }

  it('shows a constant-size sticky-note badge on headings and small text alike and opens the highlight on click', async () => {
    const one = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 4, layout: 'single' });
    book = one;
    act(() => {
      one.job.reader.edit({ type: 'highlight', highlight: { id: 'heading', page: 4, rects: [[90, 140, 320, 182]], text: 'Languages', color: 'yellow', createdAt: 1, note: 'Sentient folk tongues' } });
      one.job.reader.edit({ type: 'highlight', highlight: { id: 'small', page: 4, rects: [[90, 220, 260, 229]], text: 'Woldish', color: 'green', createdAt: 2, note: 'Common tongue of the realm' } });
      one.job.reader.edit({ type: 'highlight', highlight: { id: 'plain', page: 4, rects: [[90, 260, 220, 274]], text: 'Unnoted', color: 'blue', createdAt: 3 } });
    });
    await settle(600);
    const badges = [...one.host.querySelectorAll<HTMLButtonElement>('.asi-reader-note-badge')];
    const boxes = badges.map((badge) => badge.getBoundingClientRect());
    expect([
      one.host.querySelector('.asi-reader-mark__note'),
      badges.length,
      badges.every((badge) => badge.querySelector('svg') !== null),
      Math.round(boxes[0]?.width ?? 0),
      Math.round(boxes[0]?.height ?? 0),
      Math.round(boxes[1]?.width ?? 0),
      Math.round(boxes[1]?.height ?? 0),
    ]).toEqual([null, 2, true, 18, 18, 18, 18]);

    const second = badges[1];
    if (!second) throw new Error('missing badge');
    await userEvent.click(second);
    await settle(250);
    expect(field(one)?.value).toBe('Common tongue of the realm');
  });

  it('shows a long note low on the page inside the view, though its text is drawn after the popover is placed', async () => {
    const { one, where } = await opened(LOW, 'floating', 'The ferryman knows the way. '.repeat(120));
    const before = where();
    await settle();
    const popover = one.host.querySelector('.asi-reader-popover');
    const view = one.host.querySelector('.asi-book-spread');
    if (!popover || !view) throw new Error('no popover');
    const note = one.host.querySelector<HTMLElement>('.asi-reader-note');
    expect([(note?.scrollHeight ?? 0) > (note?.clientHeight ?? 0), inside(popover, view), where() === before]).toEqual([true, true, true]);
  });
});
