import { Keymap, type App } from 'obsidian';
import { linkTextAt } from '../plugin/noteLinks';
import type { CodeMirrorView, EmbedRegistry, MarkdownEditorClass, MarkdownEditorInstance, MarkdownEditorOwner } from './editorInternals';

/**
 * Obsidian's own Markdown editor, the one notes are written in (live preview, lists that go on, headings, the user's
 * editor settings and hotkeys), on a string, with no file and no tab. Obsidian publishes no call for it: its class is
 * read off the view Obsidian embeds a Markdown file in, each member detected before use. Where anything is missing,
 * there is none (`null`), and the note is written in a plain field instead.
 */

/** An editor on a string, mounted in the element it was given. */
export interface NoteEditor {
  /** Gives it the focus with the caret at the end of the text, where one goes on writing. */
  focus(): void;
  /** Leaves the editor without hiding or tearing it down. */
  blur(): void;
  /** Replaces the text when an external edit changed it, without disturbing matching text. */
  setValue(value: string): void;
  /** Takes it out: the editor, what it put in its element, the key scope and the active editor it held. */
  destroy(): void;
}

export interface NoteEditorOptions {
  readonly value: string;
  readonly onChange: (value: string) => void;
}

const isFunction = (value: unknown): value is (...args: never[]) => unknown => typeof value === 'function';

/** The class of Obsidian's Markdown editor, read once per app; `null` where Obsidian has none to give. */
const classes = new WeakMap<App, MarkdownEditorClass | null>();

function editorClassOf(app: App, doc: Document): MarkdownEditorClass | null {
  if (classes.has(app)) return classes.get(app) ?? null;
  let found: MarkdownEditorClass | null = null;
  try {
    const registry = Reflect.get(app, 'embedRegistry') as EmbedRegistry | undefined;
    const embed = registry?.embedByExtension?.md;
    if (isFunction(embed)) {
      const view = embed({ app, containerEl: doc.createElement('div') }, null, '');
      if (typeof view.showEditor === 'function' && typeof view.unload === 'function') {
        view.editable = true;
        view.showEditor();
        // The edit mode is a subclass of the editor: its prototype's prototype is the editor's own.
        const own = view.editMode ? Object.getPrototypeOf(Object.getPrototypeOf(view.editMode)) as { constructor?: unknown } | null : null;
        view.unload();
        if (own && isFunction(own.constructor)) found = own.constructor as unknown as MarkdownEditorClass;
      }
    }
  } catch (error: unknown) {
    console.warn('[Atlas Books] Obsidian\'s Markdown editor could not be found; notes use a plain field', error);
  }
  classes.set(app, found);
  return found;
}

const EXTERNAL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * The internal vault link a pointer event lands on inside an embedded Live Preview editor (`null` for external URLs,
 * plain text, or clicking raw `[[...]]` syntax while editing it without a modifier). Intercepted so Obsidian never
 * navigates the active Atlas map tab in place when following a link from a highlight note.
 */
function internalLinkOf(cm: CodeMirrorView, target: EventTarget | null, event: MouseEvent): string | null {
  if (event.button !== 0 && event.button !== 1) return null;
  const element = target && typeof Reflect.get(target, 'closest') === 'function' ? (target as Element) : null;
  if (!element) return null;
  const anchor = element.closest('a.internal-link');
  const href = anchor?.getAttribute('data-href') ?? anchor?.getAttribute('href');
  if (href) return EXTERNAL_SCHEME.test(href) ? null : href;
  const live = element.closest('.cm-hmd-internal-link, .cm-link');
  if (!live) return null;
  // In Live Preview a rendered clickable link carries `a.cm-underline`; raw syntax being edited does not unless mod/middle-clicked.
  const clickable = element.closest('a.cm-underline') !== null || Keymap.isModEvent(event) || event.button === 1
    || !cm.contentDOM.contains(cm.contentDOM.ownerDocument.activeElement);
  if (!clickable) return null;
  let linkText: string | null = null;
  if (typeof cm.posAtDOM === 'function' && typeof cm.state?.doc?.lineAt === 'function') {
    try {
      const pos = cm.posAtDOM(live);
      const line = cm.state.doc.lineAt(pos);
      linkText = linkTextAt(line.text, pos - line.from);
    } catch {
      linkText = null;
    }
  }
  if (!linkText && live.classList.contains('cm-hmd-internal-link')) linkText = live.textContent?.trim() || null;
  return linkText && !EXTERNAL_SCHEME.test(linkText) ? linkText : null;
}

/** Whether an editor made of the class has every member the note uses. */
function whole(editor: MarkdownEditorInstance): boolean {
  return typeof editor.set === 'function' && typeof editor.destroy === 'function' && typeof editor.onUpdate === 'function'
    && typeof editor.editor?.cm?.contentDOM?.addEventListener === 'function' && typeof editor.editor.getValue === 'function';
}

