import { animateMini } from 'framer-motion';
import { getDomHost } from '../host/dom';
import { EASE_CONTROL_POINTS, MOTION_NORMAL_MS, prefersReducedMotion } from '../utils/motion';

/** Set on the player window's body while the curtain is down (`player-window.scss`). */
export const PLAYER_CURTAIN_CLASS = 'atlas-player-window--curtain';
/** The sheet, black without a picture, over everything in the player window but an image handed out. */
const CURTAIN_CLASS = 'atlas-player-curtain';
/** What the sheet shows instead of black (`showCurtainPicture`). */
const PICTURE_CLASS = 'atlas-player-curtain__picture';
/** How long the sheet takes to go down. A whole screen at a table changes, so slower than a panel. */
export const CURTAIN_DOWN_MS = 400;
/** How long it takes to lift: what players see comes back a little slower than it left. */
const CURTAIN_UP_MS = 500;

const opacityOf = (element: HTMLElement): number => Number(getDomHost().ownerWindow(element).getComputedStyle(element).opacity);

const sheetOf = (doc: Document): HTMLElement | null => doc.body.querySelector<HTMLElement>(`:scope > .${CURTAIN_CLASS}`);

/** Fades `element` to `to`; resolves once it is there. */
async function fade(element: HTMLElement, from: number, to: number, ms: number): Promise<void> {
  // In a list, since Motion takes an element of another window for no element at all
  await animateMini([element], { opacity: [from, to] }, { duration: ms / 1000, ease: [...EASE_CONTROL_POINTS] });
}

/**
 * Lowers the curtain over the player window's document `doc`, or lifts it, fading from wherever
 * the sheet is now, so changing course halfway never jumps. The sheet is added on first use, at
 * once, and stays. Motion's `animateMini` is the browser's own animation of the sheet's window:
 * its full `animate` runs on the main window's clock, which stops while the player window covers
 * the main window. The mirror blacks the canvas as well (`PlayerFrameMirror`), so a stylesheet
 * that failed to load cannot show the map.
 */
export function showPlayerCurtain(doc: Document, down: boolean): void {
  const { body } = doc;
  const sheet = sheetOf(doc);
  if (sheet) {
    const fadeMs = prefersReducedMotion(sheet) ? MOTION_NORMAL_MS : down ? CURTAIN_DOWN_MS : CURTAIN_UP_MS;
    // Read before the class changes
    const from = opacityOf(sheet);
    void fade(sheet, from, down ? 1 : 0, fadeMs).then(() => {
      // The picture leaves with the sheet, which is black again for the next scene change
      if (!body.classList.contains(PLAYER_CURTAIN_CLASS)) sheet.replaceChildren();
    });
  } else {
    body.createDiv({ cls: CURTAIN_CLASS });
  }
  body.toggleClass(PLAYER_CURTAIN_CLASS, down);
}

/**
 * Shows `picture` on the lowered curtain of `doc`, over the whole window, or black again for null. It
 * fades in over what the curtain showed. The sheet lets go of it once it is lifted.
 */
export function showCurtainPicture(doc: Document, picture: HTMLCanvasElement | null): void {
  const sheet = sheetOf(doc);
  if (!sheet) return;
  const fadeMs = prefersReducedMotion(sheet) ? MOTION_NORMAL_MS : CURTAIN_DOWN_MS;
  const before = Array.from(sheet.querySelectorAll<HTMLElement>(`.${PICTURE_CLASS}`));
  const removeBefore = (): void => before.forEach((each) => each.remove());
  if (picture) {
    picture.className = PICTURE_CLASS;
    sheet.appendChild(picture);
    void fade(picture, 0, 1, fadeMs).then(removeBefore);
  } else if (before.length > 0) {
    void Promise.all(before.map((each) => fade(each, opacityOf(each), 0, fadeMs))).then(removeBefore);
  }
}

/** Takes the curtain out of `doc`, when the player window lets go of it. */
export function removePlayerCurtain(doc: Document): void {
  doc.body.removeClass(PLAYER_CURTAIN_CLASS);
  sheetOf(doc)?.remove();
}
