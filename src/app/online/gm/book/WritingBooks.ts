import type { Characters, PlayedCharacter } from './characters.ts';
import { ownBookOf } from './playerWritings.ts';

export interface WritingBooksPorts {
  /** Every player the campaign knows, there or not. */
  players(): readonly { readonly id: string }[];
  /** The campaign's characters that are given to a player. */
  charactersOf(player: string): readonly string[];
}

/** Which books hold a player's notes and pins, by their keys. */
export class WritingBooks {
  constructor(private readonly ports: WritingBooksPorts, private readonly characters: Characters) {}

  /** The player's own first, then their character's and those of the campaign's characters given to them, but a character someone else plays right now, whose book is that player's. */
  of(player: string, character: PlayedCharacter | null = this.characters.of(player)): readonly string[] {
    const keys = new Set([ownBookOf(player), ...(character === null ? [] : [character.key]), ...this.ports.charactersOf(player)]);
    return [...keys].filter((key) => this.characters.playersOf(key).every((holder) => holder === player));
  }

  /** Those of all the other players. */
  ofOthers(player: string): readonly string[] {
    return this.ports.players().flatMap(({ id }) => (id === player ? [] : this.of(id)));
  }
}
