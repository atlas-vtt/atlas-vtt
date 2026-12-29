import { describe, expect, it } from 'vitest';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { carriedLook, lookLibraryOf, resolveShownLook, wantedRing } from '../../../src/app/tokenLooks/resolveLook';
import type { ShownRing } from '../../../src/app/tokenLooks/shownLook';

const OWN: ShownRing = {
  id: 'ring_fire', builtIn: false, picture: { kind: 'vault', path: 'atlas-vtt/rings/ring_fire.webp' }, animation: null,
  opening: { x: 0, y: 0, radius: 0.6 }, aspect: 1, shape: null, span: 1.4, recolours: false, background: { kind: 'vault', path: 'atlas-vtt/rings/back.webp' },
};
const ringOf = (id: string): ShownRing | null => (id === OWN.id ? OWN : shownBuiltInRing(id));
const shown = (placed: object, library: object | null, defaultRing: string | null = 'atlas:iron') => resolveShownLook(placed, library, defaultRing, ringOf);

describe('the ring a token shows', () => {
  it('is the default ring for a token without any choice, old ones included', () => {
    expect(shown({}, null, 'atlas:oak').ring?.id).toBe('atlas:oak');
    expect(shown({ showRing: true }, { showRing: true }, 'atlas:wood').ring?.id).toBe('atlas:wood');
    expect(shown({}, {}, null).ring).toBeNull();
  });

  it('is none where a switch of a token from before looks is off, on the placed token or its library token', () => {
    expect(shown({ showRing: false }, { showRing: true }).ring).toBeNull();
    expect(shown({}, { showRing: false }).ring).toBeNull();
  });

  it('is the placed token\'s choice over its library token\'s', () => {
    expect(shown({ look: { ring: 'atlas:oak' } }, { look: { ring: null }, showRing: false }).ring?.id).toBe('atlas:oak');
    expect(shown({ look: { ring: null } }, { look: { ring: 'atlas:oak' } }).ring).toBeNull();
    expect(shown({ look: { colour: '#112233' } }, { look: { ring: 'ring_fire' } }).ring).toBe(OWN);
  });

  it('is the one its library token\'s look names, over the switch placing copied from that token for older versions', () => {
    expect(shown({ showRing: false }, { look: { ring: 'atlas:oak' }, showRing: true }).ring?.id).toBe('atlas:oak');
    expect(shown({ showRing: true }, { look: { ring: null }, showRing: false }).ring).toBeNull();
    expect(shown({ showRing: false }, { look: { colour: '#aa0000' } }, 'atlas:oak').ring?.id).toBe('atlas:oak');
    expect(shown({ showRing: false }, { look: { colour: '#aa0000' }, showRing: false }).ring).toBeNull();
  });

  it('is the default ring where the one chosen is missing, and iron where that is missing too', () => {
    expect(shown({ look: { ring: 'ring_gone' } }, null, 'atlas:oak').ring?.id).toBe('atlas:oak');
    expect(shown({ look: { ring: 'ring_gone' } }, null, 'ring_also_gone').ring?.id).toBe('atlas:iron');
    expect(wantedRing({ look: { ring: 'ring_gone' } }, null, 'atlas:oak')).toBe('ring_gone');
  });
});

