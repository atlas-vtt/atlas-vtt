import { describe, expect, it } from 'vitest';
import type { Asset } from '../../../src/app/services/AssetService';
import { belongingsOf, trashedOnDelete } from '../../../src/app/services/assetBelongings';
import { madeForLook } from '../../../src/app/services/assetImageFiles';
import { lookWith, panelValueOf, withShownBackground } from '../../../src/app/ringPanel/ringPanelModel';
import { placedPanelValue } from '../../../src/app/ringPanel/placedLook';
import { cardRing } from '../../../src/app/ringPanel/cardFrame';
import { previewFromEdit } from '../../../src/app/packages/components/asset-manager/token-creator/previewItems';
import { cardVellumChoice } from '../../../src/app/ringPanel/vellum/cardVellum';
import { vellumAsked, type LiveVellumToken } from '../../../src/app/ringPanel/vellum/liveVellum';
import { vellumFrame } from '../../../src/app/ringPanel/vellum/vellumFrame';
import { noVellumOf } from '../../../src/app/ringPanel/vellum/vellumArt';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { isAutoVellum, VELLUM_HUES, VELLUM_TO_MAKE, vellumDye, vellumHue, vellumOf, vellumTint, vellumToMake } from '../../../src/app/tokenLooks/lookVellum';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import { readTokenLook } from '../../../src/app/tokenLooks/readLook';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import type { ShownLook, ShownRing } from '../../../src/app/tokenLooks/shownLook';

const shown = (look: TokenLook | undefined, showRing = true): ShownLook => resolveShownLook({ look, showRing }, null, IRON_RING_ID, shownBuiltInRing);
/** A dark figure in the middle of a 64 px picture, and a picture opaque all over. */
const maskOf = (alphaAt: (x: number, y: number) => number) => ({ width: 64, height: 64, alpha: Uint8Array.from({ length: 64 * 64 }, (_, index) => alphaAt(index % 64, Math.floor(index / 64))) });
const figureMask = maskOf((x, y) => (Math.hypot((x - 32) / 12, (y - 32) / 17) <= 1 ? 255 : 0));
const opaqueMask = maskOf(() => 255);
const VELLUM = { picture: 'atlas-vtt/assets/look-Imp_vellum_1798063169469_e0gair.webp', vellum: true as const };

describe('vellum as a look stores it', () => {
  it('is a picture every reader draws, the vellum it is beside it', () => {
    expect(readTokenLook({ background: VELLUM })).toEqual({ background: VELLUM });
    expect(shown({ background: VELLUM }).background).toEqual({ kind: 'picture', picture: { kind: 'vault', path: VELLUM.picture } });
    // A vellum a newer Atlas stores in a way this one cannot read is still drawn as the picture it is.
    const newer = { background: { picture: VELLUM.picture, vellum: { gold: 0.4 } } };
    expect(shown(readTokenLook(newer)).background).toEqual({ kind: 'picture', picture: { kind: 'vault', path: VELLUM.picture } });
    expect(vellumOf(readTokenLook(newer)?.background)).toBeNull();
  });

  it('tells the art\'s own colour, a colour of its own, and none for a picture or a plain colour', () => {
    expect(vellumOf(VELLUM)).toBe(true);
    expect(vellumOf({ picture: VELLUM.picture, vellum: '#9a7896' })).toBe('#9a7896');
    expect(vellumOf({ picture: VELLUM.picture })).toBeNull();
    expect(vellumOf({ colour: '#9a7896' })).toBeNull();
    expect(vellumOf(null)).toBeNull();
  });

  it('leans toward a quiet colour less than toward the art\'s own, and toward a grey not at all', () => {
    expect(vellumTint('#ff0000')).toBe(1);
    expect(vellumTint('#8a96a0')).toBeLessThan(vellumTint('#c4a064'));
    expect(vellumTint('#808080')).toBe(0.35);
  });

  it('takes a colour the GM picked as it is, dark ones and greys too, and leans toward one of the four hues', () => {
    expect(vellumDye('#000000')).toEqual({ rgb: [0, 0, 0] });
    expect(vellumDye('#1b2a49')).toEqual({ rgb: [27 / 255, 42 / 255, 73 / 255] });
    for (const { colour } of VELLUM_HUES) expect(vellumDye(colour.toUpperCase())).toEqual({ hue: vellumHue(colour), tint: vellumTint(colour) });
  });

  it('follows a colour\'s hue, and a grey none', () => {
    expect(vellumHue('#ff0000')).toBeCloseTo(0, 5);
    expect(vellumHue('#0000ff')).toBeCloseTo(2 / 3, 5);
    expect(vellumHue('#808080')).toBeNull();
    expect(vellumHue('#7f8182')).toBeNull();
  });

  it('that came by itself is drawn only while the token wears a ring; one chosen stays without', () => {
    const auto = { ...VELLUM, auto: true as const };
    expect(isAutoVellum(auto)).toBe(true);
    expect(shown({ background: auto }).background).not.toBeNull();
    expect(shown({ ring: null, background: auto }).background).toBeNull();
    expect(shown({ ring: null, background: VELLUM }).background).not.toBeNull();
  });
});

