import { bookText } from './bookText.ts';
import { parseAudience, shownLine } from './chat.ts';
import { isRecord } from './shape.ts';
import { isFieldKey, isSheetKey } from './sheetValues.ts';

/** From this GM level on a player posts an ability, a spell or an item of theirs to the table's log (`log-post`). */
export const LOG_POST_GM_LEVEL = 20;
/** From this GM level on a post may name who reads it (`PlayerLogPost.to`). An older GM reads no names and shows it to everyone: it is never sent any. */
export const LOG_POST_READERS_GM_LEVEL = 21;
/** The longest title, line under it and text of a post, in characters; a longer text is cut. */
export const MAX_POST_TITLE = 120;
export const MAX_POST_META = 200;
export const MAX_POST_TEXT = 6000;

/** An ability, a spell or an item a player posted, in the words their page was sent: its name, a line about it and its Markdown text. */
export interface PostedCard {
  readonly title: string;
  readonly meta?: string;
  readonly body: string;
}

/** What a player posts: an ability of their sheet by its list and key, or an item of theirs. Never its words, which the GM's Atlas has. */
export type PostedThing =
  | { readonly kind: 'ability'; readonly list: string; readonly key: string }
  | { readonly kind: 'item'; readonly id: string };

export interface PlayerLogPost {
  readonly t: 'log-post';
  readonly of: PostedThing;
  /** Who reads it besides its player: players by id, and `GM_AUTHOR` where the GM does; absent for everyone. */
  readonly to?: readonly string[];
}

const ITEM_ID = /^[0-9a-f]{24}$/;

/** A post as a log entry carries it, or null for anything malformed. */
export function parsePostedCard(value: Record<string, unknown>): PostedCard | null {
  const title = shownLine(value.title, MAX_POST_TITLE);
  const meta = value.meta === undefined ? undefined : shownLine(value.meta, MAX_POST_META);
  const body = bookText(value.body, MAX_POST_TEXT);
  return title === null || meta === null || body === null ? null : { title, ...(meta !== undefined && { meta }), body };
}

function parsePostedThing(of: unknown): PostedThing | null {
  if (!isRecord(of)) return null;
  if (of.kind === 'ability') return isFieldKey(of.list) && isSheetKey(of.key) ? { kind: 'ability', list: of.list, key: of.key } : null;
  return of.kind === 'item' && typeof of.id === 'string' && ITEM_ID.test(of.id) ? { kind: 'item', id: of.id } : null;
}

/** What a player posts as the GM reads it, or null for anything malformed: readers that cannot be read are no post, never one for everyone. */
export function parseLogPost(value: Record<string, unknown>): PlayerLogPost | null {
  const of = parsePostedThing(value.of);
  const to = value.to === undefined ? undefined : parseAudience(value.to);
  return of === null || to === null ? null : { t: 'log-post', of, ...(to !== undefined && { to }) };
}
