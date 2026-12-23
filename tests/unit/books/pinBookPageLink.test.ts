import { describe, expect, it, vi } from 'vitest';
import { Container } from 'pixi.js';
import { bookPageOfSubpath, bookPageSubpath, pinBookPage, readPinLink, samePinLink, type BookPageLink } from '../../../src/app/types/pinLinkTypes';
import { linksReadableNote } from '../../../src/app/tools/pinNoteLink';
import { shownToPlayers } from '../../../src/app/tools/pinSharing';
import { isReadablePin, ReadablePins } from '../../../src/app/online/gm/pins/ReadablePins';
import { PlayerPins } from '../../../src/app/pixi/playerPins';
import { pinOpenLook } from '../../../src/app/pixi/pinOpenLook';
import { readablePinEntry } from '../../../src/app/pixi/pinReadableMenu';
import { pinName, showsPinName } from '../../../src/app/tools/pinNames';
import { readPinnedNotePreviews, readPinnedPagePreviews } from '../../../src/app/stores/pinnedNotePreviewSlice';
import type { ViewAtlasStore } from '../../../src/app/storeFactory';
import type { NotePin } from '../../../src/app/types';

const page12: BookPageLink = { kind: 'book-page', book: 'f00d', page: 12 };

const bookPin = (fields: Partial<NotePin> = {}): NotePin => ({ id: 'p1', kind: 'pin', x: 0, y: 0, notePath: '', link: page12, ...fields });

describe('the book page a pin links', () => {
  it('comes back from the scene file as it was written, its box ordered', () => {
    const written = JSON.parse(JSON.stringify(bookPin({ link: { ...page12, rect: [300, 540, 72, 500] } }))) as unknown as NotePin;
    expect(pinBookPage(written)).toEqual({ kind: 'book-page', book: 'f00d', page: 12, rect: [72, 500, 300, 540] });
    expect(readPinLink(JSON.parse(JSON.stringify(page12)))).toEqual(page12);
  });

  it('reads a note pin of an older map as linking no page, and what is no page as none', () => {
    expect(pinBookPage({ id: 'p0', kind: 'pin', x: 1, y: 2, notePath: 'Places/Inn.md' } as NotePin)).toBeNull();
    for (const link of [null, 'page=3', { kind: 'book-page', book: '', page: 1 }, { kind: 'book-page', book: 'f00d', page: 0 }, { kind: 'book-page', book: 'f00d', page: 1.5 }, { kind: 'video', book: 'f00d', page: 1 }]) {
      expect(readPinLink(link)).toBeNull();
    }
    expect(readPinLink({ kind: 'book-page', book: 'f00d', page: 2, rect: [1, 2, 3] })).toEqual({ kind: 'book-page', book: 'f00d', page: 2 });
  });

  it('is named by the subpath the book reader writes and reads, and read back from it', () => {
    expect(bookPageSubpath(page12)).toBe('page=12');
    expect(bookPageSubpath({ page: 3, rect: [72, 500, 300, 540] })).toBe('page=3&rect=72,500,300,540');
    expect(bookPageOfSubpath('f00d', '#page=3&offset=,540,&rect=72,500,300,540&color=red')).toEqual({ kind: 'book-page', book: 'f00d', page: 3, rect: [72, 500, 300, 540] });
    expect(bookPageOfSubpath('f00d', 'page=12')).toEqual(page12);
    expect(bookPageOfSubpath('f00d', 'Heading')).toBeNull();
    expect(bookPageOfSubpath('f00d', 'page=4&rect=1,,3,4')).toEqual({ kind: 'book-page', book: 'f00d', page: 4 });
  });

  it('is the same link only for the same book, page and box', () => {
    expect(samePinLink(page12, { ...page12 })).toBe(true);
    expect(samePinLink(page12, { ...page12, page: 13 })).toBe(false);
    expect(samePinLink(page12, { ...page12, rect: [1, 2, 3, 4] })).toBe(false);
    expect(samePinLink(undefined, page12)).toBe(false);
    expect(samePinLink(undefined, undefined)).toBe(true);
  });
});

