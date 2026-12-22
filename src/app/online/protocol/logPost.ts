import { bookText } from './bookText.ts';
import { shownLine } from './chat.ts';
import { isRecord } from './shape.ts';
import { isFieldKey, isSheetKey } from './sheetValues.ts';

/** From this GM level on a player posts an ability, a spell or an item of theirs to the table's log (`log-post`). */
export const LOG_POST_GM_LEVEL = 20;
/** The longest title, line under it and text of a post, in characters; a longer text is cut. */
export const MAX_POST_TITLE = 120;
export const MAX_POST_META = 200;
export const MAX_POST_TEXT = 6000;

/** An ability, a spell or an item a player posted for everyone to read, in the words their page was sent: its name, a line about it and its Markdown text. */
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
}

const ITEM_ID = /^[0-9a-f]{24}$/;

/** A post as a log entry carries it, or null for anything malformed. */
export function parsePostedCard(value: Record<string, unknown>): PostedCard | null {
  const title = shownLine(value.title, MAX_POST_TITLE);
  const meta = value.meta === undefined ? undefined : shownLine(value.meta, MAX_POST_META);
  const body = bookText(value.body, MAX_POST_TEXT);
  return title === null || meta === null || body === null ? null : { title, ...(meta !== undefined && { meta }), body };
}

/** What a player posts as the GM reads it, or null for anything malformed. */
export function parseLogPost(value: Record<string, unknown>): PlayerLogPost | null {
  const { of } = value;
  if (!isRecord(of)) return null;
  if (of.kind === 'ability') return isFieldKey(of.list) && isSheetKey(of.key) ? { t: 'log-post', of: { kind: 'ability', list: of.list, key: of.key } } : null;
  return of.kind === 'item' && typeof of.id === 'string' && ITEM_ID.test(of.id) ? { t: 'log-post', of: { kind: 'item', id: of.id } } : null;
}