describe('the panel\'s vellum', () => {
  it('is a vellum still to be made, and None is none, stored', () => {
    expect(lookWith(undefined, { vellum: true })).toEqual({ background: { picture: VELLUM_TO_MAKE, vellum: true } });
    expect(lookWith({ background: VELLUM }, { vellum: '#8fa07e' })).toEqual({ background: { picture: VELLUM_TO_MAKE, vellum: '#8fa07e' } });
    expect(lookWith({ background: VELLUM }, { background: null })).toEqual({ background: null });
  });

  it('is offered while the art is read, and refused with why once none of it shows in the opening', () => {
    const art = (cutsPaper: boolean, count = 1) => ({ tokens: Array.from({ length: count }, () => ({ source: { key: 'a', load: () => new Promise<never>(() => undefined) }, shown: () => shown({ ring: IRON_RING_ID }) })), cutsPaper });
    const read = (surface: 'see-through' | 'paper' | 'opaque') => ({
      surface, moving: false, art: new Blob(), cutOutUrl: null,
      masks: { size: { width: 64, height: 64 }, alpha: surface === 'see-through' ? figureMask : opaqueMask, cut: surface === 'paper' ? figureMask : null },
    });
    expect(noVellumOf([undefined], art(true))).toBeNull();
    expect(noVellumOf([read('see-through')], art(false))).toBeNull();
    expect(noVellumOf([read('paper')], art(true))).toBeNull();
    expect(noVellumOf([read('paper')], art(false))).toBe('Only see-through art shows a background here');
    expect(noVellumOf([read('opaque')], art(true))).toBe('The art fills the opening: nothing behind it shows');
    expect(noVellumOf([read('opaque'), read('see-through')], art(true, 2))).toBeNull();
    expect(noVellumOf([], undefined)).toBe('Only see-through art shows a background here');
  });

  it('is refused for art that cannot be read, once it turns out so', () => {
    const art = { tokens: [{ source: { key: 'https://example.com/goblin.png', load: () => Promise.reject(new Error('not in the vault')) }, shown: () => shown({ ring: IRON_RING_ID }) }], cutsPaper: false };
    expect(noVellumOf([null], art)).toBe('Only see-through art shows a background here');
  });
});

const IRON = shownBuiltInRing(IRON_RING_ID)!;

describe('vellum that comes by itself on a card', () => {
  it('comes with a ring on a new card, nothing chosen', () => {
    expect(cardVellumChoice({}, IRON)).toEqual({ vellum: true, auto: true });
    expect(cardVellumChoice({}, null)).toBeNull();
  });

  it('comes to an edited token only where the edit put its ring on, never to one only opened', () => {
    expect(cardVellumChoice({ hadVellumRing: true }, IRON)).toBeNull();
    expect(cardVellumChoice({ hadVellumRing: false }, IRON)).toEqual({ vellum: true, auto: true });
  });

  it('never where None was chosen, ring or not', () => {
    expect(cardVellumChoice({ look: { background: null } }, IRON)).toBeNull();
    expect(cardVellumChoice({ look: { background: null }, hadVellumRing: false }, IRON)).toBeNull();
  });

  it('goes with the ring and comes back with it; a vellum chosen by hand stays', () => {
    const auto = { look: { background: { ...VELLUM, auto: true as const } } };
    expect(cardVellumChoice(auto, null)).toBeNull();
    expect(cardVellumChoice(auto, IRON)).toEqual({ vellum: true, auto: true });
    expect(cardVellumChoice({ look: { background: vellumToMake('#c4a064') } }, null)).toEqual({ vellum: '#c4a064', auto: false });
  });
});

