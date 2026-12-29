import type React from 'react';
import { Menu } from 'obsidian';
import type { TemplateSummary } from '../../../atlas/atlasLibrary';
import { t } from '../../../i18n';

/** A template a statblock's note can name; `id` `null`: the book's template. */
export interface TemplateChoice {
  readonly id: string | null;
  readonly name: string;
}

/** What a statblock box's right-click menu offers and does. */
export interface BoxMenu {
  /** The statblock's doubts, in plain words. */
  readonly doubts: readonly string[];
  /** The book's template first, then every other template of the library; `null` for a book whose templates are its own. */
  readonly templates: readonly TemplateChoice[] | null;
  /** The template its note names now; `null`: the book's. */
  readonly templateId: string | null;
  readonly chooseTemplate: (id: string | null) => void;
  /** Arms the page for the box of a further part of it; `null` where the book takes none yet. */
  readonly addPart: (() => void) | null;
  /** Takes the part the menu was opened on out of its frame; `null` on its first part, which carries its name. */
  readonly removePart: (() => void) | null;
  /** Takes the statblock out of the book's list for good. */
  readonly remove: () => void;
  /** Arms the page for a square drawn as its art. */
  readonly pickArt: () => void;
  /** `null` while it has no art. */
  readonly removeArt: (() => void) | null;
  /** Sets every value back as read; `null` while none was changed. */
  readonly reset: (() => void) | null;
}

/**
 * The library's templates as a note can name them: the book's first, then the others, each once, a built-in that
 * shares its name with a template of the vault marked as built-in, and one gone since it was chosen by its id.
 */
export function templateChoices(bookName: string, bookId: string | null, library: readonly TemplateSummary[], chosen: string | null): TemplateChoice[] {
  const listed = library.filter((choice, index) => choice.id !== bookId && library.findIndex((each) => each.id === choice.id) === index);
  const shared = (choice: TemplateSummary): boolean => listed.some((each) => each.name === choice.name && each.builtIn !== choice.builtIn);
  const others = listed.map((choice) => ({ id: choice.id, name: choice.builtIn && shared(choice) ? t('book.template.builtIn', { template: choice.name }) : choice.name }));
  if (chosen !== null && !others.some((choice) => choice.id === chosen)) others.push({ id: chosen, name: chosen });
  return [{ id: null, name: t('book.template.book', { template: bookName }) }, ...others];
}

interface MenuPlace {
  readonly position: { readonly x: number; readonly y: number };
  readonly doc: Document;
}

function placeOf(event: React.MouseEvent<HTMLElement>): MenuPlace {
  const doc = event.currentTarget.doc;
  // A menu key or Shift+F10 sends no pointer position.
  if (event.clientX === 0 && event.clientY === 0) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { position: { x: bounds.left, y: bounds.bottom }, doc };
  }
  return { position: { x: event.clientX, y: event.clientY }, doc };
}

/** The templates, where the first menu stood, the one the note names checked. */
function showTemplates(menu: BoxMenu, place: MenuPlace): void {
  const list = new Menu();
  list.addItem((item) => item.setTitle(t('book.template.label')).setIsLabel(true));
  for (const choice of menu.templates ?? []) {
    list.addItem((item) => item.setTitle(choice.name).setChecked(choice.id === menu.templateId).onClick(() => {
      if (choice.id !== menu.templateId) menu.chooseTemplate(choice.id);
    }));
  }
  list.showAtPosition(place.position, place.doc);
}

/**
 * A statblock box's right-click menu, as the strip shows nothing but the statblock: its doubts, its
 * template (a second menu, where the first stood), Pick art and Remove art, the way back to its
 * values as read, and what changes its frame: a part added or taken out, or the statblock removed.
 */
export function openBoxMenu(event: React.MouseEvent<HTMLElement>, menu: BoxMenu): void {
  event.preventDefault();
  const place = placeOf(event);
  const shown = new Menu();
  for (const doubt of menu.doubts) shown.addItem((item) => item.setTitle(doubt).setIcon('triangle-alert').setIsLabel(true));
  if (menu.doubts.length > 0) shown.addSeparator();
  // Opened once the first menu has closed, so the click that chose it closes nothing of the second.
  if (menu.templates) shown.addItem((item) => item.setTitle(t('book.menu.template')).setIcon('layout-template').onClick(() => window.setTimeout(() => showTemplates(menu, place), 0)));
  const { reset, removeArt } = menu;
  if (reset) shown.addItem((item) => item.setTitle(t('book.changes.reset')).setIcon('rotate-ccw').onClick(reset));
  shown.addSeparator();
  shown.addItem((item) => item.setTitle(t('book.pickArt')).setIcon('crop').onClick(menu.pickArt));
  const { addPart, removePart, remove } = menu;
  if (removeArt) shown.addItem((item) => item.setTitle(t('book.removeArt')).setIcon('trash-2').onClick(removeArt));
  shown.addSeparator();
  shown.addItem((item) => item.setTitle(t('book.box.addPart')).setIcon('plus').setDisabled(addPart === null).onClick(() => addPart?.()));
  if (removePart) shown.addItem((item) => item.setTitle(t('book.box.removePart')).setIcon('minus').onClick(removePart));
  shown.addItem((item) => item.setTitle(t('book.box.remove')).setIcon('trash-2').onClick(remove));
  shown.showAtPosition(place.position, place.doc);
}
