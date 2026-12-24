import { MAX_GM_FRAME, type PlayerBook } from '../../protocol/index.ts';
import { itemsForPlayers, MAX_SENT_ITEMS } from './bookItem.ts';

/** Room in a frame for what goes round a book: the envelope, and the last writes of its player's devices. */
const AROUND = 8 * 1024;

/** A whole book as it leaves for its player: its items take what the rest of it leaves of the one frame it goes in. */
export function bookForPlayers(book: PlayerBook): PlayerBook {
  const rest = JSON.stringify({ ...book, items: [] }).length;
  return { ...book, items: itemsForPlayers(book.items, Math.min(MAX_SENT_ITEMS, MAX_GM_FRAME - AROUND - rest)) };
}
