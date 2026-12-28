import type { Message } from '../../types';

export const playerNotes = {
  'playerNotes.tab': 'Shared notes',
  'playerNotes.none': '{name} shares nothing with you yet.',
  'playerNotes.untitled': 'Untitled',
  'playerNotes.everyone': 'Everyone',
  'playerNotes.you': 'Only you',
  'playerNotes.youAmong': 'You',
  'playerNotes.whose': 'Whose notes',
  'playerNotes.blank': 'Nothing written yet.',
  'playerNotes.search': 'Search notes',
  'playerNotes.sort': 'Order',
  'playerNotes.sort.own': 'Player’s order',
  'playerNotes.sort.changed': 'Last changed',
  'playerNotes.folders': 'Folders',
  'playerNotes.pins': 'Pins',
  'playerNotes.pin': 'Pin: {kind}',
  'playerNotes.pin.treasure': 'Treasure',
  'playerNotes.pin.danger': 'Danger',
  'playerNotes.pin.dungeon': 'Dungeon',
  'playerNotes.pin.person': 'Person',
  'playerNotes.pin.note': 'Note',
} as const satisfies Record<string, Message>;
