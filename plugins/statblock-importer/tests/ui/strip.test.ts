// @vitest-environment jsdom
import React, { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import type { StatblockSheetProps } from '../../src/atlas/atlasLibrary';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { StatblockBox } from '../../src/ui/scan/book/StatblockBox';
import { partsOn } from '../../src/scanJob/book/statblockParts';
import { Strip } from '../../src/ui/scan/book/Strip';
import { valueMarks } from '../../src/ui/scan/book/CardValues';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const PAGE = { width: 612, height: 792 };

/** Aboleth and Goblin on the spread in view, Ogre on the next. */
function book(): BookDraft {
  return draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['CHA:doubtful']), fiveE(2, 'Goblin'), fiveE(3, 'Ogre')], CHOICE);
}

/** Atlas's sheet as a stand-in: it writes the statblock's name into its host and keeps the props it was told last. */
function atlasSheet(): { library: Atlas; last: () => StatblockSheetProps | null } {
  let last: StatblockSheetProps | null = null;
  const draw = (host: HTMLElement, props: StatblockSheetProps): void => {
    last = props;
    host.textContent = String(props.values.name);
  };
  const library: Atlas = {
    systems: null,
    tokens: null,
    books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null,
    sheet: (host, props) => {
      draw(host, props);
      return { update: (next) => draw(host, next), destroy: () => host.replaceChildren() };
    },
  };
  return { library, last: () => last };
}

/** The strip with Aboleth open. */
function render(draft: BookDraft, atlas: ReturnType<typeof atlasSheet>, boxes = false): BookHarness {
  const parts = boxes ? [1, 2, 3].flatMap((page) => partsOn(draft.statblocks, page)).map((part) => React.createElement(StatblockBox, { key: part.statblock.id, part, page: PAGE })) : [];
  const strip = renderInBook(React.createElement(React.Fragment, null, React.createElement(Strip, NO_UNDO), ...parts), draft, atlas.library, { template: bookTemplate(draft) }, 1);
  strip.open('statblock-1');
  return strip;
}

const NO_UNDO = { onUndo: (): void => undefined };
let view: BookHarness | null = null;
afterEach(() => view?.unmount());

