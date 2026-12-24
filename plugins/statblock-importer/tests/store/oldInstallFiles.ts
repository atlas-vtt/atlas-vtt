/**
 * The files of an install from before the entries, as the importer wrote them up to 501f4a77b: drafts, readings
 * and reader records in their folders under the PDF's hash, and the collections books were added to in
 * `book-collections.json`. Written out here, not by today's writers, so a change to how the files are read back
 * shows against what older installs hold. The text reader of then stamped its readings `text/1001`.
 */

export const OLD_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
export const OLD_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
export const OLD_C = 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';

/** A drafted book in a collection, opened in the reader, its doubts stored as the readers named them then. */
export const OLD_DRAFT_A = {
  version: 1,
  pdf: {
    sha256: OLD_A,
    fileName: 'Deep Dwellers.pdf',
    pageCount: 8,
    vaultPath: 'Books/Deep Dwellers.pdf',
    byteLength: 4096,
    firstPage: null,
  },
  templateId: null,
  createMode: 'new',
  folder: 'Bestiary',
  collectionId: 'Underdark',
  statblocks: [
    {
      id: 'statblock-1',
      page: 1,
      rect: [36, 72, 300, 400],
      read: { name: 'Aboleth', ac: 17, hp: 150 },
      fields: { name: 'Aboleth', ac: 17, hp: 150 },
      flags: ['ac-differs:16', 'CHA:doubtful', 'a-flag-from-later:kept'],
      included: true,
      art: null,
      templateId: null,
    },
    {
      id: 'statblock-3',
      page: 3,
      rect: [36, 72, 300, 400],
      read: { name: 'Goblin', ac: 15, hp: 7 },
      fields: { name: 'Goblin', ac: 15, hp: 7 },
      flags: ['no-cr'],
      included: true,
      art: null,
      templateId: null,
    },
  ],
  tokens: [],
  saved: [],
  library: [],
  saveScope: 'ticked',
  savedContent: null,
};

export const OLD_READER_A = {
  version: 1,
  pdf: {
    sha256: OLD_A,
    fileName: 'Deep Dwellers.pdf',
    pageCount: 8,
    vaultPath: 'Books/Deep Dwellers.pdf',
    byteLength: 4096,
    firstPage: null,
  },
  tab: 'extract',
  page: 0,
  bookmarks: [],
  highlights: [],
};

/** A book read whole by the text reader of then, never drafted. */
export const OLD_READING_B = {
  version: 1,
  pdf: {
    sha256: OLD_B,
    fileName: 'Sky Lords.pdf',
    pageCount: 8,
    vaultPath: 'Books/Sky Lords.pdf',
    byteLength: null,
    firstPage: null,
  },
  reader: { reader: 'text', version: 1001 },
  statblocks: [{ id: 'statblock-2', page: 2, rect: [36, 72, 300, 400], fields: { name: 'Griffon', hp: 59 }, flags: [] }],
  skippedPages: [5],
  progress: { kind: 'complete' },
};

/** A book whose reading by the text reader of then was stopped at page 4 of 8, so the scan reader's. */
export const OLD_READING_C = {
  version: 1,
  pdf: {
    sha256: OLD_C,
    fileName: 'Sea Kings.pdf',
    pageCount: 8,
    vaultPath: 'Old/Sea Kings.pdf',
    byteLength: null,
    firstPage: null,
  },
  reader: { reader: 'text', version: 1001 },
  statblocks: [
    {
      id: 'statblock-1',
      page: 1,
      rect: [36, 72, 300, 400],
      fields: { name: 'Sahuagin', hp: 22 },
      flags: ['hp-unchecked'],
    },
  ],
  skippedPages: [],
  progress: { kind: 'partial', checkpoint: { nextPage: 4, boxes: [], vocabulary: [], widths: [] } },
};

export const OLD_READER_C = {
  version: 1,
  pdf: {
    sha256: OLD_C,
    fileName: 'Sea Kings.pdf',
    pageCount: 8,
    vaultPath: null,
    byteLength: null,
    firstPage: null,
  },
  tab: 'read',
  page: 0,
  bookmarks: [],
  highlights: [],
};

export const OLD_COLLECTIONS = { [OLD_A]: 'Added there', [OLD_B]: 'Skies', [OLD_C]: 'Seas' };
