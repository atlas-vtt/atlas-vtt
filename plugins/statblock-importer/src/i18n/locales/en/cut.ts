import type { Message } from '../../types';

/** Cutting a figure out of its page for a token or a statblock's art, and touching it up. */
export const cut = {
  'cut.removeBackground': 'Remove background',
  'cut.keepBackground': 'Keep background',
  'cut.touchUp': 'Touch up',
  'cut.brush': 'Brush',
  'cut.add': 'Add',
  'cut.erase': 'Erase',
  'cut.hintAdd': 'Paint over what is missing',
  'cut.hintErase': 'Paint over what should go',
  'cut.hintFind': 'Paint over the creature',
  'cut.brushSize': 'Brush size',
  'cut.undo': 'Undo',
  'cut.undoNothing': 'No strokes yet',
  'cut.startOver': 'Start over',
  'cut.done': 'Done',
  'cut.none': 'No figure found',
  'cut.nothing': 'Nothing found here. Drag a square around it.',
  'cut.finding': 'Finding the figure…',
  'cut.backgroundFirst': 'Remove the background first',
  'cut.artFromPage': 'Pick art from the page first',
  'cut.emptyHint': 'Click a creature on the page and it lands here.',
  'cut.editTokens': 'Edit tokens',
  'cut.keys.swap': 'Swap Add and Erase',
  'cut.keys.hold': 'while held',
} satisfies Record<string, Message>;
