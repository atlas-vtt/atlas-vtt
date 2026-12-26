import { describe, expect, it, onTestFinished } from 'vitest';
import { artInToken, ringCrop } from '../../../plugins/statblock-importer/src/scanJob/book/ringCrop';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { PictureCircle, TokenRing } from '../../../src/app/api/apiTypes';
import { frameImageRect } from '../../../src/app/imageProcessing/imageLayout';
import { tokenCropPlacement } from '../../../src/app/packages/components/asset-manager/token-creator/cropMath';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { shownOwnRing } from '../../../src/app/services/rings/shownOwnRing';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { layOutLook, type LookBox } from '../../../src/app/tokenLooks/lookLayout';
import { installLookSource, lookSource } from '../../../src/app/tokenLooks/lookSource';
import type { Ring } from '../../../src/app/tokenLooks/lookTypes';
import type { ShownRing } from '../../../src/app/tokenLooks/shownLook';

const { libraryTokens } = createAtlasApi({} as never, () => null, '1.0.0');

/** A medium token on a 70 px grid, as the canvas hands it to `layOutLook`. */
const FOOTPRINT = { diameter: computeTokenPixelSize(70, 1), inset: computeTokenStrokeWidth(70) };

/** Makes `ring` the default ring, as the GM choosing it does; a vault's ring's pictures load where `loaded`. */
function wearDefault(ring: ShownRing | null, loaded = true): () => void {
  const none = (): (() => void) => () => undefined;
  return installLookSource(new TokenLookResolver({
    libraryTokens: () => [], onLibraryChange: none,
    ring: (id) => (id === ring?.id ? ring : shownBuiltInRing(id)), onRingsChange: none,
    defaultRing: () => ring?.id ?? null, onDefaultRingChange: none,
    vaultUrl: (path) => (loaded ? `app://${path}` : null),
  }));
}

/** A vault's own ring as its file holds it, shown as Atlas shows such a file. */
const own = (ring: Partial<Ring>): ShownRing => shownOwnRing({
  id: 'ring_own', name: 'Own', picture: 'own.webp', opening: { x: 0, y: 0, radius: 0.8 }, span: 1, colouring: 'recolour', ...ring,
}, () => true);

/** Each kind of default ring, and the ring a token made by `libraryTokens.create` then wears on the map. */
const KINDS: readonly { readonly kind: string; readonly ring: ShownRing | null; readonly loaded?: boolean; readonly drawn: ShownRing | null }[] = [
  ...['atlas:iron', 'atlas:iron-slim', 'atlas:wood', 'atlas:wood-slim', 'atlas:oak'].map((id) => ({ kind: `built-in ${id}`, ring: shownBuiltInRing(id)!, drawn: shownBuiltInRing(id)! })),
  ...[
    { kind: 'own, square, opening centred', ring: own({}) },
    { kind: 'own, taller than wide', ring: own({ aspect: 1.25, opening: { x: 0, y: 0.1, radius: 0.7 } }) },
    { kind: 'own, wider than tall', ring: own({ aspect: 0.8, opening: { x: 0, y: 0, radius: 0.6 } }) },
    { kind: 'own, small opening, wide span', ring: own({ opening: { x: 0, y: 0, radius: 0.45 }, span: 1.6 }) },
    { kind: 'own, opening off the centre', ring: own({ opening: { x: 0.1, y: -0.2, radius: 0.5 }, span: 1.3 }) },
    { kind: 'own, opening at the picture\'s edge', ring: own({ opening: { x: 0.6, y: 0, radius: 0.5 } }) },
    { kind: 'own, shaped opening', ring: own({ shape: 'shape.webp', opening: { x: 0, y: 0.05, radius: 0.55, reach: 0.75 }, span: 1.2 }) },
    { kind: 'own, moving', ring: own({ animation: 'own.webm', opening: { x: 0, y: -0.1, radius: 0.65 }, span: 1.1 }) },
    { kind: 'supplied by a plugin', ring: own({ id: 'ring_plugin', source: 'atlas-yassify', author: 'Plugin', opening: { x: 0, y: 0, radius: 0.7 }, span: 1.4 }) },
  ].map((entry) => ({ ...entry, drawn: entry.ring })),
  // Without a default ring, and while the default ring's picture is not there yet, the answer is iron's (`TokenRing`).
  { kind: 'no default ring', ring: null, drawn: shownBuiltInRing(IRON_RING_ID)! },
  { kind: 'own, picture not there yet', ring: own({ span: 1.5 }), loaded: false, drawn: shownBuiltInRing(IRON_RING_ID)! },
];

