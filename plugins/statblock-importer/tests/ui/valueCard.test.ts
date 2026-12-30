// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TeachView } from '../../src/extract/extractionState';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import type { TeachState } from '../../src/teach/teachMachine';
import type { FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import { useBookView, useDraft } from '../../src/ui/scan/book/BookContext';
import { FieldEditor } from '../../src/ui/scan/book/FieldEditor';
import { useFixActions } from '../../src/ui/scan/book/useFixActions';
import { StatusLine } from '../../src/ui/scan/book/StatusLine';
import { Question } from '../../src/ui/scan/book/Question';
import { TeachOverlay } from '../../src/ui/scan/book/TeachOverlay';
import { useTeaching } from '../../src/ui/scan/book/useTeaching';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE, tickedDraftOf } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const SIZE = { width: 612, height: 792 };
const FRAME = { id: 'statblock-1', parts: [{ page: 1, rect: [36, 72, 300, 400] as const }] };

/** Three statblocks of one kind; the first lacks its speed. */
function book(): BookDraft {
  const { speed: _speed, ...lacking } = fiveE(1, 'Aboleth').fields;
  const draft = tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [{ ...fiveE(1, 'Aboleth'), fields: lacking }, fiveE(2, 'Goblin'), fiveE(3, 'Ogre')], CHOICE);
  return { ...draft, statblocks: draft.statblocks.map((statblock) => ({ ...statblock, kind: 'creature' })) };
}

function teacher(): Record<'fix' | 'edited' | 'fixAll' | 'unfix' | 'resume' | 'seen', ReturnType<typeof vi.fn>> {
  return { fix: vi.fn(async () => undefined), edited: vi.fn(async () => undefined), fixAll: vi.fn(async () => undefined), unfix: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), seen: vi.fn() };
}

function teach(state: Partial<TeachState>, view: Partial<TeachView> = {}): { teach: TeachView } {
  return { teach: { state: { phase: { kind: 'idle' }, step: 1, found: 3, toCheck: 2, fixes: [], ...state }, fixes: [], corrections: [], result: null, ...view } };
}

const ASKING = { phase: { kind: 'asking', question: { kind: 'value', statblock: FRAME, key: 'speed', why: 'empty', certainty: 0 } } } as const;
const button = (harness: BookHarness, text: string): HTMLButtonElement | undefined => [...harness.host.querySelectorAll('button')].find((each) => each.textContent === text);

function Follow(): React.JSX.Element {
  useTeaching();
  return React.createElement(React.Fragment, null, React.createElement(TeachOverlay, { page: 1, size: SIZE }), React.createElement(Question));
}

function Line(): React.JSX.Element | null {
  return React.createElement(StatusLine, { viewer: useBookView().viewer });
}

let harness: BookHarness | null = null;
afterEach(() => harness?.unmount());

