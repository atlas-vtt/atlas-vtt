import { isSide, parseAsset, type AssetRef } from './asset.ts';
import { drawingsField, type BookMapDrawings } from './bookDrawings.ts';
import { isMapId, parseMapOrder, parseMapSigns, parseNestedMaps, rootEntrances, type BookMapOrder, type BookNestedMap, type MapEntrance, type MapLock, type MapSign } from './bookLevels.ts';
import { MAX_BOOK_QUESTS, MAX_MAP_TITLE, parseBookQuest, type BookQuest } from './bookMap.ts';
import { locksField } from './bookPlaces.ts';
import { isWriter } from './bookTaken.ts';
import { bookLine } from './bookText.ts';
import { veilField, type BookMapVeil } from './bookVeil.ts';
import { isRecord } from './shape.ts';

/**
 * The campaign's world map: an image by hash and its own size in pixels. It never names its file. Its
 * entrances lead into the maps the GM's pins open, and theirs further (`maps`, each once however
 * often it is entered); an older GM names neither. Its signs are the pins the GM made readable on it,
 * its closed ways the pins whose maps the GM keeps shut. Where the campaign has several world maps, or
 * a scene several floors players may see, the others are among `maps` and `BookMapOrder` says how they
 * lie beside each other; `title` names this one then.
 */
export interface BookWorldMap extends BookMapOrder {
  readonly image: AssetRef;
  readonly width: number;
  readonly height: number;
  /** Its id, where an entrance leads back to it. */
  readonly id?: string;
  readonly title?: string;
  readonly entrances?: readonly MapEntrance[];
  readonly maps?: readonly BookNestedMap[];
  readonly locks?: readonly MapLock[];
  readonly signs?: readonly MapSign[];
  readonly drawings?: BookMapDrawings;
  /** What hides part of it from players (`BookMapVeil`), which only a page that draws it is sent. */
  readonly veil?: BookMapVeil;
}

/**
 * Sent to one player whose page reads its book in parts (`book-parts`): the world map or the quests
 * alone, once only that part changed. A page that never said so gets its whole book instead.
 */
export type BookPartMessage =
  | { readonly t: 'book-map'; readonly worldMap: BookWorldMap | null }
  | { readonly t: 'book-quests'; readonly quests: readonly BookQuest[] };

/**
 * A page tells the GM that it reads its book in parts, on every reach of the GM. `tiles`: it draws the
 * world map and the maps it leads into from their tile pyramids (`AssetRef.tiles`), as the table's
 * map; a GM that knows the word hands it those, any other page each map as one image. `fog`: it draws
 * a map's veil over it (`BookMapVeil`); a GM that knows the word hands it the maps whose players' view
 * hides anything with their veils, and no such map to any other page. `bag`: it reads its character's
 * bag alone (`book-bag`); any other page gets its whole book when the bag changed by another hand.
 * `shared`: it reads what the other players share (`book-shared`), which no other page is sent. `list`:
 * the name its browser writes by in the player's list (`waitingList.ts`): it knows those writes and lays
 * them over its book itself; after one of another name, and for a page that names none, its whole book follows.
 */
export interface PlayerBookParts {
  readonly t: 'book-parts';
  readonly tiles?: true;
  readonly fog?: true;
  readonly bag?: true;
  readonly shared?: true;
  readonly list?: string;
}

/** A page's word that it reads its book in parts, as the GM reads it. */
export const parseBookParts = (value: Record<string, unknown>): PlayerBookParts => ({ t: 'book-parts', ...(value.tiles === true && { tiles: true }), ...(value.fog === true && { fog: true }), ...(value.bag === true && { bag: true }), ...(value.shared === true && { shared: true }), ...(isWriter(value.list) && { list: value.list }) });

/**
 * A page tells the GM whether its book covers the map now (sent when that changes, and on every
 * reach of the GM). The GM may leave the table's activity out of what it sends a covered page
 * (pointers, lasers and measurements, the places of drags under way) and sends the latest once it
 * is uncovered; everything the map shows when it stops moving still comes. A GM that does not know
 * the message leaves it unread.
 */
export interface PlayerBookCover {
  readonly t: 'book-cover';
  readonly covered: boolean;
}

/** A page's cover message as the GM reads it, or null for anything malformed. */
export const parseBookCover = (value: Record<string, unknown>): PlayerBookCover | null => (typeof value.covered === 'boolean' ? { t: 'book-cover', covered: value.covered } : null);

export const isBookPartType = (t: unknown): t is BookPartMessage['t'] => t === 'book-map' || t === 'book-quests';

/**
 * A world map as sent: null for none, undefined when it is malformed. One whose veil is malformed is
 * none: drawn without it, it would show what the veil hides.
 */
export function parseWorldMap(value: unknown): BookWorldMap | null | undefined {
  if (value === null) return null;
  if (!isRecord(value) || !isSide(value.width) || !isSide(value.height)) return undefined;
  const image = parseAsset(value.image);
  const id = isMapId(value.id) ? value.id : undefined;
  const maps = parseNestedMaps(value.maps, id);
  const entrances = maps === null ? null : rootEntrances(value.entrances, maps);
  const signs = parseMapSigns(value.signs);
  const veil = veilField(value.veil);
  if (image === null || maps === null || entrances === null || signs === null) return undefined;
  if (veil === null) return null;
  const title = value.title === undefined ? null : bookLine(value.title, MAX_MAP_TITLE);
  return {
    image, width: value.width, height: value.height, ...(id !== undefined && { id }), ...(title !== null && { title }), ...(entrances.length > 0 && { entrances }), ...(maps.length > 0 && { maps }),
    ...locksField(value.locks), ...(signs.length > 0 && { signs }), ...drawingsField(value.drawings), ...(veil !== undefined && { veil }), ...parseMapOrder(value, id, maps),
  };
}

/**
 * A book's quests: the GM's text, which the player only reads, so a quest the page cannot read (of a
 * newer GM, say) is left out and the rest of the book still shown; an id twice keeps the first.
 * None for a GM that gives none; null for a list that is no list or longer than a book holds.
 */
export function parseQuests(value: unknown): BookQuest[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_BOOK_QUESTS) return null;
  const quests = new Map<string, BookQuest>();
  for (const entry of value) {
    const quest = parseBookQuest(entry);
    if (quest !== null && !quests.has(quest.id)) quests.set(quest.id, quest);
  }
  return [...quests.values()];
}

/** A part of a book as the page reads it, or null for anything malformed. */
export function parseBookPart(value: Record<string, unknown>): BookPartMessage | null {
  if (value.t === 'book-map') {
    const worldMap = parseWorldMap(value.worldMap);
    return worldMap === undefined ? null : { t: 'book-map', worldMap };
  }
  const quests = value.t === 'book-quests' && value.quests !== undefined ? parseQuests(value.quests) : null;
  return quests === null ? null : { t: 'book-quests', quests };
}