/** Where a token made from a picture lies on the map, as Atlas lays it out: its art (the picture's crop) and its ring. */
function drawnToken(ring: ShownRing): { art: LookBox; ring: LookBox } {
  const look = lookSource.shownLook({ imagePath: 'token.webp', showRing: true });
  const { parts } = layOutLook({ ...look, ring }, FOOTPRINT, { width: 1, height: 1 });
  const box = (part: 'art' | 'ring'): LookBox => parts.find((laid) => laid.part === part)!.box;
  return { art: box('art'), ring: box('ring') };
}

/** A circle over the picture in world pixels, the picture cropped at zoom 1 (`convertTokenArt`) and laid onto `art`. */
function inWorld(circle: PictureCircle, art: LookBox): { x: number; y: number; radius: number } {
  const picture = frameImageRect({ width: 1, height: 1 }, tokenCropPlacement(1, { x: 0, y: 0 }), art.width);
  return { x: art.x + picture.left + circle.x * picture.width, y: art.y + picture.top + circle.y * picture.height, radius: circle.radius * picture.width };
}

describe.each(KINDS)('libraryTokens.ring() with the default ring $kind', ({ ring, loaded, drawn }) => {
  const answer = (): TokenRing => {
    onTestFinished(wearDefault(ring, loaded ?? true));
    return libraryTokens.ring();
  };

  it('names the opening where the token Atlas draws from the picture shows it', () => {
    const token = drawnToken(drawn!);
    const half = token.ring.width / 2;
    const opening = inWorld(answer().opening, token.art);

    expect(opening.x).toBeCloseTo(token.ring.x + half + drawn!.opening.x * half, 9);
    expect(opening.y).toBeCloseTo(token.ring.y + token.ring.height / 2 + drawn!.opening.y * half, 9);
    expect(opening.radius).toBeCloseTo(drawn!.opening.radius * half, 9);
  });

  it('names as its outer edge the circle in whose square Atlas lays the ring\'s picture, as wide as Atlas draws it', () => {
    const token = drawnToken(drawn!);
    const outer = inWorld(answer().outer, token.art);

    expect(outer.x).toBeCloseTo(token.ring.x + token.ring.width / 2, 9);
    expect(outer.y).toBeCloseTo(token.ring.y + token.ring.height / 2, 9);
    expect(outer.radius).toBeCloseTo(token.ring.width / 2, 9);
  });

  it('lets Books frame a square of a page so that its token shows the square in the ring\'s opening, as Atlas draws it', () => {
    const token = drawnToken(drawn!);
    const ringAnswer = answer();
    const framed: [number, number, number, number] = [120, 340, 220, 440];
    const page = ringCrop(framed, ringAnswer);
    // The picture `ringCrop` cut from the page, in world pixels: Atlas crops it at zoom 1 and lays the crop onto the art box.
    const picture = frameImageRect({ width: 1, height: 1 }, tokenCropPlacement(1, { x: 0, y: 0 }), token.art.width);
    const perPage = picture.width / (page[2] - page[0]);
    const world = (x: number, y: number): [number, number] => [token.art.x + picture.left + (x - page[0]) * perPage, token.art.y + picture.top + (y - page[1]) * perPage];
    const [left, top] = world(framed[0], framed[1]);
    const shown = artInToken(ringAnswer);

    // Books lays the framed square at `shown` in the box of the whole token and the ring's picture over that box.
    expect(shown.left).toBeCloseTo((left - token.ring.x) / token.ring.width, 9);
    expect(shown.top).toBeCloseTo((top - (token.ring.y + token.ring.height / 2 - token.ring.width / 2)) / token.ring.width, 9);
    expect(shown.side).toBeCloseTo(((framed[2] - framed[0]) * perPage) / token.ring.width, 9);
  });
});
