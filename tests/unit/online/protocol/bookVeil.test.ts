import { describe, expect, it } from 'vitest';
import { parseGmMessage, parsePlayerMessage, type BookMapVeil, type BookWorldMap, type PlayerBook } from '../../../../src/app/online/protocol/index.ts';

const ART = { hash: 'a'.repeat(64), size: 10, mime: 'image/webp', id: 'e'.repeat(64) };
const MEMORY = { hash: 'b'.repeat(64), size: 20, mime: 'image/png', id: 'f'.repeat(64) };
const WORLD = '0'.repeat(24);
const TOWN = '1'.repeat(24);
const VEIL: BookMapVeil = {
  fog: [{ type: 'rectangle', erase: false, x: 0, y: 0, width: 600, height: 400 }, { type: 'brush', erase: true, points: [10, 10, 40, 40], radius: 12 }],
  edge: { style: 'crackle', width: 15 },
  look: { picture: ART, tile: { width: 256, height: 256 } },
  memory: { mask: MEMORY, explored: '#ffeedd', unexplored: '#101820' },
  stretch: { x: 1.2, y: 1, rotation: 2 },
  fit: { scale: 2, offset: { x: 70, y: 0 } },
};
const TOWN_MAP = { id: TOWN, title: 'Lowmoor', image: ART, width: 800, height: 600, entrances: [{ x: 0, y: 1, to: WORLD, title: 'The Wide World' }] };
const MAP: BookWorldMap = { image: ART, width: 4000, height: 3000, id: WORLD, entrances: [{ x: 0.5, y: 0.25, to: TOWN, title: 'Lowmoor' }], maps: [{ ...TOWN_MAP, veil: VEIL }], veil: { fog: null } };
const worldMapOf = (worldMap: unknown): BookWorldMap | null | undefined => {
  const read = parseGmMessage({ t: 'book', book: { character: null, worldMap, items: [], notes: [], pins: [], quests: [], purse: [] } });
  return read?.t === 'book' ? (read.book as PlayerBook).worldMap : undefined;
};

describe('a map\'s veil', () => {
  it('is read whole: its fog in its scene\'s world, the GM\'s edge and picture, the party\'s memory and where the image lies; fog that cannot be read covers all', () => {
    expect(worldMapOf(MAP)).toEqual(MAP);
    expect(parseGmMessage({ t: 'book-map', worldMap: MAP })).toEqual({ t: 'book-map', worldMap: MAP });
    // Plain fog, a lit map the party remembers nothing of, and an image drawn as it is name nothing more.
    const bare = { ...MAP, veil: { fog: [], memory: {} } };
    expect(worldMapOf(bare)).toEqual(bare);
    // A lit map players see all of, by its ambient light and that light's colour.
    const lit = { ...MAP, veil: { fog: [], light: { ambient: 0.1, colour: '#ffeedd' } } };
    expect(worldMapOf(lit)).toEqual(lit);
    // With its light zones, each in its own light and colour, and how far a darker one reaches past its outline.
    const zoned = { ...MAP, veil: { fog: [], light: { ambient: 0.8, zones: [{ polygon: [0, 0, 400, 0, 400, 400], ambient: 0 }, { polygon: [10, 10, 20, 10, 20, 20], ambient: 1, colour: '#ff8800' }], zoneEdge: 35 } } };
    expect(worldMapOf(zoned)).toEqual(zoned);
  });

  it('that cannot be read takes its map away, never leaving the map bare', () => {
    const broken: unknown[] = [
      { ...VEIL, fog: undefined },
      { ...VEIL, fog: [{ type: 'circle', erase: false }] },
      { ...VEIL, edge: { style: 'blur', width: 15 } },
      { ...VEIL, look: { picture: { ...ART, tiles: true } } },
      { ...VEIL, memory: { mask: { ...MEMORY, mime: 'image/webp' } } },
      { ...VEIL, memory: { explored: 'white' } },
      // Seen all of by its light and remembered at once, it would be drawn neither way.
      { ...VEIL, light: { ambient: 0.2 } },
      { fog: [], light: { ambient: 2 } },
      { fog: [], light: { ambient: 0.5, colour: 'white' } },
      { fog: [], light: { ambient: 0.5, zones: [{ polygon: [0, 0, 400, 0, 400, 400], ambient: 0, colour: 'black' }] } },
      { fog: [], light: { ambient: 0.5, zones: [{ polygon: [0, 0, 400], ambient: 0 }] } },
      // Fewer than three corners: no area Atlas reads as a zone.
      { fog: [], light: { ambient: 0.5, zones: [{ polygon: [0, 0, 400, 0], ambient: 0 }] } },
      { fog: [], light: { ambient: 0.5, zones: [{ polygon: [], ambient: 0 }] } },
      { fog: [], light: { ambient: 0.5, zones: Array.from({ length: 65 }, () => ({ polygon: [0, 0, 400, 0, 400, 400], ambient: 0 })) } },
      { fog: [], light: { ambient: 0.5, zones: [], zoneEdge: -1 } },
      { ...VEIL, stretch: { x: 3, y: 1 } },
      { ...VEIL, fit: { scale: 0, offset: { x: 0, y: 0 } } },
      'fogged',
    ];
    for (const veil of broken) {
      // A map it leads into is left out, with the way into it.
      expect(worldMapOf({ ...MAP, maps: [{ ...TOWN_MAP, veil }] })).toEqual({ image: ART, width: 4000, height: 3000, id: WORLD, veil: { fog: null } });
      // The world map itself is none.
      expect(worldMapOf({ ...MAP, veil })).toBeNull();
    }
  });

  it('goes only to a page that says it draws one, as it says it draws tile pyramids', () => {
    expect(parsePlayerMessage({ t: 'book-parts', tiles: true, fog: true })).toEqual({ t: 'book-parts', tiles: true, fog: true });
    expect(parsePlayerMessage({ t: 'book-parts', tiles: true })).toEqual({ t: 'book-parts', tiles: true });
    expect(parsePlayerMessage({ t: 'book-parts', fog: 'yes' })).toEqual({ t: 'book-parts' });
  });
});
