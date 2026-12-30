import { Sha256 } from '../../../utils/hashing';
import type { CharacterParts, NoteLinks, PlayerBook } from '../../protocol/index.ts';
import { itemForPlayers } from '../book/bookItem.ts';
import type { StoredBook, StoredItem } from '../book/bookStore.ts';
import { linksAsWritten, type LinkSource } from '../book/NoteLinks.ts';

export const characterTagOf = (code: string, id: string): string => new Sha256().update(new TextEncoder().encode(`${code}:${id}`)).hex();

export function itemSources(items: readonly StoredItem[]): LinkSource[] {
  return items.filter(({ by }) => by === undefined).map(itemForPlayers).map((item) => ({
    source: '', targets: linksAsWritten([item.description ?? '', item.price ?? '', ...item.properties.map((property) => property.value)].join('\n')),
  }));
}

// The player's own writing wins a repeated id in writingsIn. A fresh read of a campaign file makes fresh objects.
function onlyCharacter(shown: readonly { id: string }[], character: readonly { id: string }[], own: readonly { id: string }[]): number[] {
  const ids = new Set(character.map(({ id }) => id));
  for (const { id } of own) ids.delete(id);
  return shown.flatMap(({ id }, at) => ids.has(id) ? [at] : []);
}

export function characterPartsOfSheet(shown: PlayerBook, character: StoredBook, others: readonly StoredBook[], links: NoteLinks, party: readonly StoredItem[]): CharacterParts {
  const positions = new Map(links.items?.map(({ target }, at) => [target, at]));
  const targets = new Set(itemSources(party).flatMap(({ targets }) => [...targets].map(([target]) => target)));
  return {
    notes: onlyCharacter(shown.notes, character.notes, others.flatMap((other) => other.notes)),
    pins: onlyCharacter(shown.pins, character.pins, others.flatMap((other) => other.pins)),
    partyLinks: [...targets].flatMap((target) => positions.get(target) ?? []),
  };
}