const ownRing = (opening: ShownRing['opening'], span = 1.4): ShownRing => ({
  ...shownBuiltInRing(IRON_RING_ID)!, id: 'own', builtIn: false, opening, span,
});

/** A token of the vault's art as a host's change makes it. */
const live = (token: Pick<LiveVellumToken, 'before' | 'after' | 'background'>): LiveVellumToken => ({ name: 'Orc', artPath: 'orc.png', ...token });

describe('a change where the art cannot change (map, statblock)', () => {
  const iron = shown({ ring: IRON_RING_ID });
  const none = shown({ ring: null });
  it('brings vellum by itself with a ring put on a token that had none and chose no background', () => {
    expect(vellumAsked(live({ before: none, after: iron, background: undefined }))).toEqual({ vellum: true, auto: true });
  });

  it('never where None was chosen, nor to a token only given another built-in ring', () => {
    expect(vellumAsked(live({ before: none, after: iron, background: null }))).toBeNull();
    expect(vellumAsked(live({ before: iron, after: shown({ ring: 'atlas:oak' }), background: VELLUM }))).toBeNull();
    expect(vellumAsked(live({ before: iron, after: none, background: VELLUM }))).toBeNull();
  });

  it('makes a vellum anew for an opening of another size, as it was: chosen or come by itself', () => {
    const own = { ...iron, ring: ownRing({ x: 0, y: -0.1, radius: 0.6 }) };
    expect(vellumAsked(live({ before: iron, after: own, background: { ...VELLUM, auto: true } }))).toEqual({ vellum: true, auto: true });
    expect(vellumAsked(live({ before: iron, after: own, background: { picture: 'x', vellum: '#9a7896' } }))).toEqual({ vellum: '#9a7896', auto: false });
  });

  it('makes the vellum chosen, in its colour', () => {
    expect(vellumAsked(live({ before: iron, after: iron, background: vellumToMake('#7f93a3') }))).toEqual({ vellum: '#7f93a3', auto: false });
  });
});

describe('a ring that brings a background of its own', () => {
  const bringing = { ...IRON, id: 'leaf', builtIn: false, background: { kind: 'vault' as const, path: 'atlas-vtt/rings/leaf-back.webp' } };
  const auto = { ...VELLUM, auto: true as const };
  const wearing = (background?: TokenLook['background']): ShownLook =>
    resolveShownLook({ look: { ring: 'leaf', ...(background !== undefined && { background }) } }, null, IRON_RING_ID, () => bringing);

  it('gets no vellum by itself, on a card, a token on the map or one a plugin makes', () => {
    expect(cardVellumChoice({}, bringing)).toBeNull();
    expect(vellumAsked(live({ before: shown({ ring: null }), after: wearing(), background: undefined }))).toBeNull();
    expect(vellumAsked(live({ before: shown({ ring: IRON_RING_ID }), after: wearing(auto), background: auto }))).toBeNull();
  });

  it('gives way in turn to vellum by itself where the token changes to a ring that brings none', () => {
    const defaults = { defaultRing: IRON_RING_ID, ringOf: (id: string) => (id === 'leaf' ? bringing : shownBuiltInRing(id)) };
    const opened = previewFromEdit({ id: 'imp', name: 'Imp', imageUrl: 'app://imp', tags: [], look: { ring: 'leaf' } }, (card) => cardRing(card, defaults));
    expect(cardVellumChoice({ ...opened, look: { ring: IRON_RING_ID } }, IRON)).toEqual({ vellum: true, auto: true });
    expect(vellumAsked(live({ before: wearing(), after: shown({ ring: IRON_RING_ID }), background: undefined }))).toEqual({ vellum: true, auto: true });
    // One opened in a ring that takes vellum and has none stays as it is
    const plain = previewFromEdit({ id: 'orc', name: 'Orc', imageUrl: 'app://orc', tags: [], look: { ring: IRON_RING_ID } }, (card) => cardRing(card, defaults));
    expect(cardVellumChoice({ ...plain, look: { ring: 'atlas:oak' } }, IRON)).toBeNull();
  });

  it('shows it over vellum that came with the ring before, and under one chosen by hand', () => {
    expect(wearing(auto).background).toEqual({ kind: 'picture', picture: bringing.background });
    expect(wearing(VELLUM).background).toEqual({ kind: 'picture', picture: { kind: 'vault', path: VELLUM.picture } });
    expect(placedPanelValue(wearing(auto), auto).background).toEqual({ picture: bringing.background.path });
    // The panel marks a picture, as the token shows one, and not None.
    expect(withShownBackground(panelValueOf({ ring: 'leaf', background: auto }, true), bringing).background).toEqual({ picture: bringing.background.path });
    expect(withShownBackground(panelValueOf({ ring: 'leaf' }, true), bringing).background).toEqual({ picture: bringing.background.path });
    expect(withShownBackground(panelValueOf({ ring: 'leaf', background: null }, true), bringing).background).toBeNull();
    expect(cardVellumChoice({ look: { background: vellumToMake('#c4a064') } }, bringing)).toEqual({ vellum: '#c4a064', auto: false });
  });
});

