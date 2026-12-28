import type { BaseToken, Character } from '../../types';
import { t } from '../../i18n';
import { textForPlayers } from '../../services/noteText/noteText';

/**
 * The name a token's nameplate shows: its own name, else its statblock's, else a
 * placeholder while a linked statblock's name is not read yet. A token with neither
 * has none. Players read it too, so what the GM wrote in either for themselves is left out.
 */
export function tokenDisplayName(token: BaseToken & Partial<Pick<Character, 'name' | 'statblockPath' | 'statblockName'>>): string | null {
  const own = textForPlayers(token.name ?? '', 'a token');
  if (own) return own;
  if (!token.statblockPath) return null;
  return textForPlayers(token.statblockName ?? '', token.statblockPath) || t('token.unknownCreature');
}
