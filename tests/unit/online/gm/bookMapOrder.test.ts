import { describe, expect, it } from 'vitest';
import { PLAIN_FOG_LOOK } from '../../../../src/app/fog/fogLook';
import { fogCoverage, type FogCoverage } from '../../../../src/app/fog/fogCoverage';
import type { MapAnnotations } from '../../../../src/app/online/gm/book/bookAnnotations.ts';
import type { WorldMapLevel, WorldMapTree } from '../../../../src/app/online/gm/book/worldMapGate.ts';
import { worldMapOf, type WorldMapFile } from '../../../../src/app/online/gm/book/worldMapLevels.ts';
import { WorldMapSigns } from '../../../../src/app/online/gm/book/worldMapSigns.ts';
import type { WorldMapVeil } from '../../../../src/app/online/gm/book/worldMapVeil.ts';
import { MAX_BOOK_MAPS, MAX_FOG_OPERATIONS, parseWorldMap } from '../../../../src/app/online/protocol/index.ts';
import type { FloorAccess } from '../../../../src/app/services/playersFloors';

const IMAGE = { image: { hash: 'a'.repeat(64), size: 10, mime: 'image/png' as const, id: 'e'.repeat(64) }, width: 1000, height: 1000 };
const KEYS = ['world', 'sea', 'castle', 'castle#1', 'castle#2'];
const IDS = new Map(KEYS.map((key, index) => [key, String(index + 1).repeat(24)]));
const id = (key: string): string => IDS.get(key)!;

const level = (key: string, more: Partial<WorldMapLevel> = {}): WorldMapLevel => ({ key, title: key, image: key, stretch: { x: 1, y: 1 }, entrances: [], ...more });
const floor = (index: number, access: FloorAccess = 'open'): Pick<WorldMapLevel, 'floor'> => ({ floor: { scene: 'castle', index, access } });
const covering = (width: number): FogCoverage => fogCoverage({ a: { id: 'a', kind: 'fog', timestamp: 1, isErasing: false, type: 'rectangle', x: 0, y: 0, width, height: 1000 } });
const fogged = (width: number): WorldMapVeil => ({ fog: [{ type: 'rectangle', erase: false, x: 0, y: 0, width, height: 1000 }], covered: covering(width), look: PLAIN_FOG_LOOK, placement: {} });
/** A lit map of which Ana remembers the left half and nobody else anything. */
const REMEMBERED: WorldMapVeil = {
  fog: [], covered: fogCoverage({}), look: PLAIN_FOG_LOOK, placement: {},
  memory: { memories: { own: new Map([['ana', { mask: 'm', remembered: { width: 2, height: 1, alpha: new Uint8Array([255, 0]) } }]]) } },
};

const sent = (tree: WorldMapTree, viewer = 'ana'): WorldMapFile => {
  const file = worldMapOf(tree, IDS, { image: () => IMAGE, veils: { viewer, art: () => ({ memory: null }) } });
  if (file == null) throw new Error('no world map');
  // What the page reads of it is what was sent.
  const { entrances, ...map } = file.map;
  expect(parseWorldMap(JSON.parse(JSON.stringify(file.map)))).toEqual({ ...map, ...(entrances !== undefined && entrances.length > 0 && { entrances }) });
  return file;
};