describe('the question about a value', () => {
  it('asks about an empty value of the statblock shown by its outlined box, for that statblock alone, and arms nothing before Point on page is pressed', () => {
    const taught = teacher();
    const draft = book();
    harness = renderInBook(React.createElement(Follow), draft, null, { template: bookTemplate(draft), ...teach(ASKING) }, 1, {}, { teacher: taught, teaches: true });
    harness.open('statblock-1');
    expect(harness.host.querySelector('.asi-value-card__field')?.textContent).toBe('Speed');
    expect(harness.host.querySelector('.asi-value-card .asi-question__text')?.textContent).toBe('Nothing read here');
    expect(harness.host.querySelector('.asi-teach-asked')).not.toBeNull();
    expect(harness.viewer().tool.kind).toBe('browse');
    const point = (): Element | null | undefined => harness?.host.querySelector('[aria-label="Point on page"]');
    harness.click(point());
    expect([harness.viewer().tool, point()?.getAttribute('aria-pressed')]).toEqual([{ kind: 'point', statblockId: 'statblock-1', key: 'speed', drag: null }, 'true']);
    harness.click(point());
    expect([harness.viewer().tool.kind, point()?.getAttribute('aria-pressed')]).toEqual(['browse', 'false']);
  });

  it('takes words pointed at on the page, or typed, as text', () => {
    const draft = book();
    const actions: { current: ReturnType<typeof useFixActions> | null } = { current: null };
    function Actions(): null {
      actions.current = useFixActions();
      return null;
    }
    harness = renderInBook(React.createElement(Actions), draft, null, { template: bookTemplate(draft) });
    const [statblock] = draft.statblocks;
    if (!statblock) throw new Error('The book has no statblock.');
    const rect = [40, 80, 90, 90] as const;
    React.act(() => {
      actions.current?.pointed(statblock, 'speed', { words: [{ text: '[20](obsidian://x)', rect, line: 0 }] as never, text: '[20](obsidian://x)', parts: [{ page: 1, rect }] });
      actions.current?.typed(statblock, 'speed', '`$= 1`');
    });
    expect(harness.edits.flatMap((edit) => (edit.type === 'setField' ? [edit.value] : []))).toEqual(['\\[20\\]\\(obsidian\\://x)', '\\`\\$= 1\\`']);
  });

  it('confirms the value with Right, which is taught, and sets nothing with Empty and a typed value with Type on that statblock alone', () => {
    const taught = teacher();
    const draft = book();
    harness = renderInBook(React.createElement(Question), draft, null, { template: bookTemplate(draft), ...teach(ASKING) }, 1, {}, { teacher: taught, teaches: true });
    harness.open('statblock-1');
    harness.click(button(harness, 'Right'));
    harness.click(button(harness, 'Empty'));
    harness.click(button(harness, 'Type'));
    const input = harness.host.querySelector<HTMLInputElement>('.asi-value-card__input');
    expect(input).not.toBeNull();
    React.act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      set?.call(input, '20 ft.');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    React.act(() => { input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(taught.fix.mock.calls.map((call) => call[0] as FieldFix).map((fix) => [fix.key, fix.value])).toEqual([['speed', { kind: 'right' }]]);
    expect(harness.edits.filter((edit) => edit.type === 'setField')).toEqual([undefined, '20 ft.'].map((value) => ({ type: 'setField', id: 'statblock-1', key: 'speed', value })));
    expect((taught.fix.mock.calls[0]?.[0] as FieldFix | undefined)?.statblock).toEqual(FRAME);
  });

  it('ends the pointing it armed once it is answered, Right, Empty or a value typed, so the line no longer asks for a drag once all is checked', () => {
    for (const answer of ['Right', 'Empty', 'Type']) {
      const draft = book();
      harness = renderInBook(React.createElement(React.Fragment, null, React.createElement(Follow), React.createElement(Line)), draft, null, { template: bookTemplate(draft), ...teach(ASKING) }, 1, {}, { teacher: teacher(), teaches: true });
      harness.open('statblock-1');
      harness.click(harness.host.querySelector('[aria-label="Point on page"]'));
      expect(harness.viewer().tool.kind).toBe('point');
      harness.click(button(harness, answer));
      const input = harness.host.querySelector<HTMLInputElement>('.asi-value-card__input');
      if (input) {
        React.act(() => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '20 ft.');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        React.act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
      }
      harness.set(teach({ phase: { kind: 'settled' }, toCheck: 0 }));
      expect([answer, harness.viewer().tool.kind, harness.host.querySelector('.asi-book-status')?.textContent]).toEqual([answer, 'browse', 'Every field checked. Ready to import.']);
      harness.unmount();
      harness = null;
    }
  });
});

describe('a value armed for pointing from the sheet', () => {
  const BOX = { kind: 'statblock', candidate: { parts: [{ page: 1, rect: [320, 420, 580, 700] }], certainty: 0.5 } } as const;

  /** The page with teaching's question, the line over it, and the statblock's CR in the sheet with its Point on page. */
  function armedFrom(state: Partial<TeachState>, taught = teacher()): BookHarness {
    const draft = book();
    const statblock = draft.statblocks[0];
    if (!statblock) throw new Error('no statblock');
    const cr = React.createElement(FieldEditor, { statblock, listed: { key: 'cr', label: 'CR', field: { key: 'cr', label: 'CR', type: 'rating' } } });
    const view = renderInBook(React.createElement(React.Fragment, null, React.createElement(Follow), React.createElement(Line), cr), draft, null, { template: bookTemplate(draft), ...teach(state) }, 1, {}, { teacher: taught, teaches: true });
    view.click(view.host.querySelector('.asi-book-field__point'));
    return view;
  }

  const armedKey = (view: BookHarness): string | null => {
    const { tool } = view.viewer();
    return tool.kind === 'point' ? tool.key : null;
  };
  const cards = (view: BookHarness): (string | null)[] => [...view.host.querySelectorAll('.asi-question')].map((card) => card.querySelector('.asi-value-card__field, .asi-question__text')?.textContent ?? null);

  it('shows the armed value\'s card, saying to drag over it, in place of the card of another value teaching asks about, and its answers are that value\'s', () => {
    const taught = teacher();
    harness = armedFrom(ASKING, taught);
    expect(cards(harness)).toEqual(['CR']);
    expect(harness.host.querySelector('.asi-book-status')?.textContent).toBe('Drag over the words of CR. Escape cancels.');
    harness.click(button(harness, 'Right'));
    expect(taught.fix.mock.calls.map((call) => (call[0] as FieldFix).key)).toEqual(['cr']);
  });

  it('shows the armed value\'s card alone over an open question whether a box is a statblock, and on a value nothing asks about, with the line saying what is armed', () => {
    harness = armedFrom({ phase: { kind: 'asking', question: BOX } });
    expect(cards(harness)).toEqual(['CR']);
    expect(harness.host.querySelector('.asi-book-status')?.textContent).toBe('Drag over the words of CR. Escape cancels.');
    harness.unmount();
    harness = armedFrom({ phase: { kind: 'settled' } });
    expect(cards(harness)).toEqual(['CR']);
    expect(harness.host.querySelector('.asi-book-status')?.textContent).toBe('Drag over the words of CR. Escape cancels.');
  });

  it('stays armed, its card up, when a step comes back with another question about its statblock, which is asked once the user\'s ends', () => {
    harness = armedFrom({ phase: { kind: 'settled' } });
    harness.set(teach({ ...ASKING, step: 2 }));
    expect([armedKey(harness), cards(harness)]).toEqual(['cr', ['CR']]);
    harness.click(button(harness, 'Empty'));
    expect([armedKey(harness), cards(harness)]).toEqual([null, ['Speed']]);
  });

  it('lets go of the value armed once it is answered by any path: an edit in the sheet, All right on its statblock, an answer to a part of it', () => {
    /** What Atlas's sheet hands the book for the statblock shown, as buttons. */
    function Sheet(): React.JSX.Element {
      const actions = useFixActions();
      const statblock = useDraft().statblocks[0];
      const run = (name: string, act: () => void): React.ReactElement => React.createElement('button', { key: name, type: 'button', onClick: act }, name);
      return React.createElement(React.Fragment, null,
        statblock && run('edit', () => actions.edited(statblock, { ...statblock.fields, cr: '11' })),
        statblock && run('all', () => actions.allRight(statblock)),
        statblock && run('part', () => actions.right(statblock, 'cr.1')));
    }
    for (const answer of ['edit', 'all', 'part']) {
      const draft = book();
      const statblock = draft.statblocks[0];
      if (!statblock) throw new Error('no statblock');
      const cr = React.createElement(FieldEditor, { statblock, listed: { key: 'cr', label: 'CR', field: { key: 'cr', label: 'CR', type: 'rating' } } });
      harness = renderInBook(React.createElement(React.Fragment, null, React.createElement(Follow), React.createElement(Line), cr, React.createElement(Sheet)), draft, null, { template: bookTemplate(draft), ...teach({ phase: { kind: 'settled' } }) }, 1, {}, { teacher: teacher(), teaches: true });
      harness.open('statblock-1');
      harness.click(harness.host.querySelector('.asi-book-field__point'));
      harness.click(button(harness, answer));
      expect([answer, armedKey(harness), cards(harness).includes('CR')]).toEqual([answer, null, false]);
      harness.unmount();
      harness = null;
    }
  });

  it('is a turn of the user to the value: the view turns to its page, as Next to check does', () => {
    harness = armedFrom({ phase: { kind: 'settled' } });
    expect(harness.viewer().turn).toBe(1);
    harness.unmount();
    // Speed, nothing read and no question of teaching's, is the statblock's value question: its card's own Point on page.
    const unread = book();
    harness = renderInBook(React.createElement(Follow), unread, null, { template: bookTemplate(unread), ...teach({ phase: { kind: 'settled' }, unsure: [{ statblock: FRAME, key: 'speed', why: 'empty', certainty: 0 }] }) }, 1, {}, { teacher: teacher(), teaches: true });
    harness.open('statblock-1');
    expect([harness.viewer().tool.kind, harness.viewer().turn]).toEqual(['browse', null]);
    harness.click(harness.host.querySelector('.asi-value-card [aria-label="Point on page"]'));
    expect([armedKey(harness), harness.viewer().turn]).toEqual(['speed', 1]);
  });
});

describe('the line over a fix\'s spread', () => {
  const fix: FieldFix = { statblock: FRAME, key: 'speed', value: { kind: 'region', words: [{ text: '30', page: 1, line: 4, rect: [60, 120, 72, 130] }] } };

  it('says how many statblocks the fix changed, turns to them on Show, takes the fix back on Undo, and gives kept values the new reading on Change those too', () => {
    const taught = teacher();
    const draft = book();
    const result = { fix, reach: 'kind', changed: ['statblock-1', 'statblock-3'], kept: ['statblock-2'], differ: [], unseen: ['statblock-3'] } as const;
    harness = renderInBook(React.createElement(() => React.createElement(StatusLine, { viewer: useBookView().viewer })), draft, null, { template: bookTemplate(draft), ...teach({ phase: { kind: 'settled' } }, { result }) }, 1, {}, { teacher: taught, teaches: true });
    expect(harness.host.querySelector('.asi-book-status--fix')?.textContent).toBe('Speed: changed in 2 statblocks.ShowUndo1 you checked kept its value.Change it too');
    harness.click(button(harness, 'Show'));
    expect([harness.viewer().page, harness.viewer().shown]).toEqual([3, 'statblock-3']);
    harness.click(button(harness, 'Change it too'));
    expect(harness.edits).toContainEqual({ type: 'resetField', id: 'statblock-2', key: 'speed' });
    harness.click(button(harness, 'Undo'));
    const [keptRight, undo] = taught.unfix.mock.calls.map((call) => call[0] as (each: FieldFix) => boolean);
    expect(keptRight?.({ statblock: { id: 'statblock-2', parts: [{ page: 2, rect: [36, 72, 300, 400] }] }, key: 'speed', value: { kind: 'right' } })).toBe(true);
    expect(keptRight?.(fix)).toBe(false);
    expect([undo?.(fix), undo?.({ ...fix })]).toEqual([true, false]);
  });

  it('says a fix that reached no other statblock fixed its own, and names the statblock other fixes now differ from', () => {
    const draft = book();
    const other: FieldFix = { statblock: { id: 'statblock-2', parts: [{ page: 2, rect: [36, 72, 300, 400] }] }, key: 'speed', value: { kind: 'typed', text: '5 ft.' } };
    const result = { fix, reach: 'statblock', changed: ['statblock-1'], kept: [], differ: [other], unseen: [] } as const;
    harness = renderInBook(React.createElement(() => React.createElement(StatusLine, { viewer: useBookView().viewer })), draft, null, { template: bookTemplate(draft), ...teach({ phase: { kind: 'settled' } }, { result }) }, 1, {}, { teacher: teacher(), teaches: true });
    expect(harness.host.querySelector('.asi-book-status--fix')?.textContent).toBe('Speed: fixed in this statblock.Undo1 differs from your fix on Aboleth.Show');
  });
});
