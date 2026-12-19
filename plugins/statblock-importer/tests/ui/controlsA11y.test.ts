// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Menu } from 'obsidian';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { SegmentedControl } from '../../src/ui/kit/SegmentedControl';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { BookBarMore } from '../../src/ui/scan/book/BookBarMore';
import { ImportButton } from '../../src/ui/scan/book/ImportButton';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { declarationsWithin } from '../support/stylesheet';
import { renderInBook, type BookHarness } from './bookViewHarness';

const OPTIONS = [
  { value: 'contents', label: 'Contents' },
  { value: 'bookmarks', label: 'Bookmarks' },
  { value: 'highlights', label: 'Highlights' },
] as const;

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let harness: BookHarness | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  harness?.unmount();
  harness = null;
  Reflect.set(Menu, 'shown', null);
});

function mountSegmented(): { host: HTMLDivElement; radios: () => HTMLButtonElement[] } {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  function Stateful(): React.JSX.Element {
    const [tab, setTab] = useState<string>('contents');
    return React.createElement(SegmentedControl, { value: tab, options: OPTIONS, onChange: setTab, ariaLabel: 'Lists' });
  }
  act(() => root?.render(React.createElement(Stateful)));
  return { host, radios: () => [...(host?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])] };
}

describe('book window control accessibility', () => {
  it('navigates SegmentedControl with arrow keys, Home and End using roving tabIndex, and keeps book keys from turning pages', () => {
    const { radios } = mountSegmented();
    const keys = new ScanKeys();
    const steps: number[] = [];
    keys.use((step) => steps.push(step));
    expect(radios().map((each) => [each.getAttribute('aria-checked'), each.tabIndex])).toEqual([['true', 0], ['false', -1], ['false', -1]]);

    const press = (key: string): void => {
      const active = document.activeElement as HTMLElement;
      let bookTook: boolean | null = null;
      active.addEventListener('keydown', (event) => {
        if (event instanceof KeyboardEvent) bookTook = keys.step(1, event);
      }, { once: true });
      act(() => {
        active.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
      expect(bookTook).toBe(false);
    };

    act(() => radios()[0]?.focus());
    press('ArrowRight');
    expect([document.activeElement?.textContent, radios()[1]?.getAttribute('aria-checked'), radios()[1]?.tabIndex]).toEqual(['Bookmarks', 'true', 0]);
    press('End');
    expect([document.activeElement?.textContent, radios()[2]?.getAttribute('aria-checked')]).toEqual(['Highlights', 'true']);
    press('ArrowRight');
    expect([document.activeElement?.textContent, radios()[0]?.getAttribute('aria-checked')]).toEqual(['Contents', 'true']);
    press('ArrowLeft');
    expect([document.activeElement?.textContent, radios()[2]?.getAttribute('aria-checked')]).toEqual(['Highlights', 'true']);
    press('Home');
    expect([document.activeElement?.textContent, radios()[0]?.getAttribute('aria-checked')]).toEqual(['Contents', 'true']);
    expect(steps).toEqual([]);
  });

  it('tracks aria-expanded on menu buttons across Obsidian Menu open and hide', () => {
    const draft = draftOf(bookPdf('abc', 'Guide.pdf', 9), [fiveE(1, 'Goblin')], CHOICE);
    harness = renderInBook(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(ImportButton, { onOptions: () => undefined, onUndo: () => undefined }),
        React.createElement(BookBarMore, { tickAll: { label: 'Select all', disabled: false, run: () => undefined }, onSystem: () => undefined }),
      ),
      draft,
    );
    for (const label of [t('book.import.more'), t('book.more')]) {
      const button = harness.host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
      expect(button?.getAttribute('aria-expanded')).toBe('false');
      harness.click(button);
      expect(button?.getAttribute('aria-expanded')).toBe('true');
      const shown = Reflect.get(Menu, 'shown') as { hide?: () => void } | null;
      act(() => shown?.hide?.());
      expect(button?.getAttribute('aria-expanded')).toBe('false');
    }
  });

  it('guards tooltip animations and button press scale under prefers-reduced-motion', () => {
    const reduced = '@media (prefers-reduced-motion: reduce)';
    expect(declarationsWithin(reduced, '.asi-importer .tooltip-content', 'src/ui/kit/tooltip.scss')).toContain('animation: none');
    expect(declarationsWithin(reduced, '.asi-importer .asi-close-btn.btn:active')).toContain('transform: none');
    expect(declarationsWithin(reduced, '.asi-importer .asi-icon-button:active:not(:disabled)')).toContain('transform: none');
    expect(declarationsWithin(reduced, '.asi-importer .asi-reader-popover__color:active')).toContain('transform: none');
  });
});
