// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { MarkdownView, TFile, WorkspaceLeaf, type App, type Plugin } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCharacterNoteTab, type CharacterNoteTab } from '../../src/app/characters/noteTabs/characterNoteTabs';
import { NoteTabViews, registerNoteTabViews } from '../../src/app/characters/noteTabs/noteTabViews';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { Bus } from './statblocks/notes/noteHarness';

/** A tab for the notes named; `changed` says that they may be others now. */
function tab(id: string, order: number, notes: string[]): CharacterNoteTab & { changed: () => void } {
  let listener = (): void => undefined;
  return {
    id, order, label: () => id, shows: (_app, path) => notes.includes(path),
    onChange: (_app, next) => {
      listener = next;
      return () => undefined;
    },
    Panel: ({ notePath }) => <p>{`${id} of ${notePath}`}</p>,
    changed: () => listener(),
  };
}

let app: App;
let view: MarkdownView;
let manager: NoteTabViews;
let stops: (() => void)[] = [];
const show = (path: string): void => {
  view.file = app.vault.getFileByPath(path);
  act(() => manager.refresh());
};
const labels = (): (string | null)[] => [...view.contentEl.querySelectorAll('[role="tab"]')].map((button) => button.textContent);
const press = (label: string): void => act(() => [...view.contentEl.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((button) => button.textContent === label)?.click());

describe('the tabs beside a character\'s note', () => {
  beforeEach(() => {
    app = createInMemoryApp({ files: { 'Mira.md': '', 'Goblin.md': '' } }).app;
    view = new MarkdownView({} as WorkspaceLeaf);
    vi.spyOn(app.workspace, 'iterateAllLeaves').mockImplementation(() => undefined);
    manager = new NoteTabViews(app);
    expect(app.vault.getFileByPath('Mira.md')).toBeInstanceOf(TFile);
  });

  afterEach(() => {
    act(() => manager.release());
    for (const stop of stops.splice(0)) stop();
    vi.restoreAllMocks();
  });

  it('show only on notes that have one, in their order after the notes, and stand on the notes when another note opens', () => {
    stops = [registerCharacterNoteTab(tab('Shared', 20, ['Mira.md'])), registerCharacterNoteTab(tab('Inventory', 10, ['Mira.md']))];
    act(() => manager.follow(view));
    show('Goblin.md');
    expect(labels()).toEqual([]);
    show('Mira.md');
    expect(labels()).toEqual(['Notes', 'Inventory', 'Shared']);
    press('Inventory');
    expect(view.contentEl.textContent).toContain('Inventory of Mira.md');
    expect(view.containerEl.classList.contains('atlas-note-tabbed--away')).toBe(true);
    press('Notes');
    expect(view.contentEl.textContent).not.toContain('Inventory of Mira.md');
    expect(view.containerEl.classList.contains('atlas-note-tabbed--away')).toBe(false);
    press('Shared');
    show('Goblin.md');
    expect(view.containerEl.className).not.toContain('atlas-note-tabbed');
  });

  it('lie on the lines of the text the view shows, also where it shows the other of editor and reader since', () => {
    /** An editor or reader whose text begins `margin` px into it; `shown` as the view's mode has it. */
    const part = (cls: string, sizer: string, margin: number): HTMLElement => {
      const note = view.contentEl.createDiv(cls);
      const text = note.createDiv(sizer);
      note.getBoundingClientRect = () => ({ left: 0, right: 600, width: 600 }) as DOMRect;
      text.getBoundingClientRect = () => ({ left: margin, right: 600 - margin, width: 600 - 2 * margin }) as DOMRect;
      return note;
    };
    const showing = (note: HTMLElement, shown: boolean): void => void Object.defineProperty(note, 'offsetWidth', { configurable: true, value: shown ? 600 : 0 });
    stops = [registerCharacterNoteTab(tab('Inventory', 10, ['Mira.md']))];
    act(() => manager.follow(view));
    const editor = part('markdown-source-view', 'cm-sizer', 40);
    showing(editor, true);
    show('Mira.md');
    const start = (): string => view.contentEl.querySelector<HTMLElement>('.atlas-note-tabs')!.style.getPropertyValue('--atlas-note-tabs-text-start');
    expect(start()).toBe('40px');
    showing(editor, false);
    showing(part('markdown-reading-view', 'markdown-preview-sizer', 100), true);
    act(() => manager.refresh());
    expect(start()).toBe('100px');
    editor.remove();
    view.contentEl.querySelector('.markdown-reading-view')?.remove();
  });

  it('leave the note as much room as their row takes, and bring a scrolled view back to where the note was', () => {
    let rowHeight = 40;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function height(this: HTMLElement) {
      return this.classList.contains('atlas-note-tabs__row') ? rowHeight : 0;
    });
    const note = view.contentEl.createDiv('markdown-source-view');
    Object.defineProperty(note, 'offsetWidth', { configurable: true, value: 300 });
    stops = [registerCharacterNoteTab(tab('Inventory', 10, ['Mira.md']))];
    act(() => manager.follow(view));
    show('Mira.md');
    const bar = (): string => view.contentEl.style.getPropertyValue('--atlas-note-tabs-bar');
    expect(bar()).toBe('40px');
    rowHeight = 76;
    act(() => manager.refresh());
    expect(bar()).toBe('76px');
    view.contentEl.scrollTop = 420;
    press('Inventory');
    // The note is gone from the scroll, so the browser keeps no more than is left of it.
    view.contentEl.scrollTop = 90;
    press('Notes');
    expect(view.contentEl.scrollTop).toBe(420);
    show('Goblin.md');
    expect(bar()).toBe('');
    note.remove();
  });

  it('are taken off a note the moment its popout closes', () => {
    const workspace = new Bus();
    Object.assign(app.workspace, { on: workspace.on, offref: workspace.offref, onLayoutReady: (ready: () => void) => ready() });
    let open = [{ view }];
    vi.spyOn(app.workspace, 'iterateAllLeaves').mockImplementation((each) => open.forEach((leaf) => each(leaf as unknown as WorkspaceLeaf)));
    view.file = app.vault.getFileByPath('Mira.md');
    stops = [registerCharacterNoteTab(tab('Inventory', 10, ['Mira.md']))];
    act(() => registerNoteTabViews({ app, register: (stop: () => void) => stops.push(() => act(stop)), registerEvent: () => undefined } as unknown as Plugin));
    expect(labels()).toEqual(['Notes', 'Inventory']);
    open = [];
    act(() => workspace.trigger('window-close'));
    expect(view.containerEl.className).not.toContain('atlas-note-tabbed');
  });

  it('come and go as the character gets a player and loses them', () => {
    const notes: string[] = [];
    const inventory = tab('Inventory', 10, notes);
    stops = [registerCharacterNoteTab(inventory)];
    act(() => manager.followTabs());
    act(() => manager.follow(view));
    show('Mira.md');
    expect(labels()).toEqual([]);
    notes.push('Mira.md');
    act(() => inventory.changed());
    expect(labels()).toEqual(['Notes', 'Inventory']);
    press('Inventory');
    notes.pop();
    act(() => inventory.changed());
    expect(view.containerEl.className).not.toContain('atlas-note-tabbed');
    act(() => manager.letGo(view));
  });
});