describe('a scene\'s floors on the players\' Map screen', () => {
  const tree = (floors: readonly WorldMapLevel[]): WorldMapTree => ({ root: 'world', levels: [level('world', { entrances: [{ x: 500, y: 500, to: 'castle' }] }), ...floors] });

  it('lie beside each other from the lowest up, those offered and the one a pin opens', () => {
    const { map } = sent(tree([level('castle', floor(1, 'explored')), level('castle#2', floor(2)), level('castle#1', floor(0))]));
    expect(map.floors).toEqual([[id('castle#1'), id('castle'), id('castle#2')]]);
    expect(map.worlds).toBeUndefined();
  });

  it('leave out, without a word, a floor not offered and one that shows this player nothing', () => {
    const { map } = sent(tree([level('castle', floor(0)), level('castle#1', { ...floor(1), veil: fogged(1000) }), level('castle#2', floor(2, 'explored'))]));
    expect(map.maps?.map((nested) => nested.id)).toEqual([id('castle')]);
    expect(map.floors).toBeUndefined();
    const partly = sent(tree([level('castle', floor(0)), level('castle#1', { ...floor(1), veil: fogged(400) })]));
    expect(partly.map.floors).toEqual([[id('castle'), id('castle#1')]]);
  });

  it('are each player\'s own: one is offered where that player remembers something of it', () => {
    const lit = tree([level('castle', floor(0)), level('castle#1', { ...floor(1, 'explored'), veil: REMEMBERED })]);
    expect(sent(lit, 'ana').map.floors).toHaveLength(1);
    expect(sent(lit, 'ben').map.floors).toBeUndefined();
    expect(JSON.stringify(sent(lit, 'ben').map)).not.toContain(id('castle#1'));
  });

  it('are asked for no image, and take none of the book\'s fog, where the floor is not this player\'s', () => {
    const fog = (operations: number): WorldMapVeil => ({ ...fogged(1000), fog: Array.from({ length: operations }, () => fogged(1000).fog![0]!) });
    const under = level('castle#2', { ...floor(2), veil: fog(2000) });
    const crowded: WorldMapTree = { root: 'world', levels: [
      level('world', { entrances: [{ x: 500, y: 500, to: 'castle' }] }),
      level('castle', { ...floor(0), entrances: [{ x: 500, y: 500, to: 'sea' }] }),
      level('castle#1', { ...floor(1, 'explored'), veil: REMEMBERED }), under,
      // As much fog as the book has room for once the hidden floor's took nothing.
      level('sea', { veil: { ...fogged(400), fog: Array.from({ length: MAX_FOG_OPERATIONS }, () => fogged(400).fog![0]!) } }),
    ] };
    const asked: string[] = [];
    const file = worldMapOf(crowded, IDS, { image: (path) => { asked.push(path); return IMAGE; }, veils: { viewer: 'ben', art: () => ({ memory: null }) } });
    expect(asked).not.toContain('castle#1');
    expect(file?.map.maps?.map((nested) => nested.id)).toEqual([id('castle'), id('sea')]);
    expect(file?.map.maps?.[1]?.veil?.fog).toHaveLength(MAX_FOG_OPERATIONS);
  });

  it('are asked for no image where the veil hides all of an open one from this player', () => {
    const asked: string[] = [];
    const opened = tree([level('castle', floor(0)), level('castle#1', { ...floor(1), veil: REMEMBERED })]);
    worldMapOf(opened, IDS, { image: (path) => { asked.push(path); return IMAGE; }, veils: { viewer: 'ben', art: () => ({ memory: null }) } });
    expect(asked).toEqual(['world', 'castle']);
  });

  it('are asked for no image once the book holds all the maps it may', () => {
    const keys = Array.from({ length: MAX_BOOK_MAPS }, (_, index) => `land-${index}`);
    const asked: string[] = [];
    const full: WorldMapTree = { root: 'world', levels: [
      // The castle's own pin leads to the last map the book has room for.
      level('world', { entrances: ['castle', ...keys.slice(2)].map((to) => ({ x: 500, y: 500, to })) }),
      ...keys.map((key) => level(key)), level('castle', { ...floor(0), entrances: [{ x: 500, y: 500, to: keys[1]! }] }), level('castle#1', floor(1)),
    ] };
    const ids = new Map(full.levels.map(({ key }, index) => [key, index.toString(16).padStart(24, '0')]));
    const file = worldMapOf(full, ids, { image: (path) => { asked.push(path); return IMAGE; } });
    expect(file?.map.maps).toHaveLength(MAX_BOOK_MAPS);
    expect(asked).not.toContain('castle#1');
  });
});

describe('a campaign\'s several world maps', () => {
  it('go in the GM\'s order beside the one an older page shows alone, each by its name', () => {
    const { map } = sent({ root: 'world', worlds: ['sea', 'world'], levels: [level('world'), level('sea')] });
    expect(map).toMatchObject({ id: id('world'), title: 'world', worlds: [id('sea'), id('world')], maps: [{ id: id('sea'), title: 'sea' }] });
  });
});

