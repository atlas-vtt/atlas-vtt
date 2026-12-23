import { describe, expect, it } from 'vitest';
import { parseGmMessage, type AssetRef } from '../../../../src/app/online/protocol/index';

const ref = (mime: string, changes: Partial<AssetRef> = {}): AssetRef => ({ hash: 'a'.repeat(64), size: 10, mime, id: 'b'.repeat(64), ...changes });
const SCENE = 's1';
const VIEW = { world: { width: 4000, height: 3000 }, box: { x: 10, y: 20, columns: 100, rows: 50 }, openings: ref('image/png'), picture: ref('image/webp'), floors: [{ id: 'a'.repeat(24), width: 4000, height: 3000 }, { id: 'b'.repeat(24), width: 500.5, height: 300 }] };
const TOKEN = 'c'.repeat(24);
const FLOOR = { lights: [], tokens: [{ id: TOKEN, x: 1, y: 2, size: 1 }], held: [], seen: [{ id: TOKEN, art: ref('image/webp'), ring: '#aabbcc' }] };
const below = (changes: object): unknown => parseGmMessage({ t: 'below', scene: SCENE, view: { ...VIEW, ...changes } });

describe('what a GM tells of the floors below', () => {
  it('is read as it was sent, and none is none', () => {
    expect(below({})).toEqual({ t: 'below', scene: SCENE, view: VIEW });
    expect(parseGmMessage({ t: 'below', scene: SCENE, view: null })).toEqual({ t: 'below', scene: SCENE, view: null });
    const ground = { t: 'below-ground', scene: SCENE, floors: [{ walls: [{ p: [0, 0, 1, 1] }], zones: [], fog: null }] };
    expect(parseGmMessage(ground)).toEqual(ground);
    const sight = { t: 'below-sight', scene: SCENE, floors: [FLOOR] };
    expect(parseGmMessage(sight)).toEqual(sight);
  });

  it('is refused whole where a part of it cannot be drawn', () => {
    for (const changes of [
      { world: { width: 0, height: 10 } }, { box: { x: 2000, y: 0, columns: 100, rows: 1 } }, { box: { x: 0, y: 0, columns: 0, rows: 1 } }, { floors: [] }, { floors: [VIEW.floors[0], VIEW.floors[0], VIEW.floors[0]] }, { floors: [VIEW.world] }, { floors: [{ ...VIEW.world, id: 'lvl-hall' }] },
      { openings: ref('image/webp') }, { picture: ref('image/webp', { tiles: true }) }, { picture: ref('video/webm') },
    ]) expect(below(changes), JSON.stringify(changes)).toBeNull();
    for (const floor of [{ ...FLOOR, seen: [{ id: 'x', art: null, ring: null }] }, { ...FLOOR, seen: [{ id: TOKEN, art: null, ring: 'red' }] }, { ...FLOOR, tokens: [{ id: TOKEN }] }, { ...FLOOR, seen: undefined }]) {
      expect(parseGmMessage({ t: 'below-sight', scene: SCENE, floors: [floor] })).toBeNull();
    }
    expect(parseGmMessage({ t: 'below-ground', scene: SCENE, floors: [{ walls: [], zones: [] }] })).toBeNull();
  });

  it('leaves out what a floor has no words for: a name sent all the same is not read', () => {
    const read = parseGmMessage({ t: 'below-sight', scene: SCENE, floors: [{ ...FLOOR, name: 'The Secret Hall', seen: [{ ...FLOOR.seen[0], name: 'Lurker' }] }] });
    expect(JSON.stringify(read)).not.toMatch(/Secret|Lurker/);
  });
});
