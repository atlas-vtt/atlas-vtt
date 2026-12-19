import type { Message } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const reader = {
  'reader.findStart.title': 'Find the statblocks in this book',
  'reader.findStart.lede': 'Atlas reads the pages and lists every statblock it finds, for you to check and import. You can go on reading meanwhile.',
  'reader.findStart.start': 'Find statblocks',
  'reader.findStart.system': 'Game system',
  'reader.findStart.choose': 'Choose a game system',
  'reader.findStart.systems': 'Game systems',
  'reader.findStart.yourTemplates': 'Your templates',
  'reader.findStart.another': 'Another system',
  'reader.findStart.scanOnly': 'Scanned pages are read for {template} only.',
  'reader.noExtraction.title': 'This book is only for reading',
  'reader.noExtraction.lede': 'Its PDF does not allow copying its text, so Atlas finds no statblocks in it. A copy without that permission, from its publisher, can be read for statblocks.',
  'reader.noExtraction.notice': '{file} does not allow copying its text: it opens for reading, and Atlas finds no statblocks in it.',
} satisfies Record<string, Message>;
