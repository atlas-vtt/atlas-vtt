import { describe, expect, it } from 'vitest';
import { drawPortrait, PORTRAIT_PROPERTIES, type PortraitLook, type PortraitFit } from '../../../src/app/tokenLooks/portraitLayout';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import type { LookedToken } from '../../../src/app/tokenLooks/resolveLook';
import type { PictureRef, ShownRing } from '../../../src/app/tokenLooks/shownLook';

const pictureUrl = (picture: PictureRef): string | null => (picture.kind === 'vault' ? `app://vault/${picture.path}` : `builtin:${picture.ringId}`);

/** A ring of the vault's own, `span` token diameters wide, its opening on the token's centre. */
const own = (extra: Partial<ShownRing> = {}): ShownRing => ({
  id: 'ring_sun', builtIn: false, picture: { kind: 'vault', path: 'atlas-vtt/rings/sun.webp' }, animation: null,
  opening: { x: 0, y: 0, radius: 0.75 }, aspect: 1, shape: null, span: 1.25, recolours: true, background: null, ...extra,
});

function look(token: LookedToken, rings: Record<string, ShownRing> = {}): PortraitLook {
  return { shown: resolveShownLook(token, null, IRON_RING_ID, (id) => rings[id] ?? shownBuiltInRing(id)), pictureUrl };
}

