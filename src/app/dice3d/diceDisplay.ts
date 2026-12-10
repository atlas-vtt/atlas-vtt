import { t } from '../i18n';

/** How rolls are shown: as a result card, or thrown as dice at normal or double speed. */
export type DiceDisplay = 'card' | 'fast' | 'full';

export const DICE_DISPLAY_OPTIONS: readonly { value: DiceDisplay; label: string }[] = [
  { value: 'card', label: t('diceSettings.display.card') },
  { value: 'fast', label: t('diceSettings.display.fast') },
  { value: 'full', label: t('diceSettings.display.full') },
];

export const DICE_DISPLAY_HINTS: Record<DiceDisplay, string> = {
  card: t('diceSettings.display.cardHint'),
  fast: t('diceSettings.display.fastHint'),
  full: t('diceSettings.display.fullHint'),
};

export function isDiceDisplay(value: unknown): value is DiceDisplay {
  return DICE_DISPLAY_OPTIONS.some((option) => option.value === value);
}

/** How long a landed result stands, as a 3D panel or a card, before it leaves on its own. */
const ROLL_LINGER_MS = 10000;
/**
 * The same with Fast dice: a table that asks for quick rolls wants them gone soon, as the result
 * stands over the initiative tracker. Long enough to read the total and its dice.
 */
const FAST_ROLL_LINGER_MS = 4000;

export function rollLingerMs(display: DiceDisplay): number {
  return display === 'fast' ? FAST_ROLL_LINGER_MS : ROLL_LINGER_MS;
}

/** How a throw plays out. */
export interface ThrowStyle {
  /** How much faster than real time the throw plays. */
  speed: number;
  /** Most wall hits a die may make on its way; a quick throw rattles less. */
  maxWallHits: number;
  /** How long the landed result stands (`rollLingerMs`). */
  lingerMs: number;
}

const NORMAL_THROW: ThrowStyle = { speed: 1, maxWallHits: Infinity, lingerMs: rollLingerMs('full') };
const FAST_THROW: ThrowStyle = { speed: 2, maxWallHits: 3, lingerMs: rollLingerMs('fast') };

export function throwStyle(display: DiceDisplay): ThrowStyle {
  return display === 'fast' ? FAST_THROW : NORMAL_THROW;
}
