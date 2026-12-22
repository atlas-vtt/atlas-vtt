import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { App, MarkdownView } from 'obsidian';
import { observeResize } from '../../utils/observeResize';
import { characterNoteTabs, type CharacterNoteTab } from './characterNoteTabs';
import { NOTES_TAB } from './NoteTabBar';
import { NoteTabsFrame } from './NoteTabsFrame';
import './note-tabs.scss';

/** On the view's container while its note has tabs: the note begins under the bar. */
const TABBED_CLASS = 'atlas-note-tabbed';
/** On the view's container while another tab than the note shows: the note keeps its place and is not drawn. */
const AWAY_CLASS = 'atlas-note-tabbed--away';

/** The editor and the reader, of which the view shows one. */
const NOTE = '.markdown-source-view, .markdown-reading-view';
/** The note's text in them, as wide as the reader reads it. */
const TEXT = '.cm-sizer, .markdown-preview-sizer';

/**
 * The tabs of the character's note one Markdown view shows. The bar and the open tab lie over the
 * note's own column, on the lines its text stands on; Obsidian's editor and reader are never moved or
 * closed, so the note is where it was left when its tab opens again.
 */
export class NoteTabs {
  private host: HTMLElement | null = null;
  private root: Root | null = null;
  private stopWatching: () => void = () => undefined;
  private path: string | null = null;
  private active = NOTES_TAB;

  constructor(private readonly app: App, readonly view: MarkdownView) {}

  /** Reads the view's note again: its tabs as they are now, or none. */
  update(): void {
    const path = this.view.file?.path ?? null;
    if (path !== this.path) this.active = NOTES_TAB;
    this.path = path;
    const tabs = path === null ? [] : characterNoteTabs().filter((tab) => tab.shows(this.app, path));
    if (path === null || tabs.length === 0) return this.detach();
    if (!tabs.some(({ id }) => id === this.active)) this.active = NOTES_TAB;
    this.attach();
    this.render(path, tabs);
  }

  detach(): void {
    const { host, root } = this;
    this.active = NOTES_TAB;
    if (host === null) return;
    this.stopWatching();
    this.host = null;
    this.root = null;
    this.view.containerEl.classList.remove(TABBED_CLASS, AWAY_CLASS);
    host.remove();
    // Never inside a render of React's.
    queueMicrotask(() => root?.unmount());
  }

  private attach(): void {
    if (this.host !== null) return;
    const { contentEl } = this.view;
    this.host = contentEl.createDiv({ cls: ['atlas-vtt-plugin', 'atlas-note-tabs'] });
    this.root = createRoot(this.host);
    this.view.containerEl.classList.add(TABBED_CLASS);
    const watched = [contentEl, ...contentEl.querySelectorAll(`${NOTE}, ${TEXT}`)];
    this.stopWatching = observeResize(watched, () => this.place());
    this.place();
  }

  /** Lays the tabs over the note's column, their content on the lines of its text. */
  private place(): void {
    const { host } = this;
    const note = [...this.view.contentEl.querySelectorAll<HTMLElement>(NOTE)].find((element) => element.offsetWidth > 0);
    if (host === null || note === undefined) return;
    const column = note.getBoundingClientRect();
    const text = [...note.querySelectorAll(TEXT)].map((element) => element.getBoundingClientRect()).find(({ width }) => width > 0) ?? column;
    const set = (name: string, value: number): void => host.style.setProperty(`--atlas-note-tabs-${name}`, `${Math.round(value)}px`);
    set('left', note.offsetLeft);
    set('width', column.width);
    set('text-start', text.left - column.left);
    set('text-end', column.right - text.right);
  }

  private render(path: string, tabs: readonly CharacterNoteTab[]): void {
    this.view.containerEl.classList.toggle(AWAY_CLASS, this.active !== NOTES_TAB);
    this.root?.render(React.createElement(NoteTabsFrame, {
      app: this.app, notePath: path, tabs, active: this.active,
      onSelect: (id) => {
        this.active = id;
        this.update();
      },
    }));
  }
}