describe('a portrait of a token', () => {
  it('without a look adds nothing to the portrait Atlas always drew: the iron ring from the stylesheet, or none', () => {
    expect(drawPortrait(look({}), 'art.webp')).toEqual({ framed: true, classes: [], style: {}, ringColour: null, wholeArt: false, ghost: null, effects: [] });
    expect(drawPortrait(look({ ringColor: '#aa0000' }), 'art.webp')).toEqual({ framed: true, classes: [], style: {}, ringColour: '#aa0000', wholeArt: false, ghost: null, effects: [] });
    // White is no colour, as on the map
    expect(drawPortrait(look({ ringColor: '#ffffff' }), 'art.webp').ringColour).toBeNull();
    expect(drawPortrait(look({ showRing: false }), 'art.webp')).toEqual({ framed: false, classes: [], style: {}, ringColour: null, wholeArt: false, ghost: null, effects: [] });
  });

  it('wears iron by its address on a creator\'s card, which restyles at every step of a zoom', () => {
    expect(drawPortrait(look({}), 'art.webp', 'token', true).style['--atlas-look-ring-image']).toBe('url("builtin:atlas:iron")');
  });

  it('wears a built-in ring other than iron by its picture, dyed on a grey copy', () => {
    const oak = drawPortrait(look({ look: { ring: 'atlas:oak' }, ringColor: '#2563eb' }), 'art.webp');
    expect(oak.style).toEqual({ '--atlas-look-ring-image': 'url("builtin:atlas:oak")' });
    expect(oak.classes).toEqual(['atlas-token-portrait--grey-ring']);
    expect(oak.ringColour).toBe('#2563eb');
    expect(drawPortrait(look({ look: { ring: 'atlas:oak' } }), 'art.webp').classes).toEqual([]);
  });

  it('fits an own ring reaching past the square into the box, the art in its opening', () => {
    const drawing = drawPortrait(look({ look: { ring: 'ring_sun' } }, { ring_sun: own() }), 'art.webp');
    // The ring is the silhouette: it fills the box, as the stylesheet draws a ring anyway
    expect(drawing.style['--atlas-look-ring']).toBeUndefined();
    expect(drawing.style['--atlas-look-ring-image']).toBe('url("app://vault/atlas-vtt/rings/sun.webp")');
    // The art fills the opening (a little under the band), 1.25 × 0.75 × 1.04 of the token's diameter, in the middle
    const inset = (1 - 0.75 * 1.04) / 2 * 100;
    expect(drawing.style['--atlas-look-clip']).toBe(Array(4).fill(`${Math.round(inset * 10000) / 10000}%`).join(' '));
    expect(drawing.style['--atlas-look-art-x']).toBeUndefined();
  });

  it('keeps the whole of an uneven ring in the box, wings and crest, and cuts them off round only when close', () => {
    const winged = own({ id: 'ring_wings', aspect: 0.5, span: 2, opening: { x: 0, y: 0.2, radius: 0.4 } });
    const token = look({ look: { ring: 'ring_wings' } }, { ring_wings: winged });
    const whole = drawPortrait(token, 'art.webp');
    // Two diameters wide, one high, its opening on the token's centre: the box is the ring's width, the ring at mid height
    expect(whole.style['--atlas-look-ring']).toBe('20% 0% 30% 0%');
    expect(whole.classes).toEqual([]);
    const close = drawPortrait(token, 'art.webp', 'close');
    expect(close.classes).toEqual(['atlas-token-portrait--close']);
    // One and a half diameters around the token's centre: the crest stays, the wings reach past the sides
    expect(close.style['--atlas-look-ring']).toBe('3.3333% -16.6667% 30% -16.6667%');
    // A ring within the close span is drawn as a whole one
    expect(drawPortrait(look({ look: { ring: 'ring_sun' } }, { ring_sun: own() }), 'art.webp', 'close').classes).toEqual([]);
  });

  it('keeps the ring of a tile in the middle, whichever way the art comes over it and however far', () => {
    /** Where the ring's middle lies in the portrait, in percent, and how wide it is. */
    const ringOf = (at: number, scale: number): number[] => {
      const inset = drawPortrait(look({ look: { ring: 'ring_sun', over: { at, width: 90 }, art: { picture: 'wolf.webp', scale, x: 0.3, y: -0.2 } } }, { ring_sun: own() }), null, 'ring').style['--atlas-look-ring'] ?? '0% 0% 0% 0%';
      const [top, right, bottom, left] = inset.split(' ').map(parseFloat) as [number, number, number, number];
      return [(left + 100 - right) / 2, (top + 100 - bottom) / 2, 100 - left - right].map((value) => Math.round(value));
    };
    for (const at of [0, 90, 200, 315]) for (const scale of [1, 1.8, 3]) {
      const [x, y, width] = ringOf(at, scale);
      expect([x, y], `${at}°, ${scale}`).toEqual([50, 50]);
      expect(width).toBeGreaterThanOrEqual(71);
    }
    const classesAt = (scale: number): readonly string[] => drawPortrait(look({ look: { ring: 'ring_sun', over: 'top', art: { picture: 'wolf.webp', scale, x: 0, y: 0 } } }, { ring_sun: own() }), null, 'ring').classes;
    expect(classesAt(1.3)).not.toContain('atlas-token-portrait--faded');
    expect(classesAt(3)).toContain('atlas-token-portrait--faded');
  });

  it('never makes a token small for art that reaches far over its ring: a silhouette fades it out, a card shows it past its edge', () => {
    /** How wide the ring is in the portrait, in percent of it, and whether the portrait fades out at its edge. */
    const ringOf = (scale: number, fit: PortraitFit): [number, boolean] => {
      const { style, classes } = drawPortrait(look({ look: { over: { at: 40, width: 200 }, art: { picture: 'wolf.webp', scale, x: 0, y: scale / 8 } } }), null, fit);
      const [, right, , left] = (style['--atlas-look-ring'] ?? '0% 0% 0% 0%').split(' ').map(parseFloat) as [number, number, number, number];
      return [Math.round(100 - left - right), classes.includes('atlas-token-portrait--faded')];
    };
    // Up to the room a ring's tile has all of it is shown, as ever.
    expect(ringOf(1.1, 'silhouette')).toEqual([87, false]);
    for (const scale of [2, 3]) {
      expect(ringOf(scale, 'silhouette')).toEqual([71, true]);
      expect(ringOf(scale, 'card')).toEqual([100, false]);
    }
  });

  it('fits a custom ring on an asset card even when masked art reaches beyond it', () => {
    const token = look({
      look: { ring: 'ring_sun', art: { picture: 'art.webp', scale: 2, x: 0, y: 0 }, over: { mask: 'horns.webp' } },
    }, { ring_sun: own() });
    const card = drawPortrait(token, 'art.webp', 'card');
    expect(card.style['--atlas-look-ring']).toBeUndefined();
    expect(card.style['--atlas-look-over']).toBe('-30% -30% -30% -30%');
    expect(card.style['--atlas-look-over-mask']).toBe('url("app://vault/horns.webp")');
  });

  it('cuts its art and what lies behind it by the ring\'s shape where the opening is no circle', () => {
    const shield = own({ shape: { kind: 'vault', path: 'atlas-vtt/rings/shield-shape.webp' } });
    const drawing = drawPortrait(look({ look: { ring: 'ring_sun', background: { colour: '#112233' } } }, { ring_sun: shield }), 'art.webp');
    expect(drawing.style).toMatchObject({
      '--atlas-look-clip': '0% 0% 0% 0%', '--atlas-look-clip-radius': '0', '--atlas-look-clip-shape': 'url("app://vault/atlas-vtt/rings/shield-shape.webp")',
      '--atlas-look-back-paint': '#112233', '--atlas-look-back-clip': 'none', '--atlas-look-back-shape': 'url("app://vault/atlas-vtt/rings/shield-shape.webp")',
    });
  });

  it('cuts art that comes over the ring all the way round by the ring alone, with no ends to show', () => {
    const maskAt = (width: number): string | undefined => drawPortrait(look({ look: { ring: 'ring_sun', over: { at: 90, width } } }, { ring_sun: own() }), 'art.webp').style['--atlas-look-over-mask'];
    expect(maskAt(340)).toContain('conic-gradient');
    expect(maskAt(360)).toMatch(/^linear-gradient\(black, black\), radial-gradient\(/);
  });

  it('lays a background, a whole picture and the art over the ring as the map does', () => {
    const drawing = drawPortrait(look({
      look: { ring: 'ring_sun', background: { gradient: ['#000000', '#ffffff'] }, art: { picture: 'art/whole "1".webp', scale: 1.5, x: 0, y: -0.1 }, over: 'top' },
    }, { ring_sun: own() }), 'art.webp');
    expect(drawing.classes).toEqual(['atlas-token-portrait--backed', 'atlas-token-portrait--whole-art', 'atlas-token-portrait--over']);
    expect(drawing.style['--atlas-look-back-paint']).toBe('linear-gradient(#000000, #ffffff)');
    // Its quotes escaped, as a name in the vault may hold them
    expect(drawing.style['--atlas-look-art-image']).toBe('url("app://vault/art/whole \\"1\\".webp")');
    expect(drawing.style['--atlas-look-over-image']).toBe(drawing.style['--atlas-look-art-image']);
    expect(drawing.style['--atlas-look-art-fit']).toBe('contain');
    // Only the art's upper half comes over the ring, from its opening on: 1.5 high, its centre 0.1 above the token's
    const centre = `50% ${Math.round(((0.75 + 0.1) / 1.5) * 1000000) / 10000}%`;
    expect(drawing.style['--atlas-look-over-mask']).toContain(`conic-gradient(from -90deg at ${centre}, transparent, black 3deg 177deg, transparent 180deg)`);
    expect(drawing.style['--atlas-look-over-mask']).toMatch(new RegExp(`radial-gradient\\([\\d.]+% [\\d.]+% at ${centre}, transparent [\\d.]+%, black\\)$`));
    // The art is 1.5 wide, the opening less: it reaches past the clip, which cuts it
    expect(Number.parseFloat(drawing.style['--atlas-look-art-x']!)).toBeLessThan(0);
  });

  it('draws the token\'s own art over a ring where the look has no whole picture, and a ring that keeps its colours undyed', () => {
    const drawing = drawPortrait(look({ look: { ring: 'ring_sun', over: 'top' }, ringColor: '#aa0000' }, { ring_sun: own({ recolours: false }) }), 'tokens/elf.webp');
    expect(drawing.style['--atlas-look-over-image']).toBe('url("tokens/elf.webp")');
    expect(drawing.style['--atlas-look-over-size']).toBe('cover');
    expect(drawing.ringColour).toBeNull();
    expect(drawing.classes).not.toContain('atlas-token-portrait--grey-ring');
  });

  it('lays no art over the ring while its painted mask is not there, as the map draws none', () => {
    const masked = { shown: look({ look: { ring: 'ring_sun', over: { mask: 'masks/wings.webp' } } }, { ring_sun: own() }).shown, pictureUrl: (picture: PictureRef) => (picture.kind === 'vault' && picture.path.startsWith('masks/') ? null : pictureUrl(picture)) };
    const drawing = drawPortrait(masked, 'photo.webp');
    expect(drawing.style['--atlas-look-over-image']).toBeUndefined();
    expect(drawing.classes).not.toContain('atlas-token-portrait--over');
    // Once there, it is laid over the ring.
    expect(drawPortrait(look({ look: { ring: 'ring_sun', over: { mask: 'masks/wings.webp' } } }, { ring_sun: own() }), 'photo.webp').style['--atlas-look-over-mask']).toBe('url("app://vault/masks/wings.webp")');
  });

  it('names every property it sets among those a portrait lets go of', () => {
    const drawings = [
      drawPortrait(look({ look: { ring: 'ring_sun', background: { picture: 'bg.webp' }, art: { picture: 'w.webp', scale: 2, x: 0.1, y: 0 }, over: { mask: 'm.webp' } } }, { ring_sun: own({ shape: { kind: 'vault', path: 's.webp' } }) }), 'a.webp'),
      drawPortrait(look({ look: { ring: null, background: { colour: '#000000' } } }), 'a.webp', 'close'),
    ];
    for (const { style } of drawings) for (const name of Object.keys(style)) expect(PORTRAIT_PROPERTIES).toContain(name);
  });
});
