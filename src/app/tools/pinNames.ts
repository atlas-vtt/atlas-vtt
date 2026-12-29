import { textForPlayers } from '../services/noteText/noteText';
import type { NotePin } from '../types';
import { pinNoteLink } from './pinNoteLink';
import { pinBookPage } from '../types/pinLinkTypes';
import { t } from '../i18n';

/** The longest name a pin shows: a place's name, not a sentence. */
export const MAX_PIN_NAME = 60;

/** What a pin's link is called: the heading it names, else its note's or folder's name without the extension. */
export function linkName(notePath: string): string {
  const { linkpath, heading } = pinNoteLink(notePath);
  if (heading !== null) return heading;
  const last = linkpath.replace(/\/+$/, '').split('/').pop() ?? '';
  return last.replace(/\.(md|atlasmap)$/i, '');
}

/** What a pin's link is called: its book's page where it links one, else its note's name (`linkName`). */
export function linkedName(pin: Pick<NotePin, 'notePath' | 'link'>): string {
  const page = pinBookPage(pin);
  if (page) return t('pin.bookPage', { page: page.page });
  return linkName(typeof pin.notePath === 'string' ? pin.notePath : '');
}

/** The name the GM gave the pin, trimmed and cut to `MAX_PIN_NAME`; null where it has none (a map file may hold anything). */
export function ownPinName(pin: Pick<NotePin, 'name'>): string | null {
  const name = typeof pin.name === 'string' ? pin.name.trim() : '';
  return name === '' ? null : name.slice(0, MAX_PIN_NAME);
}

/** The name a pin shows, which players may read: the GM's, else its link's (which follows a renamed note, since the link does), without the GM's comments. */
export function pinName(pin: Pick<NotePin, 'name' | 'notePath' | 'link'>): string {
  return textForPlayers(ownPinName(pin) ?? linkedName(pin), 'a pin').slice(0, MAX_PIN_NAME);
}

/** The name shows on the map: switched on and not empty. */
export function showsPinName(pin: Pick<NotePin, 'name' | 'notePath' | 'link' | 'showName'>): boolean {
  return pin.showName === true && pinName(pin) !== '';
}
