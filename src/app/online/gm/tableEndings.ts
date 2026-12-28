import type { LostTable, TableEnd } from './tableEnd.ts';

/** How a running table ends, or Obsidian goes, as `OnlineControl` hears of it; the relay's own ends are `TableEnd`. */
export type HowItEnds = 'stop' | 'link' | 'gone' | 'close' | TableEnd;

/** What an end does with the players' books, the table, the campaign played and the table kept in this device's data for a reload. */
export interface Ending {
  /** Every player's book that changed is saved first, while the table still runs whole (`SavedBooks.end`). */
  readonly saveFirst: boolean;
  /** The table is ended on the server, closed and left there (sending what of the books needs no wait, `SavedBooks.close`), or the relay closed it already. */
  readonly table: 'end' | 'close' | 'over';
  /** The table kept for a reload is forgotten. */
  readonly forget: boolean;
  /** Its campaign is played no longer, which closes the folders it opened to its players. */
  readonly unplay: boolean;
}

/** Ended on the server at once: what was not saved by then stays as last saved, and nothing is sent after. */
const AT_ONCE: Ending = { saveFirst: false, table: 'end', forget: true, unplay: true };
const LOST: Ending = { saveFirst: false, table: 'over', forget: true, unplay: true };
const KEPT: Ending = { saveFirst: false, table: 'over', forget: false, unplay: true };

/**
 * Every way a running table ends, or Obsidian goes, and what each does: the one place that decides it.
 * Nothing is saved after a table ended, and none of these waits for anything but the first.
 */
const ENDINGS: Readonly<Record<HowItEnds, Ending>> = {
  // The GM stops it (the dock, the command). While it runs on whole the books that changed are saved, for
  // `SAVE_END_MS` at most, and the GM sees it stopping; where none changed it ends at once. Then it ends on the
  // server, is forgotten, and its campaign is played no longer, last. Stopped again meanwhile, or a table
  // started, a new link asked for or Obsidian closed meanwhile, it ends at once (`endingOf`).
  stop: { ...AT_ONCE, saveFirst: true },
  // A new link (`newLink`): nothing is saved; it ends and is forgotten, its campaign stays played for the table
  // that starts on the new link (none starting, it is played no longer), and the books saved at the old link are
  // deleted after.
  link: { ...AT_ONCE, unplay: false },
  // Its campaign is played no longer: deleted on the campaign page, which deletes the books saved at its link
  // after, or gone on another device. Nothing is saved; it ends and is forgotten.
  gone: { ...AT_ONCE, unplay: false },
  // Obsidian closes, or Atlas reloads: nothing can be waited for, and the timers are gone. A book that changed
  // and needs no note read is sent whole, every other stays as last saved. The table stays on the server and
  // here, its campaign played, and is taken up again at the next start, which saves the rest.
  close: { saveFirst: false, table: 'close', forget: false, unplay: false },
  // The relay ended it for good: nothing is saved (the server takes no book of a table that is over); it is
  // forgotten, the GM is told why, and its campaign is played no longer.
  refused: LOST,
  'no-access': LOST,
  superseded: LOST,
  // Another Obsidian took it over, and saves its books now, or it waits on the server for an updated Atlas: it
  // stays kept, and its campaign is played no longer here.
  replaced: KEPT,
  outdated: KEPT,
};

/** What a table ends with; one already stopping ends at once where it would save or be left on the server. */
export function endingOf(how: HowItEnds, stopping: boolean): Ending {
  return stopping && (how === 'stop' || how === 'close') ? AT_ONCE : ENDINGS[how];
}

/** Whether the relay ended the table for good: the GM is told how. */
export const isLost = (how: HowItEnds): how is LostTable => ENDINGS[how] === LOST;
