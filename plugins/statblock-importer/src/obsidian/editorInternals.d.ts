/**
 * The members of Obsidian's own Markdown editor the importer reaches for, which Obsidian does not publish: exactly these,
 * each detected before use (`embeddedMarkdownEditor.ts`). Obsidian may change or take away any of them in an update.
 */
import type { App, Scope } from 'obsidian';

/** The view Obsidian embeds a Markdown file in; asked here only for the class its edit mode is made of. */
export interface MarkdownEmbedView {
  editable: boolean;
  showEditor(): void;
  readonly editMode?: object;
  unload(): void;
}

/** Obsidian's registry of embeds by file extension, on `app.embedRegistry`. */
export interface EmbedRegistry {
  readonly embedByExtension: { readonly md?: (context: { app: App; containerEl: HTMLElement }, file: null, subpath: string) => MarkdownEmbedView };
}

/** CodeMirror's view as far as it is used: its element that takes the typing, and reading links at a click. */
export interface CodeMirrorView {
  readonly contentDOM: HTMLElement;
  /** Read for the text's length, to put the caret at its end, and for a line's Markdown text at a clicked link. */
  readonly state?: { readonly doc?: { readonly length?: number; lineAt?(pos: number): { readonly from: number; readonly text: string } } };
  posAtDOM?(node: Node): number;
  dispatch?(spec: { readonly selection: { readonly anchor: number }; readonly scrollIntoView: boolean }): void;
  focus(): void;
}

/** The editor the view is made of, handed what it asks of its owner: the app, scrolling and its mode. */
export interface MarkdownEditorOwner {
  readonly app: App;
  onMarkdownScroll(): void;
  getMode(): 'source';
  editMode?: unknown;
  editor?: unknown;
}

export interface MarkdownEditorInstance {
  readonly editor: { readonly cm: CodeMirrorView; getValue(): string };
  readonly owner: MarkdownEditorOwner;
  set(value: string, clear: boolean): void;
  onUpdate(update: unknown, changed: boolean): void;
  /** Switches between raw Source mode (`true`) and Live Preview (`false`), where Obsidian exposes it. */
  setSourceMode?(source: boolean): void;
  load?(): void;
  unload?(): void;
  destroy(): void;
  scope?: Scope;
}

export type MarkdownEditorClass = new (app: App, containerEl: HTMLElement, owner: MarkdownEditorOwner) => MarkdownEditorInstance;
