import React from 'react';
import { flushSync } from 'react-dom';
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
/** The room the note leaves the bar above it (`note-tabs.scss`). */
const BAR = '--atlas-note-tabs-bar';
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
  /** What is watched for its size: the note's parts, of which the view makes some only when it shows them, and the row of tabs. */
  private watched: readonly Element[] = [];
  private row: HTMLElement | null = null;
  /** Where the view stood when the note's tab was left: a narrow view scrolls note and statblock as one, and the note is gone from it meanwhile. */
  private scrolled = 0;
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
    this.watch();
  }

  detach(): void {
    const { host, root } = this;
    this.active = NOTES_TAB;
    if (host === null) return;
    this.stopWatching();
    this.host = null;
    this.root = null;
    this.watched = [];
    this.view.contentEl.style.removeProperty(BAR);
    this.view.containerEl.classList.remove(TABBED_CLASS, AWAY_CLASS);
    host.remove();
    // Never inside a render of React's.
    queueMicrotask(() => root?.unmount());
  }

  private attach(): void {
    if (this.host !== null) return;
    this.host = this.view.contentEl.createDiv({ cls: ['atlas-vtt-plugin', 'atlas-note-tabs'] });
    this.root = createRoot(this.host);
    this.view.containerEl.classList.add(TABBED_CLASS);
  }

  /** Follows the size of the note's parts as they are now, and lays the tabs on them. */
  private watch(): void {
    const { contentEl } = this.view;
    const parts = [contentEl, ...contentEl.querySelectorAll(`${NOTE}, ${TEXT}`), ...(this.row === null ? [] : [this.row])];
    if (parts.length !== this.watched.length || parts.some((part, index) => part !== this.watched[index])) {
      this.stopWatching();
      this.watched = parts;
      this.stopWatching = observeResize(parts, () => this.place());
    }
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
    // Only from the note's own tab: another may put controls into the row that make it taller.
    if (this.active === NOTES_TAB && this.row !== null && this.row.offsetHeight > 0) this.view.contentEl.style.setProperty(BAR, `${this.row.offsetHeight}px`);
  }

  private render(path: string, tabs: readonly CharacterNoteTab[]): void {
    this.view.containerEl.classList.toggle(AWAY_CLASS, this.active !== NOTES_TAB);
    this.root?.render(React.createElement(NoteTabsFrame, {
      app: this.app, notePath: path, tabs, active: this.active,
      onSelect: this.select, onRow: this.setRow,
    }));
  }

  private readonly select = (id: string): void => {
    const { contentEl } = this.view;
    if (this.active === NOTES_TAB) this.scrolled = contentEl.scrollTop;
    this.active = id;
    // At once: the note's place is found again only where the other tab has made room for it.
    flushSync(() => this.update());
    if (id === NOTES_TAB) contentEl.scrollTop = this.scrolled;
  };

  private readonly setRow = (row: HTMLElement | null): void => {
    this.row = row;
    if (row !== null && this.host !== null) this.watch();
  };
}