describe('the pins of a map of the book', () => {
  const pins = level('world', {
    entrances: [{ x: 100, y: 100, to: 'castle', name: 'The keep' }, { x: 200, y: 100, to: 'castle', name: 'Back door', shownName: 'Back door' }],
    locks: [{ x: 300, y: 100, icon: 'castle' }, { x: 900, y: 100, icon: 'castle', shownName: 'Sunken door' }],
    signs: [{ x: 400, y: 100, map: 'm', pin: 'p', link: 'Notes/Secret plan.md', icon: 'pin', shownName: 'Old well' }, { x: 500, y: 100, map: 'm', pin: 'q', link: 'Notes/Secret plan.md', icon: 'pin' }],
  });

  it('say their names only where the GM\'s map shows them, and closed ways nothing of what lies behind', () => {
    const file = sent({ root: 'world', levels: [pins, level('castle')] });
    expect(file.map.entrances?.map((entrance) => [entrance.title, entrance.name])).toEqual([['The keep', undefined], ['Back door', 'Back door']]);
    expect(file.map.locks).toEqual([{ x: 0.3, y: 0.1, icon: 'castle' }, { x: 0.9, y: 0.1, icon: 'castle', name: 'Sunken door' }]);
    const signed = new WorldMapSigns(() => 'c'.repeat(24)).of(file, new Map())!;
    expect(signed.map.signs?.map((sign) => sign.name)).toEqual(['Old well', undefined]);
    expect(JSON.stringify(signed.map)).not.toContain('Secret plan');
  });

  it('are left out under fog, closed ways too', () => {
    const file = sent({ root: 'world', levels: [{ ...pins, veil: fogged(800) }, level('castle')] });
    expect(file.map.locks).toEqual([{ x: 0.9, y: 0.1, icon: 'castle', name: 'Sunken door' }]);
  });

  it('bear no tick once found where the GM wants none, and are signed anew when that changes', () => {
    const signs = new WorldMapSigns(() => 'c'.repeat(24));
    const file = sent({ root: 'world', levels: [pins, level('castle')] });
    const found = new Map([['m\np', 'f'.repeat(24)]]);
    expect(signs.of(file, found, true)?.map.signs?.[0]).not.toHaveProperty('unmarked');
    expect(signs.of(file, found, false)?.map.signs?.[0]?.unmarked).toBe(true);
    expect(signs.of(file, found, true)?.map.signs?.[0]).not.toHaveProperty('unmarked');
  });
});

describe('the drawings on a map of the book', () => {
  const stroke = (id: string, x: number, more: object = {}): object => ({ id, kind: 'drawing', timestamp: 1, type: 'pen', points: [{ x, y: 100 }, { x: x + 20, y: 120 }], color: 0xff0000, width: 4, opacity: 1, ...more });
  const annotations = {
    drawings: { left: stroke('left', 100), right: stroke('right', 800), secret: stroke('secret', 120, { hidden: true }) },
    texts: { name: { id: 'name', kind: 'text', timestamp: 2, x: 200, y: 200, text: 'Here be olms', fontSize: 20, fontFamily: 'serif', color: 0x000000 } },
    placement: { stretch: { x: 1.2, y: 1 } },
  } as unknown as MapAnnotations;

  it('are what the table tells of them: none the GM hides, none under fog, and where they lie on the image', () => {
    const open = sent({ root: 'world', levels: [level('world', { annotations })] }).map.drawings;
    expect(open?.told.drawings.map((drawing) => drawing.points[0])).toEqual([100, 800]);
    expect(open?.told.texts.map((text) => text.text)).toEqual(['Here be olms']);
    expect(open?.stretch).toEqual({ x: 1.2, y: 1 });
    const under = sent({ root: 'world', levels: [level('world', { annotations, veil: fogged(500) })] }).map.drawings;
    expect(under?.told.drawings.map((drawing) => drawing.points[0])).toEqual([800]);
    expect(under?.told.texts).toEqual([]);
  });

  it('are told on a lit map only where this player remembers the ground, another player\'s drawing too', () => {
    const lit: WorldMapTree = { root: 'world', levels: [level('world', { annotations, veil: REMEMBERED })] };
    expect(sent(lit, 'ana').map.drawings?.told.drawings.map((drawing) => drawing.points[0])).toEqual([100]);
    expect(sent(lit, 'ben').map.drawings).toBeUndefined();
    const byAna = { ...annotations, drawings: { left: stroke('left', 100, { by: 'ana' }) }, texts: {} } as unknown as MapAnnotations;
    expect(sent({ root: 'world', levels: [level('world', { annotations: byAna, veil: REMEMBERED })] }, 'ben').map.drawings).toBeUndefined();
  });
});