describe('where vellum lies and the art on it', () => {
  it('fills a built-in ring\'s disc, the art centred on it, square', () => {
    const frame = vellumFrame(shown({ ring: IRON_RING_ID, art: { picture: 'a.webp', scale: 1, x: 0, y: 0 } }), { width: 400, height: 400 })!;
    expect(frame.aspect).toBe(1);
    expect(frame.placement.centerX).toBeCloseTo(0.5, 4);
    expect(frame.placement.centerY).toBeCloseTo(0.5, 4);
    // Art one token wide over a disc 0.9 of it.
    expect(frame.placement.width).toBeCloseTo(1 / 0.9, 3);
  });

  it('follows the art where zoom and drag put it, so its shadows fall under it', () => {
    const moved = vellumFrame(shown({ ring: IRON_RING_ID, art: { picture: 'a.webp', scale: 1.5, x: 0.1, y: -0.2 } }), { width: 300, height: 600 })!;
    expect(moved.placement.centerX).toBeCloseTo(0.5 + 0.1 / 0.9, 3);
    expect(moved.placement.centerY).toBeCloseTo(0.5 - 0.2 / 0.9, 3);
    // A tall picture 1.5 tokens long is 0.75 wide.
    expect(moved.placement.width).toBeCloseTo(0.75 / 0.9, 3);
  });

  it('is as high as the box of a shaped ring is, and a disc of the whole token without a ring', () => {
    const shaped = { ...ownRing({ x: 0, y: 0, radius: 0.5 }, 1), aspect: 1.3, shape: { kind: 'vault' as const, path: 'shield.png' } };
    const frame = vellumFrame({ ...shown({ ring: IRON_RING_ID }), ring: shaped }, { width: 1, height: 1 })!;
    expect(frame.aspect).toBeCloseTo(1.3, 3);
    const bare = vellumFrame(shown({ ring: null, art: { picture: 'a.webp', scale: 1, x: 0, y: 0 } }), { width: 1, height: 1 })!;
    expect(bare.placement.width).toBeCloseTo(1, 3);
  });
});

describe('a vellum picture with its token', () => {
  it('travels as a shared picture Atlas made: bundles and copies carry it, a delete leaves it while anything still shows it', () => {
    const token = { id: 'token-1', type: 'token', name: 'Imp', imagePath: 'atlas-vtt/assets/Imp.webp', collection: 'Default', tags: [], look: { background: VELLUM } } as unknown as Asset;
    const files = belongingsOf(token);
    expect(files).toContainEqual({ path: VELLUM.picture, role: 'token-image', shared: true });
    expect(madeForLook(VELLUM.picture)).toBe(true);
    expect(trashedOnDelete(files, (path) => path === VELLUM.picture, new Set())).not.toContain(VELLUM.picture);
    expect(trashedOnDelete(files, () => false, new Set())).toContain(VELLUM.picture);
  });
});
