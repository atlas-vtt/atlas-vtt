// @vitest-environment jsdom
import React, { act } from 'react';
import { Menu } from 'obsidian';
import { afterEach, describe, expect, it } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import type { StatblockSheetProps } from '../../src/atlas/atlasLibrary';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import type { FieldRegions } from '../../src/scanJob/fieldRegions';
import { useDraft } from '../../src/ui/scan/book/BookContext';
import { highlightOn } from '../../src/ui/scan/book/fieldHighlight';
import { StatblockBox } from '../../src/ui/scan/book/StatblockBox';
import { partsOn } from '../../src/scanJob/book/statblockParts';
import { Strip } from '../../src/ui/scan/book/Strip';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const PAGE = { width: 612, height: 792 };
const REGIONS: FieldRegions = { ac: [[40, 120, 90, 130]], stats: [[40, 160, 290, 190]], 'stats.5': [[210, 176, 290, 190]] };
const CHA = 'Charisma could not be confirmed from the modifier.';
const AC = 'The armour class is doubtful.';
const BY_HAND = 'Added by hand: check every value.';

/** Aboleth, read with three doubts and where its values stand, on the spread in view. */
function book(): BookDraft {
  const aboleth = { ...fiveE(1, 'Aboleth', {}, ['CHA:doubtful', 'ac-doubtful', 'added-by-hand']), regions: REGIONS };
  return draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [aboleth], CHOICE);
}

/** Atlas's sheet as a stand-in that keeps the props it was told last. */
function atlasSheet(): { library: Atlas; last: () => StatblockSheetProps } {
  let last: StatblockSheetProps | null = null;
  const library: Atlas = {
    systems: null,
    tokens: null,
    books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null,
    sheet: (_host, props) => {
      last = props;
      return { update: (next) => { last = next; }, destroy: () => undefined };
    },
  };
  return {
    library,
    last: () => {
      if (!last) throw new Error('The sheet was never drawn.');
      return last;
    },
  };
}

/** The box of the book's statblock, as the page draws it from the draft as it is now. */
function Box(): React.JSX.Element | null {
  const part = partsOn(useDraft().statblocks, 1)[0];
  return part ? React.createElement(StatblockBox, { part, page: PAGE }) : null;
}

function render(atlas: ReturnType<typeof atlasSheet>): BookHarness {
  const draft = book();
  const strip = renderInBook(React.createElement(React.Fragment, null, React.createElement(Strip), React.createElement(Box)), draft, atlas.library, { template: bookTemplate(draft) }, 1);
  strip.open('statblock-1');
  return strip;
}

const badge = (view: BookHarness): string | null => view.host.querySelector('.asi-book-box__doubt')?.textContent ?? null;

function menuTitles(view: BookHarness): string[] {
  act(() => view.host.querySelector('.asi-book-box')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })));
  return ((Reflect.get(Menu, 'shown') as { items: { title: string }[] } | null)?.items ?? []).map((item) => item.title);
}

let view: BookHarness | null = null;
afterEach(() => {
  view?.unmount();
  Reflect.set(Menu, 'shown', null);
});

describe('a statblock\'s doubts beside its values', () => {
  it('hands Atlas\'s sheet a mark on each value in doubt, and leaves the box\'s menu the doubt about no value', () => {
    const atlas = atlasSheet();
    view = render(atlas);
    expect(atlas.last().marks).toEqual({ 'stats.5': { text: CHA }, ac: { text: AC } });
    expect(badge(view)).toBe('3 doubts');
    expect(menuTitles(view)[0]).toBe(BY_HAND);
    expect(menuTitles(view)).not.toContain(AC);
  });

  it('dismisses the doubts on a value whose check was pressed, from the sheet, the badge and the draft', () => {
    const atlas = atlasSheet();
    view = render(atlas);
    act(() => atlas.last().onAccept?.('stats.5'));
    expect(view.draft().statblocks[0]?.accepted).toEqual(['CHA:doubtful']);
    expect(atlas.last().marks).toEqual({ ac: { text: AC } });
    expect(badge(view)).toBe('2 doubts');
  });

  it('takes the mark off a value the user changed, and counts it no more', () => {
    const atlas = atlasSheet();
    view = render(atlas);
    act(() => atlas.last().onChange({ ...atlas.last().values, ac: 19 }));
    expect(atlas.last().marks).toEqual({ 'stats.5': { text: CHA } });
    expect(badge(view)).toBe('2 doubts');
  });

  it('lights where the value under the pointer was read, on its own page only, and nothing for a value without a place', () => {
    const atlas = atlasSheet();
    view = render(atlas);
    const statblock = view.draft().statblocks[0] ?? null;
    act(() => atlas.last().onHover?.('stats.5'));
    expect(view.viewer().field).toEqual({ statblockId: 'statblock-1', key: 'stats.5' });
    expect(highlightOn(view.viewer(), statblock, 1)).toEqual([[210, 176, 290, 190]]);
    expect(highlightOn(view.viewer(), statblock, 2)).toEqual([]);
    act(() => atlas.last().onHover?.('senses'));
    expect(highlightOn(view.viewer(), statblock, 1)).toEqual([]);
    act(() => atlas.last().onHover?.('stats.2'));
    expect(highlightOn(view.viewer(), statblock, 1)).toEqual([[40, 160, 290, 190]]);
    act(() => atlas.last().onHover?.(null));
    expect(view.viewer().field).toBeNull();
    const { regions: _regions, ...unplaced } = statblock ?? { id: 'statblock-1', page: 1 };
    act(() => atlas.last().onHover?.('ac'));
    expect(highlightOn(view.viewer(), unplaced, 1)).toEqual([]);
  });
});