describe('the rest of a token\'s look', () => {
  it('takes each field from the placed token where it changed it, else from its library token', () => {
    const look = shown(
      { look: { colour: '#aa0000', art: { picture: 'atlas-vtt/assets/whole.webp', scale: 9, x: 0.1, y: 0 } } },
      { look: { colour: '#00aa00', over: 'top', background: { colour: '#000000' } } },
    );
    expect(look).toMatchObject({
      colour: '#aa0000', over: { kind: 'arc', arc: { at: 0, width: 180 } }, background: { kind: 'colour', colour: '#000000' },
      art: { picture: { kind: 'vault', path: 'atlas-vtt/assets/whole.webp' }, scale: 3, x: 0.1, y: 0 },
    });
  });

  it('keeps a placed token\'s own "none" over what its library token has: no effects, the art inside its ring', () => {
    const library = { look: { over: 'top' as const, effects: [{ picture: 'atlas-vtt/assets/fire.webp', span: 1.5, at: 'behind' as const }] } };
    expect(shown({}, library)).toMatchObject({ over: { kind: 'arc', arc: { at: 0, width: 180 } }, effects: [{ span: 1.5 }] });
    expect(shown({ look: { over: null, effects: [] } }, library)).toMatchObject({ over: null, effects: [] });
  });

  it('colours by the placed token\'s live colour first; white is no colour', () => {
    expect(shown({ ringColor: '#123456', look: { colour: '#aa0000' } }, null).colour).toBe('#123456');
    expect(shown({ ringColor: '#FFFFFF' }, { look: { colour: '#ffffff' } }).colour).toBeNull();
    expect(shown({ ringColor: '#ffffff' }, { look: { colour: '#aa0000' } }).colour).toBe('#aa0000');
  });

  it('lays the ring\'s background behind the art unless the token names its own or none', () => {
    expect(shown({}, { look: { ring: 'ring_fire' } }).background).toEqual({ kind: 'picture', picture: OWN.background });
    expect(shown({ look: { background: null } }, { look: { ring: 'ring_fire' } }).background).toBeNull();
  });

  it('draws at most four effects, those behind first', () => {
    const effect = (at: 'behind' | 'front', n: number) => ({ picture: `e${n}.webp`, span: 0.1, at });
    const { effects } = shown({ look: { effects: [effect('front', 1), effect('behind', 2), effect('front', 3), effect('behind', 4), effect('behind', 5)] } }, null);
    expect(effects.map(({ picture, at, span }) => [picture, at, span])).toEqual([
      [{ kind: 'vault', path: 'e2.webp' }, 'behind', 0.5], [{ kind: 'vault', path: 'e4.webp' }, 'behind', 0.5],
      [{ kind: 'vault', path: 'e1.webp' }, 'front', 0.5], [{ kind: 'vault', path: 'e3.webp' }, 'front', 0.5],
    ]);
  });
});

describe('the look a token takes along without its library token', () => {
  it('is the library token\'s look under what was changed on it, its switch kept true to it', () => {
    expect(carriedLook({ look: { colour: '#aa0000' } }, { look: { ring: 'ring_fire', colour: '#00aa00' } })).toEqual({ look: { ring: 'ring_fire', colour: '#aa0000' }, showRing: true });
    expect(carriedLook({ look: { ring: null } }, { look: { ring: 'ring_fire' } })).toEqual({ look: { ring: null }, showRing: false });
    expect(carriedLook({}, { look: { colour: '#00aa00' } })).toEqual({ look: { colour: '#00aa00' } });
  });

  it('is only the switch where the library token has no look, and that only where a ring was switched', () => {
    expect(carriedLook({ look: { colour: '#aa0000' } }, { showRing: false })).toEqual({ showRing: false });
    expect(carriedLook({}, { showRing: false })).toEqual({ showRing: false });
    expect(carriedLook({}, { showRing: true })).toEqual({});
    expect(carriedLook({}, null)).toEqual({});
  });

  it('shows without its library token what it showed with it', () => {
    const cases: Array<[object, object | null]> = [
      [{ showRing: false }, { look: { ring: 'ring_fire', colour: '#aa0000' } }],
      [{}, { showRing: false }],
      [{ showRing: false }, { look: { colour: '#aa0000' } }],
      [{ look: { ring: null } }, { look: { ring: 'ring_fire', background: { colour: '#000000' } } }],
      [{ look: { over: 'top' } }, { look: { ring: 'atlas:oak', art: { picture: 'a.webp', scale: 2, x: 0, y: 0 } } }],
    ];
    for (const [placed, library] of cases) {
      expect(shown({ ...placed, ...carriedLook(placed, library) }, null)).toEqual(shown(placed, library));
    }
  });
});

describe('the library token a placed one takes its look from', () => {
  const tokens = new Map([['orc', { id: 'orc' }], ['orc-chief', { id: 'orc-chief' }]]);
  const byArt = new Map([['orc.webp', tokens.get('orc')!]]);
  const libraryOf = (token: { assetId?: string; imagePath: string }) => lookLibraryOf(token, (id) => tokens.get(id), (path) => byArt.get(path));

  it('is the one it names, else, for a token placed before tokens named theirs, the first that shows its art', () => {
    expect(libraryOf({ assetId: 'orc-chief', imagePath: 'orc.webp' })?.id).toBe('orc-chief');
    expect(libraryOf({ imagePath: 'orc.webp' })?.id).toBe('orc');
  });

  it('is none where the one it names is gone: another token with the same art is another variant', () => {
    expect(libraryOf({ assetId: 'orc-deleted', imagePath: 'orc.webp' })).toBeNull();
  });
});
