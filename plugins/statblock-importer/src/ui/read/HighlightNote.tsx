import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Keymap, Scope, type App } from 'obsidian';
import { t } from '../../i18n';
import { embeddedMarkdownEditor, type NoteEditor } from '../../obsidian/embeddedMarkdownEditor';
import { scopeWhileFocused } from '../common/scopeWhileFocused';
import { SCROLL_AREA } from '../kit/scrollArea';
import { usePanel } from '../panel/PanelContext';

/** Read by shape: a node of a popout window is no `Node` of this window. */
function isNode(target: EventTarget | null): target is Node {
  return target !== null && typeof Reflect.get(target, 'nodeType') === 'number';
}

/**
 * Every key pressed in `card` stays there while focus is inside it: a key scope of its own over Obsidian's stands
 * while focused so neither the reader's keys nor a book's tool hears them while Obsidian's hotkeys (bold, lists) still
 * reach the editor, and no key goes on past it. Leaving focus (including blurring to the body) pops the scope at once
 * so reader hotkeys return while an unfocused note stays visible. Escape leaves the editor.
 */
function useKeysKept(card: React.RefObject<HTMLElement | null>, app: App, onEscape: () => void, active: boolean): void {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const element = card.current;
    if (!active || !element) return undefined;
    const focused = scopeWhileFocused(app, element, new Scope(app.scope));
    const onFocusOut = (event: FocusEvent): void => {
      if (!isNode(event.relatedTarget) || !element.contains(event.relatedTarget)) focused.leave();
    };
    const keep = (event: KeyboardEvent): void => {
      event.stopPropagation();
      if (event.key !== 'Escape') return;
      event.preventDefault();
      focused.leave();
      escape.current();
    };
    element.addEventListener('focusout', onFocusOut);
    element.addEventListener('keydown', keep);
    return () => {
      element.removeEventListener('focusout', onFocusOut);
      element.removeEventListener('keydown', keep);
      focused.stop();
    };
  }, [card, app, active]);
}

/**
 * Saves the note at once as focus leaves it, as it unmounts (its popover or book gone), and as its window closes,
 * rather than a moment after the last key, which Obsidian quitting would not wait for.
 */
function useSavedOnLeave(card: React.RefObject<HTMLElement | null>, onSave: () => void, active: boolean): void {
  const save = useRef(onSave);
  save.current = onSave;
  useEffect(() => {
    const element = card.current;
    if (!active || !element) return undefined;
    const win = element.ownerDocument.defaultView;
    const now = (): void => save.current();
    const onFocusOut = (event: FocusEvent): void => {
      if (!isNode(event.relatedTarget) || !element.contains(event.relatedTarget)) now();
    };
    element.addEventListener('focusout', onFocusOut);
    win?.addEventListener('beforeunload', now);
    win?.addEventListener('pagehide', now);
    return () => {
      element.removeEventListener('focusout', onFocusOut);
      win?.removeEventListener('beforeunload', now);
      win?.removeEventListener('pagehide', now);
      now();
    };
  }, [card, active]);
}

/**
 * A press on a rendered internal link inside the live note opens it in a new tab, never in the tab the book lies over
 * (with Ctrl/Cmd and Alt honoured by Obsidian); external links and plain text clicks stay the editor's or browser's.
 */
function openInternalLink(app: App, event: React.MouseEvent): void {
  const internal = (event.target as Partial<Element> | null)?.closest?.('a.internal-link') ?? null;
  if (!internal) return;
  event.preventDefault();
  void app.workspace.openLinkText(internal.getAttribute('data-href') ?? internal.getAttribute('href') ?? '', '', Keymap.isModEvent(event.nativeEvent) || 'tab');
}

export interface HighlightNoteHandle {
  focus(): void;
}

export interface HighlightNoteProps {
  readonly note: string;
  readonly autoFocus: boolean;
  readonly exiting?: boolean;
  readonly onChange: (note: string) => void;
  readonly onFocus?: () => void;
  readonly onEscape: () => void;
  readonly onSave: () => void;
  readonly ref?: React.Ref<HighlightNoteHandle>;
}

/**
 * A highlight's single live-editable note surface: Obsidian's own Live Preview editor where available, else a plain
 * field matching its typography. Shown directly for existing notes without auto-focusing; clicking inside places the
 * caret where clicked, Escape blurs back to the reader (closing only if empty) and flushes the save at once.
 */
export function HighlightNote({ note, autoFocus, exiting = false, onChange, onFocus, onEscape, onSave, ref }: HighlightNoteProps): React.JSX.Element {
  const { app } = usePanel();
  const card = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<NoteEditor | null>(null);
  // The initial value and whether the note opened empty: kept stable across focus/blur so height never jumps.
  const [first] = useState(note);
  const [fresh] = useState(() => note.length === 0);
  const [plain, setPlain] = useState(false);
  const wantFocus = useRef(autoFocus);
  const change = useRef(onChange);
  change.current = onChange;
  const save = useRef(onSave);
  save.current = onSave;
  const escape = useRef(onEscape);
  escape.current = onEscape;

  const leaveEditor = (): void => {
    const spread = card.current?.closest('.asi-reader')?.querySelector<HTMLElement>('.asi-book-spread');
    if (spread) spread.focus({ preventScroll: true });
    else if (editorRef.current) editorRef.current.blur();
    else field.current?.blur();
    save.current();
    escape.current();
  };

  const exitingRef = useRef(exiting);
  exitingRef.current = exiting;

  useKeysKept(card, app, leaveEditor, !exiting);
  useSavedOnLeave(card, onSave, !exiting);

  useImperativeHandle(ref, () => ({
    focus: () => {
      if (editorRef.current) {
        editorRef.current.focus();
      } else if (field.current) {
        const at = field.current.value.length;
        field.current.focus();
        field.current.setSelectionRange(at, at);
      } else {
        wantFocus.current = true;
      }
    },
  }), []);

  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    const editor = embeddedMarkdownEditor(app, element, { value: first, onChange: (value) => change.current(value) });
    if (!editor) {
      setPlain(true);
      return undefined;
    }
    editorRef.current = editor;
    if (wantFocus.current && !exitingRef.current) {
      wantFocus.current = false;
      editor.focus();
    }
    return () => {
      editorRef.current = null;
      editor.destroy();
    };
  }, [app, first]);

  useEffect(() => {
    if (!plain || !field.current || !wantFocus.current || exiting) return;
    wantFocus.current = false;
    const at = field.current.value.length;
    field.current.focus();
    field.current.setSelectionRange(at, at);
  }, [plain, exiting]);

  // Sync external updates (such as undo or another view editing the same highlight) when the user is not typing in it.
  useEffect(() => {
    if (exiting) return;
    const element = card.current;
    if (element?.contains(element.ownerDocument.activeElement)) return;
    if (plain) {
      if (field.current && field.current.value !== note) field.current.value = note;
    } else {
      editorRef.current?.setValue(note);
    }
  }, [note, plain, exiting]);

  return (
    <div
      ref={card}
      className={`asi-reader-note ${SCROLL_AREA}`}
      data-fresh={fresh || undefined}
      onFocus={() => onFocus?.()}
      onClick={(event) => openInternalLink(app, event)}
    >
      {plain ? (
        <textarea ref={field} className="asi-reader-note__field" aria-label={t('reader.note.label')} defaultValue={first} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <div ref={host} className="asi-reader-note__editor" aria-label={t('reader.note.label')} />
      )}
    </div>
  );
}