describe('a pin that links a book page is the GM\'s alone', () => {
  it('is never shown to players nor sent to them online, readable or not, whatever note it also names', () => {
    for (const pin of [bookPin({ readable: true }), bookPin({ readable: true, notePath: 'Places/Inn.md' })]) {
      expect(linksReadableNote(pin)).toBe(false);
      expect(shownToPlayers(pin)).toBe(false);
      expect(isReadablePin(pin)).toBe(false);
    }
    expect(isReadablePin(bookPin({ readable: true, notePath: 'Places/Inn.md', link: undefined } as Partial<NotePin>))).toBe(true);
  });

  it('is excluded from online ReadablePins, player-window PlayerPins, and the Reveal-to-players menu while ordinary readable pins pass', () => {
    const notePin: NotePin = { id: 'note-1', kind: 'pin', x: 10, y: 20, notePath: 'Places/Inn.md', readable: true };
    const bookOnly = bookPin({ id: 'book-1', x: 30, y: 40, readable: true });
    const bookAndNote = bookPin({ id: 'book-2', x: 50, y: 60, notePath: 'Places/Inn.md', readable: true });
    const pins = { [notePin.id]: notePin, [bookOnly.id]: bookOnly, [bookAndNote.id]: bookAndNote };

    const readable = new ReadablePins(() => 'alias-1');
    const listed = readable.listed(
      { objects: { pins, tokens: {}, drawings: {}, texts: {}, fog: {}, lights: {}, walls: {}, doors: {}, sounds: {} }, grid: null } as unknown as Parameters<ReadablePins['listed']>[0],
      (points) => points.map(() => true),
    );
    expect(listed?.map((entry) => entry.pin.id)).toEqual(['note-1']);

    const playerPins = new PlayerPins({
      pins: () => pins,
      place: (pin) => ({ x: pin.x, y: pin.y }),
      draw: () => ({ view: new Container(), name: null, fitTo: () => undefined, whole: () => true }),
      scale: () => 1,
      zoom: () => 1,
      mapSize: () => ({ width: 1000, height: 1000 }),
    });
    playerPins.setSight((points) => points.map(() => true));
    playerPins.refresh();
    expect(playerPins.view.children.map((child) => child.label)).toEqual(['player-pin-note-1']);
    playerPins.destroy();

    const fakeStore = { getState: () => ({ patchObject: vi.fn() }) } as unknown as ViewAtlasStore;
    expect(readablePinEntry(fakeStore, bookOnly)).toBeNull();
    expect(readablePinEntry(fakeStore, bookPin({ notePath: 'Scenes/Keep.atlasmap' }))).toBeNull();
    expect(pinOpenLook(bookOnly)).toEqual({ label: 'Open in book', icon: 'book-open' });
  });
});

describe('a book page pin\'s name', () => {
  it('is its page until the GM names it', () => {
    expect(pinName(bookPin())).toBe('Page 12');
    expect(pinName(bookPin({ name: 'The map of the vale' }))).toBe('The map of the vale');
    expect(showsPinName(bookPin({ showName: true }))).toBe(true);
  });
});

describe('a pinned preview of a book page saved with the map', () => {
  const saved = {
    p1: { anchorId: 'p1', kind: 'book-page', left: 10, top: 20, width: 300, height: 420 },
    p2: { anchorId: 'p2', notePath: 'Places/Inn.md', left: 1, top: 2, width: 3, height: 4 },
  };

  it('is read back as one, beside the notes saved before', () => {
    expect(readPinnedPagePreviews(saved)).toEqual([saved.p1]);
    expect(readPinnedNotePreviews(saved)).toEqual([saved.p2]);
  });

  it('is passed over where a preview names a note, as an older Atlas reads it, and what is no layout is none', () => {
    expect(readPinnedPagePreviews({ x: { ...saved.p1, notePath: '' }, y: { ...saved.p1, width: 'wide' } })).toEqual([]);
  });

  it('keeps an optional boolean stashed flag and rejects non-boolean stashed values', () => {
    const stashed = { ...saved.p1, stashed: true };
    expect(readPinnedPagePreviews({ p1: stashed, bad: { ...saved.p1, anchorId: 'bad', stashed: 'yes' } })).toEqual([stashed]);
  });
});
