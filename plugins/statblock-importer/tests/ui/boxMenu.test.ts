// @vitest-environment jsdom
import React, { act } from 'react';
import { Menu } from 'obsidian';
import { afterEach, describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { useDraft } from '../../src/ui/scan/book/BookContext';
import { templateChoices } from '../../src/ui/scan/book/boxMenu';
import { StatblockBox } from '../../src/ui/scan/book/StatblockBox';
import { partsOn } from '../../src/scanJob/book/statblockParts';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const PAGE = { width: 612, height: 792 };
const FIVE_E = templatesFrom([]).find((template) => template.id === CHOICE.templateId)!;
/** The templates the job holds: the book's, and one of the vault. */
const TEMPLATES = [FIVE_E, { ...FIVE_E, id: 'ships-a1', name: 'Ships', builtIn: false }];

interface ShownItem {
  readonly title: string;
  readonly checked: boolean | null;
  readonly label: boolean;
  readonly handler: ((event: MouseEvent) => unknown) | null;
}

/** The items of the menu the stand-in for `obsidian` showed last. */
function shownItems(): ShownItem[] {
  return (Reflect.get(Menu, 'shown') as { items: ShownItem[] } | null)?.items ?? [];
}

function book(...actions: DraftAction[]): BookDraft {
  return actions.reduce(draftReducer, draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['CHA:doubtful'])], CHOICE));
}

/** The box of the book's statblock, as the page draws it from the draft as it is now. */
function Box(): React.JSX.Element | null {
  const part = partsOn(useDraft().statblocks, 1)[0];
  return part ? React.createElement(StatblockBox, { part, page: PAGE }) : null;
}

function boxOf(draft: BookDraft): BookHarness {
  return renderInBook(React.createElement(Box), draft, null, { template: bookTemplate(draft), templates: TEMPLATES });
}

function openMenu(view: BookHarness): ShownItem[] {
  act(() => view.host.querySelector('.asi-book-box')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })));
  return shownItems();
}

/** Chooses `title` in the menu shown, and lets a menu it opens appear. */
async function choose(title: string): Promise<void> {
  const item = shownItems().find((each) => each.title === title);
  if (!item?.handler) throw new Error(`No item ${title}.`);
  act(() => void item.handler?.(new MouseEvent('click')));
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

let view: BookHarness | null = null;
afterEach(() => {
  view?.unmount();
  Reflect.set(Menu, 'shown', null);
});

describe('a statblock box\'s right-click menu', () => {
  it('says its doubts, then offers its template, Pick art, and Remove art and the values as read only where there are such', async () => {
    view = boxOf(book());
    expect(openMenu(view).map((item) => [item.title, item.label])).toEqual([
      ['Charisma could not be confirmed from the modifier.', true],
      ['Template', false],
      ['Pick art', false],
      ['Add part', false],
      ['Remove statblock', false],
    ]);
    view.unmount();
    view = boxOf(book({ type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/aboleth.png' } }, { type: 'setField', id: 'statblock-1', key: 'hp', value: 9 }));
    expect(openMenu(view).map((item) => item.title)).toEqual(['Charisma could not be confirmed from the modifier.', 'Template', 'Set every value back to the value as read', 'Pick art', 'Remove art', 'Add part', 'Remove statblock']);
    await choose('Remove art');
    expect(view.draft().statblocks[0]?.art).toBeNull();
    openMenu(view);
    await choose('Set every value back to the value as read');
    expect(view.draft().statblocks[0]?.fields.hp).toBe(150);
  });

  it('sets the template its note names from a second menu, the one it names now checked, and back to the book\'s', async () => {
    view = boxOf(book());
    openMenu(view);
    await choose('Template');
    expect(shownItems().map((item) => [item.title, item.checked])).toEqual([
      ['Template', null],
      ['5E (2024 rules) (whole book)', true],
      ['Ships', false],
    ]);
    await choose('Ships');
    expect(view.draft().statblocks[0]?.templateId).toBe('ships-a1');
    openMenu(view);
    await choose('Template');
    expect(shownItems().find((item) => item.checked)?.title).toBe('Ships');
    await choose('5E (2024 rules) (whole book)');
    expect(view.draft().statblocks[0]?.templateId).toBeNull();
  });

  it('lists each template once, and marks a built-in that has the name of a template of the vault', () => {
    const library = [
      { id: 'builtin:5e-2024-monster', name: '5E (2024 rules)', builtIn: true },
      { id: 'builtin:creature', name: 'Creature', builtIn: true },
      { id: 'vault-creature', name: 'Creature', builtIn: false },
      { id: 'vault-creature', name: 'Creature', builtIn: false },
    ];
    expect(templateChoices('5E (2024 rules)', 'builtin:5e-2024-monster', library, null)).toEqual([
      { id: null, name: '5E (2024 rules) (whole book)' },
      { id: 'builtin:creature', name: 'Creature (built-in)' },
      { id: 'vault-creature', name: 'Creature' },
    ]);
  });

  it('arms the page for a square drawn as the statblock\'s art', async () => {
    view = boxOf(book());
    openMenu(view);
    await choose('Pick art');
    expect(view.viewer().tool).toEqual({ kind: 'crop', for: { kind: 'art', statblockId: 'statblock-1' }, drag: null });
  });
});
