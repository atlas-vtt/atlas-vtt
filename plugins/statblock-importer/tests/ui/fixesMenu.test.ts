// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { Menu } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import type { ExtractionState } from '../../src/extract/extractionState';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { FixesDialog } from '../../src/ui/scan/book/FixesDialog';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const SETTINGS = { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings };
const frame = (page: number): FieldFix['statblock'] => ({ parts: [{ page, rect: [36, 72, 300, 400] }] });

/** The bar and the list of fixes its menu opens, as the book view sets them. */
function Bar(): React.JSX.Element {
  const [listing, setListing] = useState(false);
  return React.createElement(React.Fragment, null,
    React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onFixes: () => setListing(true), onUndo: () => undefined }),
    React.createElement(FixesDialog, { open: listing, onClose: () => setListing(false) }));
}

interface ShownItem {
  readonly title: string;
  readonly handler: ((event: MouseEvent) => unknown) | null;
}

describe('the fixes a book was taught', () => {
  it('are listed under the bar\'s menu from the first fix on, and any one of them is taken back there', () => {
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(2, 'Goblin')], CHOICE);
    const first: FieldFix = { statblock: frame(1), key: 'hp', value: { kind: 'typed', text: '31' } };
    const second: FieldFix = { statblock: frame(2), key: 'ac', value: { kind: 'typed', text: '12' } };
    const unfix = vi.fn(async (_drop: (fix: FieldFix) => boolean) => undefined);
    const teacher = { unfix, resume: vi.fn(async () => undefined), seen: vi.fn() };
    const teach = (fixes: readonly FieldFix[]): Partial<ExtractionState> => ({ teach: { state: { phase: { kind: 'settled' }, step: 1, read: true, toCheck: 0, fixes: [] }, fixes, corrections: [], result: null } });
    const harness = renderInBook(React.createElement(Bar), draft, null, { template: bookTemplate(draft), ...teach([]) }, 1, SETTINGS, { teacher, teaches: true });
    unloadAfterTest(() => {
      harness.unmount();
      Reflect.set(Menu, 'shown', null);
    });
    const menu = (): ShownItem[] => {
      harness.click(harness.host.querySelector('.asi-book-bar__more'));
      return (Reflect.get(Menu, 'shown') as { items: ShownItem[] } | null)?.items ?? [];
    };
    expect(menu().map((item) => item.title)).not.toContain('Fixes (1)');
    harness.set(teach([first]));
    expect(menu().map((item) => item.title)).toContain('Fixes (1)');
    harness.set(teach([first, second, { statblock: frame(2), key: 'name', value: { kind: 'right' } }]));
    const list = menu().find((item) => item.title === 'Fixes (2)');
    act(() => {
      list?.handler?.(new MouseEvent('click'));
    });
    const removes = [...document.body.querySelectorAll<HTMLButtonElement>('.asi-book-fixes__row button')];
    expect(removes).toHaveLength(2);
    harness.click(removes[1] ?? null);
    const drop = unfix.mock.calls[0]?.[0];
    expect([drop?.(first), drop?.(second)]).toEqual([false, true]);
  });
});