/**
 * Obsidian's Markdown editor in `host` on `options.value`, telling every change; `null` where Obsidian has none to give.
 * While it has the focus it is the workspace's active editor, so Obsidian's editor commands (bold, lists) act on it,
 * and the one before is handed back as it loses it.
 */
export function embeddedMarkdownEditor(app: App, host: HTMLElement, options: NoteEditorOptions): NoteEditor | null {
  const Editor = editorClassOf(app, host.ownerDocument);
  if (!Editor) return null;
  let editor: MarkdownEditorInstance;
  try {
    const Note = class extends Editor {
      onUpdate(update: unknown, changed: boolean): void {
        super.onUpdate(update, changed);
        if (changed) options.onChange(this.editor.getValue());
      }
    };
    const owner: MarkdownEditorOwner = { app, onMarkdownScroll: () => undefined, getMode: () => 'source' };
    // Mount inside a dedicated child so classes Obsidian adds to the container (e.g. `markdown-source-view`) are
    // removed cleanly with `host.replaceChildren()` on destroy.
    const surface = host.ownerDocument.createElement('div');
    host.append(surface);
    editor = new Note(app, surface, owner);
    if (!whole(editor)) {
      editor.destroy?.();
      host.replaceChildren();
      return null;
    }
    // What the editor asks of its owner while it is shown: itself.
    editor.owner.editMode = editor;
    editor.owner.editor = editor.editor;
    if (typeof editor.setSourceMode === 'function') editor.setSourceMode(false);
    editor.set(options.value, false);
  } catch (error: unknown) {
    console.warn('[Atlas Books] Obsidian\'s Markdown editor could not be made; the note uses a plain field', error);
    host.replaceChildren();
    return null;
  }
  // A file pasted or dropped would be written into the vault as an attachment of no note: the note takes text alone.
  const noFiles = (event: ClipboardEvent | DragEvent): void => {
    const files = 'clipboardData' in event ? event.clipboardData?.files : event.dataTransfer?.files;
    if (!files || files.length === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  host.addEventListener('paste', noFiles, true);
  host.addEventListener('drop', noFiles, true);
  // Intercept internal Live Preview link clicks before Obsidian's editor follows them in the active Atlas tab.
  const holdLink = (event: MouseEvent): void => {
    if (!internalLinkOf(editor.editor.cm, event.target, event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };
  const followLink = (event: MouseEvent): void => {
    const linkText = internalLinkOf(editor.editor.cm, event.target, event);
    if (!linkText) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    void app.workspace.openLinkText(linkText, '', Keymap.isModEvent(event) || 'tab');
  };
  host.addEventListener('mousedown', holdLink, true);
  host.addEventListener('click', followLink, true);
  host.addEventListener('auxclick', followLink, true);
  const content = editor.editor.cm.contentDOM;
  const workspace = app.workspace as { activeEditor: unknown };
  // Obsidian's editor makes its owner the active editor itself as it takes the focus, and never hands it back: the one
  // before is kept from before the note had the focus, and given back as the note loses it or goes.
  let before: unknown = workspace.activeEditor;
  const take = (): void => {
    if (workspace.activeEditor !== editor.owner) before = workspace.activeEditor;
    workspace.activeEditor = editor.owner;
  };
  const give = (): void => {
    if (workspace.activeEditor === editor.owner) workspace.activeEditor = before;
  };
  content.addEventListener('focusin', take);
  content.addEventListener('focusout', give);
  let gone = false;
  return {
    focus: () => {
      if (gone) return;
      const { cm } = editor.editor;
      const end = cm.state?.doc?.length;
      if (typeof end === 'number' && typeof cm.dispatch === 'function') cm.dispatch({ selection: { anchor: end }, scrollIntoView: true });
      cm.focus();
    },
    blur: () => {
      if (gone) return;
      content.blur();
    },
    setValue: (value: string) => {
      if (gone || editor.editor.getValue() === value) return;
      editor.set(value, false);
    },
    destroy: () => {
      if (gone) return;
      gone = true;
      content.removeEventListener('focusin', take);
      content.removeEventListener('focusout', give);
      host.removeEventListener('paste', noFiles, true);
      host.removeEventListener('drop', noFiles, true);
      host.removeEventListener('mousedown', holdLink, true);
      host.removeEventListener('click', followLink, true);
      host.removeEventListener('auxclick', followLink, true);
      give();
      before = null;
      try {
        // An editor Obsidian loaded as a component is unloaded first, which takes off what it registered.
        if (Reflect.get(editor, '_loaded') === true) editor.unload?.();
        editor.destroy();
      } finally {
        host.replaceChildren();
      }
    },
  };
}