describe('the strip beside a book', () => {
  it('holds Atlas\'s sheet of the statblock shown and over it the ways back and to its page, with Approve only while something is left to check: no tick, no template, no art buttons', () => {
    const atlas = atlasSheet();
    view = render(book(), atlas);
    const strip = view.host.querySelector('.asi-book-strip');
    expect([...(strip?.querySelectorAll('.asi-side-stage__side:not([inert]) :is(button, select, input, h3, ul)') ?? [])].map((control) => control.textContent)).toEqual(['Statblocks', 'Approve', 'Page 2']);
    const shown = [...(strip?.querySelector('.asi-side-stage__side:not([inert]) .asi-book-strip__scroller')?.children ?? [])];
    expect(shown.map((child) => child.className)).toEqual(['asi-book-statblock']);
    expect([...(shown[0]?.children ?? [])].map((child) => child.className)).toEqual(['asi-book-sheet']);
    const head = (): (string | null)[] => [...(strip?.querySelectorAll('.asi-back-bar button') ?? [])].map((button) => button.textContent);
    view.click(strip?.querySelector('.asi-back-bar button:nth-of-type(2)'));
    expect([view.edits.at(-1), head()]).toEqual([{ type: 'acceptDoubts', id: 'statblock-1', flags: ['CHA:doubtful'] }, ['Statblocks', 'Page 2']]);
    view.open('statblock-2');
    expect(head()).toEqual(['Statblocks', 'Page 3']);
  });

  it('offers Approve on a taught book for a value teaching asks about, and for a statblock without one no more than elsewhere', () => {
    const draft = draftReducer(book(), { type: 'tickAll', included: true });
    const unsure = [{ statblock: { parts: [{ page: 2, rect: [36, 72, 300, 400] as const }] }, key: 'speed', why: 'empty' as const, certainty: 0 }];
    const { speed: _speed, ...fields } = draft.statblocks[1]?.fields ?? {};
    const asked = { ...draft, statblocks: draft.statblocks.map((statblock) => (statblock.id === 'statblock-2' ? { ...statblock, fields } : statblock)) };
    view = renderInBook(React.createElement(Strip, NO_UNDO), asked, atlasSheet().library, { template: bookTemplate(draft), teach: { state: { phase: { kind: 'settled' }, step: 1, read: true, toCheck: 1, fixes: [], unsure }, fixes: [], corrections: [], result: null } }, 1, {}, { teacher: { seen: vi.fn() }, teaches: true });
    const offered = (id: string): boolean => {
      view?.open(id);
      return [...(view?.host.querySelectorAll('.asi-back-bar button') ?? [])].some((button) => button.textContent === 'Approve');
    };
    expect(['statblock-1', 'statblock-2', 'statblock-3'].map(offered)).toEqual([true, true, false]);
  });

  it('offers no Approve for what it cannot confirm: a line no value took, a value the sheet has no field for, and before the sheet stands', () => {
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['stray:Lair (Swamp)']), fiveE(2, 'Goblin', {}, ['field-check:wingspan']), fiveE(3, 'Ogre', {}, ['CHA:doubtful'])], CHOICE);
    const approve = (id: string, scan: Parameters<BookHarness['set']>[0] = {}): boolean => {
      view?.open(id);
      view?.set(scan);
      return [...(view?.host.querySelectorAll('.asi-back-bar button') ?? [])].some((button) => button.textContent === 'Approve');
    };
    view = renderInBook(React.createElement(Strip, NO_UNDO), draft, atlasSheet().library, { template: bookTemplate(draft) }, 1);
    expect(['statblock-1', 'statblock-2', 'statblock-3'].map((id) => approve(id))).toEqual([false, false, true]);
    expect(approve('statblock-3', { template: null })).toBe(false);
  });

  it('shows the statblock whose box was pressed, and keeps it while the pointer passes over others', () => {
    const atlas = atlasSheet();
    view = render(book(), atlas, true);
    // jsdom has no PointerEvent: React hears its pointer events by their names.
    const [aboleth, goblin] = view.host.querySelectorAll('.asi-book-box');
    const shown = (): string | null | undefined => view?.host.querySelector('.asi-book-statblock')?.textContent;
    act(() => goblin?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
    expect([shown(), goblin?.getAttribute('data-hovered')]).toEqual(['Aboleth', 'true']);
    view.click(goblin?.querySelector('.asi-book-box__pick'));
    act(() => aboleth?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
    expect(shown()).toBe('Goblin');
  });

  it('takes the art Atlas\'s token panel chooses as the statblock\'s, and shows its picture in the sheet', () => {
    const atlas = atlasSheet();
    view = render(book(), atlas);
    expect(atlas.last()?.art).toMatchObject({ src: null });
    expect(atlas.last()?.art).not.toHaveProperty('collectionId');
    act(() => atlas.last()?.art?.onChoose({ kind: 'token', tokenId: 'old1', imagePath: 'atlas-vtt/assets/ooze.png', name: 'Grey ooze', linkedNote: null }));
    expect(view.draft().statblocks[0]?.art).toEqual({ kind: 'vault', path: 'atlas-vtt/assets/ooze.png', token: 'old1' });
    expect(atlas.last()?.art?.src).toBe('vault:atlas-vtt/assets/ooze.png');
    act(() => atlas.last()?.art?.onChoose({ kind: 'image', path: 'Art/aboleth.png' }));
    expect([view.draft().statblocks[0]?.art, atlas.last()?.art?.src]).toEqual([{ kind: 'vault', path: 'Art/aboleth.png' }, 'vault:Art/aboleth.png']);
    act(() => atlas.last()?.art?.onChoose({ kind: 'remove' }));
    expect([view.draft().statblocks[0]?.art, atlas.last()?.art?.src]).toEqual([null, null]);
  });

  it('has Atlas\'s panel list the tokens of the collection the book imports into', () => {
    const atlas = atlasSheet();
    view = render(draftReducer(book(), { type: 'chooseCollection', collectionId: 'c1' }), atlas);
    expect(atlas.last()?.art?.collectionId).toBe('c1');
  });

  it('marks the value the last fix changed with a dot while the strip shows the statblock, and hears it seen once the strip leaves it', () => {
    const atlas = atlasSheet();
    const draft = book();
    const seen = vi.fn();
    const fix = { statblock: { parts: [{ page: 2, rect: [36, 72, 300, 400] as const }] }, key: 'speed', value: { kind: 'region', words: [] } } as const;
    const result = { fix, reach: 'kind', changed: ['statblock-2', 'statblock-1'], kept: [], differ: [], unseen: ['statblock-1'] } as const;
    view = renderInBook(React.createElement(Strip, NO_UNDO), draft, atlas.library, { template: bookTemplate(draft), teach: { state: { phase: { kind: 'settled' }, step: 2, read: true, toCheck: 0, fixes: [] }, fixes: [], corrections: [], result } }, 1, {}, { teacher: { seen }, teaches: true });
    view.open('statblock-1');
    expect(atlas.last()?.marks?.speed).toEqual({ text: 'Changed by your fix', tone: 'changed' });
    expect(atlas.last()?.marks?.cha).toBeUndefined();
    expect(valueMarks({ speed: { text: 'Speed is doubtful.' } }, 'speed', 'Changed by your fix')).toEqual({ speed: { text: 'Speed is doubtful. Changed by your fix' } });
    expect(typeof atlas.last()?.onFix).toBe('function');
    view.unmount();
    expect(seen).toHaveBeenCalledWith('statblock-1');
    view = null;
  });

  it('arms a value pointed at from Atlas\'s sheet, a part of it by the value, and turns the view to its statblock\'s page', () => {
    const atlas = atlasSheet();
    const draft = book();
    view = renderInBook(React.createElement(Strip, NO_UNDO), draft, atlas.library, { template: bookTemplate(draft) }, 1);
    view.open('statblock-1');
    act(() => atlas.last()?.onFix?.('stats.5'));
    expect([view.viewer().tool, view.viewer().turn]).toEqual([{ kind: 'point', statblockId: 'statblock-1', key: 'stats', drag: null }, 1]);
  });
});
