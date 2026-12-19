import { Notice } from 'obsidian';
import { getDomHost } from '../host/dom';
import { animateNotice } from './noticeMotion';
import { PLAYER_WINDOW_CLASS } from './playerWindowMark';

/** Marks a notice as Atlas' own: `styles/_notices.scss` gives it the look of Atlas' floating surfaces. */
export const ATLAS_NOTICE_CLASS = 'atlas-notice';

/**
 * A message beside the map, in Atlas' look. It is Obsidian's notice, so it stacks with the others,
 * goes on a click and after its time, and shows in the window that is active, or in the main window while the
 * active one is the player window (`outsidePlayerWindow`); `duration` is
 * Obsidian's (milliseconds, 0 stays until dismissed). Every message Atlas shows goes through here:
 * a lint rule keeps `new Notice` out of every other file.
 */
export function showNotice(message: string | DocumentFragment, duration?: number): Notice {
  const notice = outsidePlayerWindow(() => (duration === undefined ? new Notice(message) : new Notice(message, duration)));
  // Absent only where Obsidian itself is stood in for.
  const el = notice.containerEl as HTMLElement | undefined;
  if (el) {
    el.classList.add(ATLAS_NOTICE_CLASS);
    // Read out by screen readers when it appears, without taking the focus
    el.setAttribute('role', 'status');
    animateNotice(notice);
  }
  return notice;
}

/**
 * `make` run with Obsidian's active window turned to the main window while the active one is the player window, and
 * turned back after. Obsidian puts a notice in the window it counts active, and from the player window's opening, or its
 * restoring at a start, it counts that one active until the main window takes the focus: the GM's notices would show to
 * the players, and the GM would see none.
 */
function outsidePlayerWindow<T>(make: () => T): T {
  // `activeDocument` is absent only where Obsidian is stood in for without a DOM.
  if (typeof activeDocument === 'undefined' || !activeDocument.body.hasClass(PLAYER_WINDOW_CLASS)) return make();
  // Obsidian keeps both on the main window, which is the plugin's own `window`.
  const [win, doc] = [activeWindow, activeDocument];
  const main = getDomHost().mainDocument();
  window.activeDocument = main;
  window.activeWindow = main.win;
  try {
    return make();
  } finally {
    window.activeWindow = win;
    window.activeDocument = doc;
  }
}

/**
 * A notice that offers one thing to do about it (Undo, Open): the message, then a link that does it and
 * closes the notice. `duration` should leave time to read the message and reach the link.
 */
export function showNoticeWithAction(text: string, actionLabel: string, onAction: () => void, duration: number): Notice {
  const message = createFragment();
  message.append(`${text} `);
  const link = createEl('a', { text: actionLabel, href: '#' });
  message.append(link);
  const notice = showNotice(message, duration);
  link.addEventListener('click', (event) => {
    event.preventDefault();
    notice.hide();
    onAction();
  });
  return notice;
}
