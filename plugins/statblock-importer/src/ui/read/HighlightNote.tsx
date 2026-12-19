import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Component, MarkdownRenderer, Scope, type App } from 'obsidian';
import { t } from '../../i18n';
import { embeddedMarkdownEditor } from '../../obsidian/embeddedMarkdownEditor';
import { SCROLL_AREA } from '../kit/scrollArea';
import { usePanel } from '../panel/PanelContext';

/**
 * Every key pressed in `card` stays there: a key scope of its own while the focus is in it, so neither the reader's keys
 * nor a book's tool hears them, and no key goes on past it, so neither does a box of Atlas's DM screen. Escape closes it.
 */
function useKeysKept(card: React.RefObject<HTMLElement | null>, app: App, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const element = card.current;
    if (!element) return undefined;
    const scope = new Scope(app.scope);
    let pushed = false;
    const enter = (): void => {
      if (pushed) return;
      pushed = true;
      app.keymap.pushScope(scope);
    };
    const leave = (event: FocusEvent): void => {
      if (!pushed || element.contains(event.relatedTarget as Node | null)) return;
      pushed = false;
      app.keymap.popScope(scope);
    };
    const keep = (event: KeyboardEvent): void => {
      event.stopPropagation();
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close.current();
    };
    element.addEventListener('focusin', enter);
    element.addEventListener('focusout', leave);
    element.addEventListener('keydown', keep);
    return () => {
      element.removeEventListener('focusin', enter);
      element.removeEventListener('focusout', leave);
      element.removeEventListener('keydown', keep);
      if (pushed) app.keymap.popScope(scope);
    };
  }, [card, app]);
}

/**
 * The note being written: in Obsidian's own Markdown editor where Obsidian gives it, else in a plain field. Each change
 * is kept as it is typed; Escape, or the button that opened it, closes it with its text kept.
 */
export function NoteWriter({ note, onChange, onClose }: { note: string; onChange: (note: string) => void; onClose: () => void }): React.JSX.Element {
  const { app } = usePanel();
  const card = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // The text as it was when the writing began: the editor holds it from then on.
  const [first] = useState(note);
  const [plain, setPlain] = useState(false);
  const change = useRef(onChange);
  change.current = onChange;
  useKeysKept(card, app, onClose);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    const editor = embeddedMarkdownEditor(app, element, { value: first, onChange: (value) => change.current(value) });
    if (!editor) {
      setPlain(true);
      return undefined;
    }
    editor.focus();
    return () => editor.destroy();
  }, [app, first]);
  useEffect(() => {
    if (!plain || !field.current) return;
    const at = field.current.value.length;
    field.current.focus();
    field.current.setSelectionRange(at, at);
  }, [plain]);
  return (
    <div ref={card} className={`asi-reader-note ${SCROLL_AREA}`} data-writing="">
      {plain ? (
        <textarea ref={field} className="asi-reader-note__field" aria-label={t('reader.note.label')} defaultValue={first} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <div ref={host} className="asi-reader-note__editor" aria-label={t('reader.note.label')} />
      )}
    </div>
  );
}

/** A highlight's note as Obsidian shows Markdown; a press on it takes it up to be written. */
export function NoteText({ note, onWrite }: { note: string; onWrite: () => void }): React.JSX.Element {
  const { app } = usePanel();
  const shown = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = shown.current;
    if (!element) return undefined;
    const component = new Component();
    component.load();
    element.replaceChildren();
    void MarkdownRenderer.render(app, note, element, '', component);
    return () => {
      component.unload();
      element.replaceChildren();
    };
  }, [app, note]);
  return (
    <div className={`asi-reader-note ${SCROLL_AREA}`} role="button" tabIndex={0} aria-label={t('reader.note.edit')} onClick={onWrite} onKeyDown={(event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      onWrite();
    }}>
      <div ref={shown} className="asi-reader-note__text markdown-rendered" />
    </div>
  );
}
