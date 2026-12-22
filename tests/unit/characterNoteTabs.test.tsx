// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { MarkdownView, TFile, WorkspaceLeaf, type App } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCharacterNoteTab, type CharacterNoteTab } from '../../src/app/characters/noteTabs/characterNoteTabs';
import { NoteTabViews } from '../../src/app/characters/noteTabs/noteTabViews';
import { createInMemoryApp } from '../mocks/inMemoryVault';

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
