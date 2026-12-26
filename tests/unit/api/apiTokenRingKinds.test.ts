import { describe, expect, it } from 'vitest';
import { artInToken, ringCrop } from '../../../plugins/statblock-importer/src/scanJob/book/ringCrop';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { PictureCircle, TokenRing } from '../../../src/app/api/apiTypes';
import { frameImageRect } from '../../../src/app/imageProcessing/imageLayout';
import { tokenCropPlacement } from '../../../src/app/packages/components/asset-manager/token-creator/cropMath';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../../src/app/pixi/token-renderer/tokenSizing';
import type { TokenAsset } from '../../../src/app/services/AssetService';
import { shownOwnRing } from '../../../src/app/services/rings/shownOwnRing';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { builtInRingPicture, IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { layOutLook, type LookBox } from '../../../src/app/tokenLooks/lookLayout';
import { installLookSource, lookSource } from '../../../src/app/tokenLooks/lookSource';
import type { Ring } from '../../../src/app/tokenLooks/lookTypes';
import type { ShownRing } from '../../../src/app/tokenLooks/shownLook';

const { libraryTokens } = createAtlasApi({} as never, () => null, '1.0.0');

/** A medium token on a 70 px grid, as the canvas hands it to `layOutLook`. */
const FOOTPRINT = { diameter: computeTokenPixelSize(70, 1), inset: computeTokenStrokeWidth(70) };

interface Wearing {
  /** Which files of the vault load; all where left out. */
  readonly loads?: (path: string) => boolean;
  readonly library?: readonly TokenAsset[];
}

/** Makes `ring` the default ring, as the GM choosing it does, over `library`. */
function wearDefault(ring: ShownRing | null, { loads = () => true, library = [] }: Wearing = {}): () => void {
  const none = (): (() => void) => () => undefined;
  return installLookSource(new TokenLookResolver({
    libraryTokens: () => library, onLibraryChange: none,
    ring: (id) => (id === ring?.id ? ring : shownBuiltInRing(id)), onRingsChange: none,
    defaultRing: () => ring?.id ?? null, onDefaultRingChange: none,
    vaultUrl: (path) => (loads(path) ? `app://${path}` : null),
  }));
}

function answerWearing(ring: ShownRing | null, wearing?: Wearing): TokenRing {
  const takeOff = wearDefault(ring, wearing);
  try {
    return libraryTokens.ring();
  } finally {
    takeOff();
  }
}

/** A vault's own ring as its file holds it, shown as Atlas shows such a file. */
const own = (ring: Partial<Ring>): ShownRing => shownOwnRing({
  id: 'ring_own', name: 'Own', picture: 'own.webp', opening: { x: 0, y: 0, radius: 0.8 }, span: 1, colouring: 'recolour', ...ring,
}, () => true);

const OWN_PICTURE = 'app://atlas-vtt/rings/own.webp';
const IRON_PICTURE = builtInRingPicture(IRON_RING_ID)!;
const iron = shownBuiltInRing(IRON_RING_ID)!;
const unshaped = (ring: ShownRing): ShownRing => ({ ...ring, shape: null });
const shapeMissing = (path: string): boolean => !path.endsWith('shape.webp');

const EDGE_CENTRED = own({ opening: { x: 1, y: 0, radius: 0.5 } });
const SHAPED = own({ shape: 'shape.webp', opening: { x: 0, y: 0.05, radius: 0.55, reach: 0.75 }, span: 1.2 });

/** Each kind of default ring, the ring a token made by `libraryTokens.create` then wears on the map, and that ring's picture. */
const KINDS: readonly { readonly kind: string; readonly ring: ShownRing | null; readonly loads?: (path: string) => boolean; readonly drawn: ShownRing; readonly picture: string }[] = [
  ...['atlas:iron', 'atlas:iron-slim', 'atlas:wood', 'atlas:wood-slim', 'atlas:oak'].map((id) => ({ kind: `built-in ${id}`, ring: shownBuiltInRing(id)!, drawn: shownBuiltInRing(id)!, picture: builtInRingPicture(id)! })),
  ...[
    { kind: 'own, square, opening centred', ring: own({}) },
    { kind: 'own, taller than wide', ring: own({ aspect: 1.25, opening: { x: 0, y: 0.1, radius: 0.7 } }) },
    { kind: 'own, wider than tall', ring: own({ aspect: 0.8, opening: { x: 0, y: 0, radius: 0.6 } }) },
    { kind: 'own, small opening, wide span', ring: own({ opening: { x: 0, y: 0, radius: 0.45 }, span: 1.6 }) },
    { kind: 'own, opening off the centre', ring: own({ opening: { x: 0.1, y: -0.2, radius: 0.5 }, span: 1.3 }) },
    { kind: 'own, opening past the picture\'s edge', ring: own({ opening: { x: 0.6, y: 0, radius: 0.5 } }) },
    { kind: 'own, shaped opening', ring: SHAPED },
    { kind: 'own, moving', ring: own({ animation: 'own.webm', opening: { x: 0, y: -0.1, radius: 0.65 }, span: 1.1 }) },
    { kind: 'supplied by a plugin', ring: own({ id: 'ring_plugin', source: 'atlas-yassify', author: 'Plugin', opening: { x: 0, y: 0, radius: 0.7 }, span: 1.4 }) },
  ].map((entry) => ({ ...entry, drawn: entry.ring, picture: OWN_PICTURE })),
  { kind: 'own, shaped, shape not there yet', ring: SHAPED, loads: shapeMissing, drawn: unshaped(SHAPED), picture: OWN_PICTURE },
  // Without a default ring, while its picture is not there yet, and where no art shows in its opening, the answer is iron's.
  { kind: 'no default ring', ring: null, drawn: iron, picture: IRON_PICTURE },
  { kind: 'own, picture not there yet', ring: own({ span: 1.5 }), loads: () => false, drawn: iron, picture: IRON_PICTURE },
  { kind: 'own, opening centred on the picture\'s edge', ring: EDGE_CENTRED, drawn: iron, picture: IRON_PICTURE },
  { kind: 'own, opening of no size', ring: own({ opening: { x: 0, y: 0, radius: 0 } }), drawn: iron, picture: IRON_PICTURE },
];

/** Where a token made from a picture lies on the map, as Atlas lays it out: its art (the picture's crop) and its ring. */
function drawnToken(ring: ShownRing): { art: LookBox; ring: LookBox } {
  const look = lookSource.shownLook({ imagePath: 'token.webp', showRing: true });
  const { parts } = layOutLook({ ...look, ring }, FOOTPRINT, { width: 1, height: 1 });
  const box = (part: 'art' | 'ring'): LookBox => parts.find((laid) => laid.part === part)!.box;
  return { art: box('art'), ring: box('ring') };
}

describe.each(KINDS)('libraryTokens.ring() with the default ring $kind', ({ ring, loads, drawn, picture }) => {
  const answer = (): TokenRing => answerWearing(ring, loads && { loads });

  it('hands on the picture of the ring the token wears', () => {
    expect(answer().picture).toBe(picture);
  });

  it('names finite circles that a plugin can crop by', () => {
    const { opening, outer } = answer();
    for (const value of [opening.x, opening.y, opening.radius, outer.x, outer.y, outer.radius]) expect(Number.isFinite(value)).toBe(true);
    expect(opening.radius).toBeGreaterThan(0);
    expect(outer.radius).toBeGreaterThan(opening.radius);
  });

  it('lets Books frame a square of a page so that its token shows the square in the ring\'s opening, as Atlas draws it', () => {
    const token = drawnToken(drawn);
    const ringAnswer = answer();
    const framed: [number, number, number, number] = [120, 340, 220, 440];
    const page = ringCrop(framed, ringAnswer);
    // The picture `ringCrop` cut from the page, in world pixels: Atlas crops it at zoom 1 and lays the crop onto the art box.
    const pictureRect = frameImageRect({ width: 1, height: 1 }, tokenCropPlacement(1, { x: 0, y: 0 }), token.art.width);
    const perPage = pictureRect.width / (page[2] - page[0]);
    const world = (x: number, y: number): [number, number] => [token.art.x + pictureRect.left + (x - page[0]) * perPage, token.art.y + pictureRect.top + (y - page[1]) * perPage];
    const [left, top] = world(framed[0], framed[1]);
    const shown = artInToken(ringAnswer);

    // Books lays the framed square at `shown` in the box of the whole token and the ring's picture over that box.
    expect(shown.left).toBeCloseTo((left - token.ring.x) / token.ring.width, 9);
    expect(shown.top).toBeCloseTo((top - (token.ring.y + token.ring.height / 2 - token.ring.width / 2)) / token.ring.width, 9);
    expect(shown.side).toBeCloseTo(((framed[2] - framed[0]) * perPage) / token.ring.width, 9);
    // The square stands around the middle of the opening, and all of it is art the token shows.
    const [right, bottom] = world(framed[2], framed[3]);
    const middle = { x: token.ring.x + (token.ring.width * (1 + drawn!.opening.x)) / 2, y: token.ring.y + token.ring.height / 2 + (token.ring.width * drawn!.opening.y) / 2 };
    expect((left + right) / 2).toBeCloseTo(middle.x, 9);
    expect((top + bottom) / 2).toBeCloseTo(middle.y, 9);
    expect(left).toBeGreaterThan(token.art.x - 1e-9);
    expect(right).toBeLessThan(token.art.x + token.art.width + 1e-9);
  });
});

/**
 * Worked out by hand from the ring's file and the map's rules (`lookLayout.ts`), in half the ring picture's width h.
 * An own ring's opening lies on the token's centre; the art there is a square of side 2r, r the opening's radius plus
 * 4 % (never past the picture's edge: r ≤ 1 - |x|, r ≤ aspect - |y|), or for a shape at least its reach plus 4 %.
 * The art is the middle 80 % of the picture, so the picture's side is 2.5r. The ring's picture is centred
 * x h left and y h above the token's centre. Only what of the opening the art fills shows.
 */
const BY_HAND: readonly { readonly kind: string; readonly ring: ShownRing; readonly loads?: (path: string) => boolean; readonly opening: PictureCircle; readonly outer: PictureCircle }[] = [
  // r = 0.832: the opening 0.8 / 2.08, the outer edge 1 / 2.08.
  { kind: 'square, opening centred', ring: own({}), opening: { x: 0.5, y: 0.5, radius: 0.384615 }, outer: { x: 0.5, y: 0.5, radius: 0.480769 } },
  // r = 0.52, the picture 1.3: the opening 0.5 / 1.3; the outer edge 1 / 1.3, its centre 0.1 / 1.3 left and 0.2 / 1.3 below.
  { kind: 'opening off the centre, wide span', ring: own({ opening: { x: 0.1, y: -0.2, radius: 0.5 }, span: 1.3 }), opening: { x: 0.5, y: 0.5, radius: 0.384615 }, outer: { x: 0.423077, y: 0.653846, radius: 0.769231 } },
  // r = 0.728, the picture 1.82: the outer edge's centre 0.1 / 1.82 above.
  { kind: 'taller than wide', ring: own({ aspect: 1.25, opening: { x: 0, y: 0.1, radius: 0.7 } }), opening: { x: 0.5, y: 0.5, radius: 0.384615 }, outer: { x: 0.5, y: 0.445055, radius: 0.549451 } },
  // r = 1 - 0.6 = 0.4, the picture 1: the art shows in 0.4 of the opening's 0.5.
  { kind: 'opening past the picture\'s edge', ring: own({ opening: { x: 0.6, y: 0, radius: 0.5 } }), opening: { x: 0.5, y: 0.5, radius: 0.4 }, outer: { x: -0.1, y: 0.5, radius: 1 } },
  // r = 0.75 * 1.04 = 0.78 for the shape, the picture 1.95: the opening 0.55 / 1.95, the outer edge's centre 0.05 / 1.95 above.
  { kind: 'shaped opening', ring: SHAPED, opening: { x: 0.5, y: 0.5, radius: 0.282051 }, outer: { x: 0.5, y: 0.474359, radius: 0.512821 } },
  // The shape's art, a picture of 1.95, ends with the ring's picture: 0.4 of the opening's 0.5 shows, the outer edge's centre 0.6 / 1.95 left.
  { kind: 'shaped opening past the picture\'s edge', ring: own({ shape: 'shape.webp', opening: { x: 0.6, y: 0, radius: 0.5, reach: 0.75 } }), opening: { x: 0.5, y: 0.5, radius: 0.205128 }, outer: { x: 0.192308, y: 0.5, radius: 0.512821 } },
  // Drawn without its shape: r = 0.572, the picture 1.43.
  { kind: 'shaped, shape not there yet', ring: SHAPED, loads: shapeMissing, opening: { x: 0.5, y: 0.5, radius: 0.384615 }, outer: { x: 0.5, y: 0.465035, radius: 0.699301 } },
];

describe('libraryTokens.ring() with an own default ring, worked out by hand', () => {
  it.each(BY_HAND)('$kind', ({ ring, loads, opening, outer }) => {
    const answer = answerWearing(ring, loads && { loads });
    const near = ({ x, y, radius }: PictureCircle): PictureCircle => ({ x: expect.closeTo(x, 5) as number, y: expect.closeTo(y, 5) as number, radius: expect.closeTo(radius, 5) as number });

    expect(answer.opening).toEqual(near(opening));
    expect(answer.outer).toEqual(near(outer));
  });
});

describe('libraryTokens.ring() answers for a made token, which has no look of its own', () => {
  const ironAnswer = (): TokenRing => answerWearing(null);

  it('answers iron where the art of a token without choices shows nothing in the opening', () => {
    expect(answerWearing(EDGE_CENTRED)).toEqual(ironAnswer());
    expect(answerWearing(own({ shape: 'shape.webp', opening: { x: 1, y: 0, radius: 0.5, reach: 0.75 } }))).toEqual(ironAnswer());
  });

  it('takes nothing of a library token without art that has a look of its own', () => {
    const artless = { id: 'artless', imagePath: '', look: { art: { picture: 'whole.webp', scale: 1.6, x: 0.2, y: -0.1 } } } as unknown as TokenAsset;
    const plain = answerWearing(own({}));

    expect(answerWearing(own({}), { library: [artless] })).toEqual(plain);
  });
});
