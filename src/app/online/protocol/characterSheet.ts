import { NOTE_LINK_PLACES, type NoteLinks } from './bookLinks.ts';
import { isFilingType } from './bookNotes.ts';
import { DEFAULT_BOOK_SLOTS } from './bookSlots.ts';
import type { SavedBook, SavedMessage } from './savedBook.ts';
import { isRecord } from './shape.ts';

export interface DeleteCharacterRequest {
  readonly characterTag: string;
}

export const isCharacterTag = (tag: unknown): tag is string => typeof tag === 'string' && /^[0-9a-f]{64}$/.test(tag);

export const CHARACTER_GONE = 'character-gone';

const WRITINGS: readonly string[] = ['book-note', 'book-note-delete', 'book-pin', 'book-pin-delete'];
export const isCharacterEdit = ({ t }: { readonly t: string }): boolean => !WRITINGS.includes(t) && !isFilingType(t);

/** Positions in the merged lists. Only Atlas knows which older notes and pins came with this character and which item links the party keeps. */
export interface CharacterParts {
  readonly notes: readonly number[];
  readonly pins: readonly number[];
  readonly partyLinks: readonly number[];
}

const positions = (value: unknown): number[] => Array.isArray(value) ? value.filter((n): n is number => Number.isSafeInteger(n) && n >= 0) : [];

export function characterPartsOf(value: unknown): CharacterParts | undefined {
  return isRecord(value) ? { notes: positions(value.notes), pins: positions(value.pins), partyLinks: positions(value.partyLinks) } : undefined;
}

function linksLeft(links: NoteLinks, parts?: CharacterParts): NoteLinks {
  const { items, quests, found } = links;
  const party = parts?.partyLinks.flatMap((at) => items?.[at] ?? []) ?? [];
  return { ...(party.length > 0 && { items: party }), ...(quests && { quests }), ...(found && { found }) };
}

/** The same opening order as Atlas, including notes reached through other notes or through more than one link. */
export function withoutCharacter({ characterParts, messages, ...saved }: SavedBook): SavedBook {
  const left: SavedMessage[] = [];
  const notes = new Map(messages.flatMap((message) => message.t === 'linked-note' ? [[message.id, message] as const] : []));
  const reached = new Set<string>();
  for (const message of messages) {
    switch (message.t) {
      case 'book': {
        const { book } = message;
        const notes = book.notes.filter((_, at) => !characterParts?.notes.includes(at));
        const pins = book.pins.filter((_, at) => !characterParts?.pins.includes(at));
        left.push({ ...message, book: { ...book, character: null, items: [], purse: [], slots: DEFAULT_BOOK_SLOTS, equipped: [], notes, pins } });
        break;
      }
      case 'book-links': {
        const links = linksLeft(message.links, characterParts);
        for (const place of NOTE_LINK_PLACES) for (const link of links[place] ?? []) reached.add(link.id);
        left.push({ t: message.t, links });
        break;
      }
      case 'book-statblock':
      case 'linked-note':
        break;
      case 'book-party':
      case 'book-shared':
        left.push(message);
        break;
    }
  }
  for (const id of reached) {
    const message = notes.get(id);
    if (!message) continue;
    left.push(message);
    for (const link of message.note?.links ?? []) reached.add(link.id);
  }
  return { ...saved, messages: left };
}
