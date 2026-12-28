import type { TokenEntity } from '../../../types';
import type { PlayedCharacter } from '../book/characters.ts';

/** What a roll reads of the character a player plays. */
export type RollingCharacter = Pick<PlayedCharacter, 'sheet' | 'imagePath' | 'statblockPath'>;

/**
 * A played character as the token its roll is made for while its player has none on the shared map: what names the
 * roll in the GM's log and which dice it takes. No scene holds it, so no roll names it to players.
 */
export function characterToken(character: RollingCharacter | null): TokenEntity | null {
  if (character === null) return null;
  const { sheet, imagePath, statblockPath } = character;
  return { id: 'own-character', kind: 'character', name: sheet.name, imagePath, x: 0, y: 0, ...(statblockPath !== null && { statblockPath }) };
}
