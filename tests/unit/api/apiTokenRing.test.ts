import { expect, it, onTestFinished } from 'vitest';
import slimWoodRingUrl from '../../../src/app/assets/token-ring-wood-slim.avif';
import tokenRingImageUrl from '../../../src/app/assets/token-ring.webp';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { tokenCropPlacement } from '../../../src/app/packages/components/asset-manager/token-creator/cropMath';
import { frameImageRect } from '../../../src/app/imageProcessing/imageLayout';
import { getTokenRingOuterDiameter } from '../../../src/app/pixi/token-renderer/tokenRingMetrics';
import { builtInRing } from '../../../src/app/tokenLooks/builtInRings';
import { wearDefaultRing } from '../../helpers/defaultRing';
import { installLookSource } from '../../../src/app/tokenLooks/lookSource';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import type { ShownRing } from '../../../src/app/tokenLooks/shownLook';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../../src/app/pixi/token-renderer/tokenSizing';

const { libraryTokens } = createAtlasApi({} as never, () => null, '1.0.0');
const ring = libraryTokens.ring();

it('names where a medium token\'s ring lies over the picture it is made from', () => {
  expect(ring.opening.x).toBe(0.5);
  expect(ring.opening.y).toBeCloseTo(0.4783, 3);
  expect(ring.opening.radius).toBeCloseTo(0.3229, 3);
  expect(ring.outer).toEqual({ x: 0.5, y: 0.5, radius: expect.closeTo(0.4516, 3) as number });
  expect(Object.isFrozen(ring) && Object.isFrozen(ring.opening) && Object.isFrozen(ring.outer)).toBe(true);
});

it('is the ring image\'s opening once the picture is a token\'s art on a 70 px grid', () => {
  // The art drawn from a square picture, as `convertTokenArt` crops it, laid onto a medium token's disc.
  const art = computeTokenPixelSize(70, 1);
  const picture = frameImageRect({ width: 1, height: 1 }, tokenCropPlacement(1, { x: 0, y: 0 }), art);
  const toWorld = (fraction: number): number => fraction * picture.width;
  const ringRadius = getTokenRingOuterDiameter(art, computeTokenStrokeWidth(70)) / 2;

  expect(picture.left + toWorld(ring.opening.x) - art / 2).toBeCloseTo(0, 9);
  expect(picture.top + toWorld(ring.opening.y) - art / 2).toBeCloseTo(builtInRing('atlas:iron')!.opening.y * ringRadius, 9);
  expect(toWorld(ring.opening.radius)).toBeCloseTo(builtInRing('atlas:iron')!.opening.radius * ringRadius, 9);
  expect(toWorld(ring.outer.radius)).toBeCloseTo(ringRadius, 9);
});

it('hands on the picture the map draws the ring from', () => {
  expect(ring.picture).toBe(tokenRingImageUrl);
  expect(ring.picture.length).toBeGreaterThan(0);
});

it('shows more of the picture inside a slimmer default ring the GM chose, and hands on that ring', () => {
  onTestFinished(wearDefaultRing('atlas:wood-slim'));
  const slim = libraryTokens.ring();

  expect(slim.outer).toEqual(ring.outer);
  expect(slim.opening.radius / ring.opening.radius).toBeCloseTo(0.825 / 0.715, 6);
  expect(slim.picture).toBe(slimWoodRingUrl);
  expect(slim.picture).not.toBe(ring.picture);
});

/** Makes the vault's own ring `ring` the default ring, its picture loading from `url` (null: not there yet). */
function wearOwnRing(ring: ShownRing, url: string | null): () => void {
  const none = (): (() => void) => () => undefined;
  return installLookSource(new TokenLookResolver({
    libraryTokens: () => [], onLibraryChange: none,
    ring: (id) => (id === ring.id ? ring : null), onRingsChange: none,
    defaultRing: () => ring.id, onDefaultRingChange: none,
    vaultUrl: () => url,
  }));
}

const wings: ShownRing = {
  id: 'ring_wings', builtIn: false, picture: { kind: 'vault', path: 'atlas-vtt/rings/wings.webp' }, animation: null,
  opening: { x: 0.1, y: -0.2, radius: 0.5 }, aspect: 1.25, shape: null, span: 1.6, recolours: true, background: null,
};

it('names the opening of a vault\'s own default ring on the token\'s centre, as wide as the ring spans', () => {
  onTestFinished(wearOwnRing(wings, 'app://wings.webp'));
  const own = libraryTokens.ring();

  expect(own.opening.x).toBe(0.5);
  expect(own.opening.y).toBeCloseTo(0.5, 9);
  expect(own.opening.radius / own.outer.radius).toBeCloseTo(0.5 * 1.6, 9);
  expect(own.picture).toBe('app://wings.webp');
});

it('hands on iron, its picture and its opening alike, while the default ring\'s picture is not there yet', () => {
  onTestFinished(wearOwnRing(wings, null));
  expect(libraryTokens.ring()).toEqual(ring);
});
