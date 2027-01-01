import type { Message } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const reader = {
  'reader.findStart.title': 'Prepare this scanned book',
  'reader.findStart.lede': 'Its pages are pictures, so Atlas has to read them first. This can take several minutes, and you can go on reading meanwhile. Then you draw a box around each statblock you want.',
  'reader.findStart.start': 'Prepare book',
  'reader.findStart.system': 'Game system',
  'reader.findStart.choose': 'Choose a game system',
  'reader.findStart.systems': 'Game systems',
  'reader.findStart.yourTemplates': 'Your templates',
  'reader.findStart.another': 'Another system',
  'reader.findStart.scanOnly': 'Scanned pages are read for {template} only.',
  'reader.noExtraction.title': 'This book is only for reading',
  'reader.noExtraction.lede': 'Its PDF does not allow copying its text, so Atlas cannot read statblocks from it. A copy without that restriction, from its publisher, can be read for statblocks.',
  'reader.noExtraction.notice': '{file} does not allow copying its text: it opens for reading, and Atlas cannot read statblocks from it.',
} satisfies Record<string, Message>;
