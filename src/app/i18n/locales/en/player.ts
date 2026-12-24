import type { Message } from '../../types';

export const player = {
  'player.frozen': 'Play paused',
  'player.unfrozen': 'Play goes on',
  'player.windowFrozen': 'Player window frozen',
  'player.windowFollows': 'The player window follows you again',
  'player.nothingToFreeze': 'Players are not shown this scene yet',
  'player.notOpen': 'Player window is not open',
  'player.isMain': 'Error: Player window is the main window',
  'player.connecting': 'Connecting to game session…',
  'player.paused': 'Paused',
  'player.notItsTurn': "It is not this token's turn",
  'player.movesPaused': 'Play is paused',
  'player.movementUsedUp': 'This token has no movement left this turn',
  'player.title': 'Atlas player view',
  'player.setupFailed': 'Failed to set up player window',
  'player.toggleFullScreen': 'Toggle player window full screen',
} as const satisfies Record<string, Message>;
