import { Notice } from 'obsidian';
import { inMainWindow } from '../../plugin/mainWindow';
import { enter, leave } from './noticeMotion';

/** The notice and the container it stacks in, while one of the importer's is there: `styles/kit/_notices.scss`. */
export const NOTICE_CLASSES = ['asi-importer', 'asi-notice'];
export const HOST_CLASSES = ['asi-importer', 'asi-notice-host'];

/**
 * A message for the GM, in the GM's main window whatever window Obsidian counts active (`inMainWindow`), in the look
 * of Atlas's notice card. It is Obsidian's notice, so it stacks with Atlas's and Obsidian's in one column, stays while
 * the pointer is on it and goes on a click and after its time, as Atlas's do; `duration` is Obsidian's (milliseconds,
 * 0 stays until hidden). Every message of the importer goes through here: a test keeps `new Notice` out of every other
 * file.
 */
export function showNotice(message: string | DocumentFragment, duration?: number): Notice {
  const notice = inMainWindow(() => (duration === undefined ? new Notice(message) : new Notice(message, duration)));
  // Absent only where Obsidian itself is stood in for.
  const el = notice.containerEl as HTMLElement | undefined;
  if (!el) return notice;
  el.classList.add(...NOTICE_CLASSES);
  // Read out by screen readers when it appears, without taking the focus.
  el.setAttribute('role', 'status');
  el.parentElement?.classList.add(...HOST_CLASSES);
  enter(el);
  let leaving = false;
  // Obsidian hides a notice by this method from its timer and its click: the exit is the importer's everywhere.
  notice.hide = (): void => {
    if (leaving) return;
    leaving = true;
    if (el.ownerDocument.defaultView === null) remove(el);
    else leave(el, () => remove(el));
  };
  return notice;
}

/** What Obsidian's own `hide` ends with: the notice goes, and its container once it is empty. */
function remove(el: HTMLElement): void {
  const container = el.parentElement;
  el.remove();
  if (!container) return;
  if (container.childElementCount === 0) container.remove();
  else if (!container.querySelector(':scope > .asi-notice')) container.classList.remove(...HOST_CLASSES);
}

/** How long a notice that can be taken back stays: long enough to read it and reach its button. */
const UNDO_MS = 10_000;

/**
 * A notice of something done that can be taken back: its message and a button that takes it back (`undo`) and closes
 * the notice; it stays a while longer than a plain one.
 */
export function showUndoNotice(message: string, undoLabel: string, undo: () => void): Notice {
  const doc = activeDocument;
  const text = doc.createDocumentFragment();
  text.append(doc.createTextNode(`${message} `));
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'asi-notice__undo';
  button.textContent = undoLabel;
  text.append(button);
  const notice = showNotice(text, UNDO_MS);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    undo();
    notice.hide();
  }, { once: true });
  return notice;
}
