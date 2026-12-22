import { pinName, showsPinName } from '../../../tools/pinNames';
import type { NotePin } from '../../../types';

/**
 * The name players read under a GM's pin, as a field to spread: the one the GM's map shows under it
 * (the pin's own, else its note's, never a path), and none while "Show name" is off.
 */
export function sentPinName(pin: Pick<NotePin, 'name' | 'notePath' | 'link' | 'showName'>): { readonly name?: string } {
  return showsPinName(pin) ? { name: pinName(pin) } : {};
}
