import { CanvasSource, Container, Mesh, RenderTexture, Sprite, Texture, WebGLRenderer } from 'pixi.js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { DownedTokenOverlay } from '../../src/app/pixi/token-renderer/DownedTokenOverlay';
import { composedPictureCount } from '../../src/app/pixi/token-renderer/look/composedPictures';
import { heldPictureCount, holdPicture } from '../../src/app/pixi/token-renderer/look/lookPictures';
import { LOOK_BEHIND_LABEL, LOOK_FRONT_LABEL } from '../../src/app/pixi/token-renderer/look/lookParts';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import { footprintRingOf } from '../../src/app/pixi/token-renderer/tokenArtwork';
import { getTokenRingOuterDiameter } from '../../src/app/pixi/token-renderer/tokenRingMetrics';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import { IRON_RING_ID, shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../src/app/types';
import { installTestLooks, ownRing, picture, PLAIN_LOOK, solidPicture, wingedRingPicture, type TestLooks } from '../helpers/lookFixtures';

/** What the map draws of a token's look (`TokenLookDrawing`, through `SpriteFactory`), read as pixels. */

const CELL = 70;
const SIDE = 400;
const renderer = new WebGLRenderer();
const target = RenderTexture.create({ width: SIDE, height: SIDE });
const grid = { getOptions: () => ({ size: CELL, type: 'square' }) } as unknown as GridSystem;
const factory = new SpriteFactory(grid);
let looks: TestLooks;
const groups: TokenGroupContainer[] = [];

/** Art of one colour, so what shows of it is plain. */
function art(colour: string): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!;
  context.fillStyle = colour;
  context.fillRect(0, 0, 64, 64);
  return new Texture({ source: new CanvasSource({ resource: canvas }) });
}

async function token(id: string, changes: Partial<TokenEntity> = {}, texture = art('#2040ff')): Promise<TokenGroupContainer> {
  const group = await factory.createTokenSprite({ kind: 'token', id, imagePath: `${id}.png`, x: 0, y: 0, size: 1, ...changes } as TokenEntity, texture);
  group.position.set(SIDE / 2);
  groups.push(group);
  return group;
}

function free(group: TokenGroupContainer): void {
  groups.splice(groups.indexOf(group), 1);
  factory.destroyTokenSprite(group);
}

type Rgb = readonly [number, number, number];

/** The colour at (`x`, `y`) from the token's centre, drawn over black. */
function at(group: Container): (x: number, y: number) => Rgb {
  renderer.render({ container: group, target, clear: true, clearColor: [0, 0, 0, 1] });
  const { pixels } = renderer.extract.pixels({ target });
  return (x, y) => {
    const o = (Math.round(SIDE / 2 + y) * SIDE + Math.round(SIDE / 2 + x)) * 4;
    return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
  };
}

const near = (colour: Rgb, wanted: Rgb, by = 24): boolean => colour.every((value, i) => Math.abs(value - wanted[i]!) <= by);
/** The art's blue, under the glass's light or shade as well. */
const isBlue = ([r, g, b]: Rgb): boolean => b > r + 80 && b > g + 60;
const BLACK: Rgb = [0, 0, 0];
const YELLOW: Rgb = [255, 220, 0];
const BLUE: Rgb = [32, 64, 255];
const footprintRing = getTokenRingOuterDiameter(62, 4);

/** Redraws are what a picture's arrival leads to: waits until `check` holds after them. */
async function drawnWhen(check: () => void): Promise<void> {
  await vi.waitFor(check, { timeout: 5000, interval: 20 });
}

beforeAll(async () => {
  await renderer.init({ width: SIDE, height: SIDE, antialias: false, backgroundAlpha: 1 });
  await factory.preloadTokenRingTexture();
});

afterEach(() => {
  for (const group of [...groups]) free(group);
  looks?.restore();
});

afterAll(() => {
  target.destroy(true);
  renderer.destroy();
});

const look = (changes: Partial<ShownLook>): ShownLook => ({ ...PLAIN_LOOK, ...changes });

describe('a token\'s own ring', () => {
  it('reaches past the square with its wings while selection, marks and overlays keep to the footprint', async () => {
    looks = installTestLooks({ wings: look({ ring: ownRing('wings.png', { span: 2.5, opening: { x: 0, y: 0, radius: 0.36 } }) }) });
    looks.files.set('wings.png', wingedRingPicture('#ffdc00', 0.36));
    const group = await token('wings');
    await drawnWhen(() => expect(near(at(group)(80, 0), YELLOW)).toBe(true));
    const pixel = at(group);
    // 2.5 rings of 70 px: out to 87 px from the centre, which the square ends at 35.
    expect(near(pixel(-80, 0), YELLOW)).toBe(true);
    expect(near(pixel(0, -80), YELLOW)).toBe(true);
    expect(pixel(95, 0)).toEqual(BLACK);
    // The art fills the opening: 0.36 of 87 px.
    expect(isBlue(pixel(0, 0))).toBe(true);
    expect(isBlue(pixel(25, 0))).toBe(true);
    // What is drawn reaches past the square, so culling goes by it; the footprint does not grow.
    expect(group.getLocalBounds().maxX).toBeGreaterThan(85);
    expect(footprintRingOf(group)).toBeCloseTo(footprintRing);
    expect(group.getChildByLabel('tokenSprite')!.width).toBeCloseTo(62);
    expect(group.getChildByLabel('glassOverlay')!.width).toBeCloseTo(2 * 0.36 * 2.5 * footprintRing * 1.04 / 2, 0);
  });

  it('takes the token\'s colour where it recolours, and keeps its own where it does not', async () => {
    looks = installTestLooks({
      dyed: look({ ring: ownRing('grey.png', { span: 2, recolours: true }), colour: '#ff0000' }),
      kept: look({ ring: ownRing('grey.png', { span: 2, recolours: false }), colour: '#ff0000' }),
    });
    looks.files.set('grey.png', wingedRingPicture('#c0c0c0', 0.4));
    const dyed = await token('dyed');
    const kept = await token('kept');
    await drawnWhen(() => expect(at(kept)(60, 0)[1]).toBeGreaterThan(150));
    const [r, g, b] = at(dyed)(60, 0);
    expect(r).toBeGreaterThan(100);
    expect(g + b).toBeLessThan(20);
    expect(near(at(kept)(60, 0), [192, 192, 192])).toBe(true);
  });

  it('shows the default ring while its picture loads and where it fails, never a token without a ring', async () => {
    looks = installTestLooks({ slow: look({ ring: ownRing('slow.png', { span: 2 }) }), broken: look({ ring: ownRing('broken.png', { span: 2 }) }) });
    looks.files.set('slow.png', wingedRingPicture('#ffdc00', 0.5));
    looks.files.set('broken.png', 'data:image/png;base64,AAAA');
    const ringOf = (group: Container): Sprite => group.getChildByLabel('tokenRing', true) as Sprite;
    const slow = await token('slow');
    const broken = await token('broken');
    // At once: the iron ring, the default here, around the art at the footprint's size.
    for (const group of [slow, broken]) {
      expect(ringOf(group)).toBeInstanceOf(Sprite);
      expect(ringOf(group).width).toBeCloseTo(footprintRing);
    }
    await drawnWhen(() => expect(near(at(slow)(60, 0), YELLOW)).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 200));
    // Broken: the default ring stays.
    expect(ringOf(broken).width).toBeCloseTo(footprintRing);
    expect(at(broken)(60, 0)).toEqual(BLACK);
  });

  it('wears none where the default ring is none, the art then whole', async () => {
    looks = installTestLooks({}, null);
    const group = await token('plain', {}, art('#2040ff'));
    expect(group.getChildByLabel('tokenRing', true)).toBeNull();
    expect(footprintRingOf(group)).toBeNull();
    expect(group.getChildByLabel('glassOverlay')!.visible).toBe(false);
    // Unframed art reaches the ring's outer edge, as a token whose ring is switched off does.
    expect(at(group)(33, 33)).toEqual(BLUE);
    expect(at(group)(37, 0)).toEqual(BLACK);
    expect(shownBuiltInRing(IRON_RING_ID)).not.toBeNull();
  });
});

describe('cuts that are no circle', () => {
  it('composes the art and a ring\'s shape once per pair, shared by every token that shows them, and lets go when none does', async () => {
    const shield = picture(128, 128, (context) => {
      context.fillStyle = '#ffffff';
      context.fillRect(48, 16, 32, 96);
    });
    const shielded = look({ ring: ownRing('frame.png', { span: 1.5, shape: { kind: 'vault', path: 'shield.png' } }) });
    looks = installTestLooks({ a: shielded, b: shielded });
    looks.files.set('frame.png', wingedRingPicture('#ffdc00', 0.6, 128));
    looks.files.set('shield.png', shield);
    const pictures = heldPictureCount();
    const texture = art('#2040ff');
    const a = await token('a', {}, texture);
    const b = await token('b', {}, texture);
    await drawnWhen(() => expect(composedPictureCount()).toBe(1));
    const artOf = (group: Container): Sprite => group.getChildByLabel('tokenArt', true) as Sprite;
    expect(artOf(a).texture).toBe(artOf(b).texture);
    const pixel = at(a);
    // Inside the shield: art; beside it, within the old circle, nothing of the art.
    expect(near(pixel(0, 20), BLUE)).toBe(true);
    expect(near(pixel(-28, 0), BLUE)).toBe(false);
    free(a);
    expect(composedPictureCount()).toBe(1);
    free(b);
    expect(composedPictureCount()).toBe(0);
    expect(heldPictureCount()).toBe(pictures);
  });

  it('trims only the overflow, keeping the neighbouring art, ring and face on the map', async () => {
    const before = composedPictureCount();
    looks = installTestLooks({
      trimmed: look({
        ring: ownRing('band.png', { span: 1, opening: { x: 0, y: 0, radius: 0.6 } }),
        art: { picture: { kind: 'vault', path: 'tall.png' }, scale: 2, x: 0.1, y: 0 },
        over: { kind: 'arc', arc: { at: 0, width: 180, erasures: [[500, -500, 0, -500, -4400], [400, 900, -3800]] } },
      }),
    });
    looks.files.set('band.png', wingedRingPicture('#ffdc00', 0.6));
    looks.files.set('tall.png', solidPicture('#2040ff', 48, 64));
    const group = await token('trimmed');
    await drawnWhen(() => expect(isBlue(at(group)(-17, -52))).toBe(true));
    const pixel = at(group);
    expect(pixel(0, -52)).toEqual(BLACK);
    expect(pixel(19, -53)).toEqual(BLACK);
    expect(near(pixel(0, -28), YELLOW)).toBe(true);
    expect(isBlue(pixel(0, 0))).toBe(true);
    expect(pixel(-17, 52)).toEqual(BLACK);
    free(group);
    expect(composedPictureCount()).toBe(before);
  });

  it('raises the art over the ring within its slice, turning with it, and by a painted mask', async () => {
    const topHalf = picture(64, 64, (context) => {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 64, 20);
    });
    looks = installTestLooks({
      top: look({ ring: ownRing('band.png', { span: 1.6, opening: { x: 0, y: 0, radius: 0.3 } }), over: { kind: 'arc', arc: { at: 0, width: 180 } } }),
      slice: look({ ring: ownRing('band.png', { span: 1.6, opening: { x: 0, y: 0, radius: 0.3 } }), over: { kind: 'arc', arc: { at: 225, width: 80 } } }),
      round: look({ ring: ownRing('band.png', { span: 1.6, opening: { x: 0, y: 0, radius: 0.3 } }), over: { kind: 'arc', arc: { at: 225, width: 360 } }, art: { picture: { kind: 'vault', path: 'tall.png' }, scale: 1.6, x: 0, y: 0 } }),
      masked: look({ ring: ownRing('band.png', { span: 1.6, opening: { x: 0, y: 0, radius: 0.3 } }), over: { kind: 'mask', mask: { kind: 'vault', path: 'mask.png' } }, art: { picture: { kind: 'vault', path: 'tall.png' }, scale: 1.6, x: 0, y: 0 } }),
    });
    looks.files.set('band.png', wingedRingPicture('#ffdc00', 0.3));
    looks.files.set('mask.png', topHalf);
    looks.files.set('tall.png', solidPicture('#20ff40', 64, 64));
    const top = await token('top');
    await drawnWhen(() => expect(near(at(top)(0, 40), YELLOW)).toBe(true));
    // The own art is as large as the ring's opening: its corners lie on the band, above the centre over it, below under it.
    const corner = (1.6 * footprintRing * 0.3 * 1.04) / 2 - 3;
    expect(near(at(top)(corner, -corner), BLUE)).toBe(true);
    expect(near(at(top)(corner, corner), YELLOW)).toBe(true);
    factory.updateTokenRotation(top, 180);
    expect(near(at(top)(corner, corner), BLUE)).toBe(true);
    expect(near(at(top)(corner, -corner), YELLOW)).toBe(true);

    // A slice toward the lower left lets the art out there alone.
    const slice = await token('slice');
    await drawnWhen(() => expect(near(at(slice)(0, 40), YELLOW)).toBe(true));
    expect(near(at(slice)(-corner, corner), BLUE)).toBe(true);
    for (const [x, y] of [[-corner, -corner], [corner, -corner], [corner, corner]] as const) expect(near(at(slice)(x, y), YELLOW)).toBe(true);

    const green: Rgb = [32, 255, 64];
    // All the way round it covers the whole band, without a line where the slice closes.
    const round = await token('round');
    await drawnWhen(() => expect(near(at(round)(0, 40), green)).toBe(true));
    for (let degrees = 0; degrees < 360; degrees += 5) {
      const [x, y] = [Math.sin((degrees * Math.PI) / 180) * 40, -Math.cos((degrees * Math.PI) / 180) * 40];
      expect(near(at(round)(x, y), green), `${degrees}°`).toBe(true);
    }

    const masked = await token('masked');
    await drawnWhen(() => expect(composedPictureCount()).toBeGreaterThan(0));
    const side = 1.6 * footprintRing;
    // The whole picture over the ring where the mask keeps it (its top), the band where it does not.
    await drawnWhen(() => expect(near(at(masked)(0, -side / 2 + 6), green)).toBe(true));
    expect(near(at(masked)(0, side / 2 - 6), YELLOW)).toBe(true);
  });
});

describe('art over the ring', () => {
  it('leaves the art inside the ring as it is, the same where it comes out as where the ring closes it', async () => {
    const shadow = picture(64, 64, (context) => {
      context.fillStyle = 'rgba(0, 0, 255, 0.5)';
      context.fillRect(0, 0, 64, 64);
    });
    looks = installTestLooks({
      soft: look({
        ring: ownRing('band.png', { span: 1.6, opening: { x: 0, y: 0, radius: 0.5 } }), background: { kind: 'colour', colour: '#ffffff' },
        over: { kind: 'arc', arc: { at: 0, width: 180 } }, art: { picture: { kind: 'vault', path: 'soft.png' }, scale: 2, x: 0, y: 0 },
      }),
    });
    looks.files.set('band.png', wingedRingPicture('#ffdc00', 0.5));
    looks.files.set('soft.png', shadow);
    const soft = await token('soft');
    const inside = (1.6 * footprintRing * 0.5) / 2;
    await drawnWhen(() => expect(near(at(soft)(0, inside * 1.3), YELLOW)).toBe(true));
    // Half through on white, wherever within the ring: laid down twice it would be darker above the centre
    for (const [x, y] of [[0, -0.6], [0, 0.6], [0.4, -0.4], [-0.4, 0.4]] as const) expect(near(at(soft)(x * inside, y * inside), [128, 128, 255]), `${x}, ${y}`).toBe(true);
    // And over the band above alone
    expect(near(at(soft)(0, -inside * 1.3), YELLOW)).toBe(false);
  });
});

describe('effects', () => {
  it('draws effects behind and in front, sized by the token, tinted in its colour, turned with it and grey when it is down', async () => {
    looks = installTestLooks({
      fx: look({
        colour: '#ff0000',
        effects: [
          { picture: { kind: 'vault', path: 'glow.png' }, animation: null, span: 2.4, at: 'behind', tinted: false },
          { picture: { kind: 'vault', path: 'mark.png' }, animation: null, span: 0.4, at: 'front', tinted: true },
        ],
      }),
    });
    looks.files.set('glow.png', solidPicture('#00ff00'));
    looks.files.set('mark.png', picture(64, 64, (context) => {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 64, 32);
    }));
    const group = await token('fx');
    await drawnWhen(() => expect(group.getChildByLabel(LOOK_FRONT_LABEL)!.getChildByLabel('tokenEffect')).toBeTruthy());
    const pixel = at(group);
    // Behind: out past the ring, and under the art.
    expect(near(pixel(70, 0), [0, 255, 0])).toBe(true);
    expect(near(pixel(0, 20), BLUE)).toBe(true);
    // In front, in the token's red, over the art's middle: its painted top half above the centre.
    expect(near(pixel(0, -6), [255, 0, 0])).toBe(true);
    factory.updateTokenRotation(group, 180);
    expect(near(at(group)(0, 6), [255, 0, 0])).toBe(true);
    expect(near(at(group)(0, -6), [255, 0, 0])).toBe(false);

    const downed = new DownedTokenOverlay(() => undefined, () => null);
    downed.update(group, true, false);
    const [r, g, b] = at(group)(70, 0);
    expect(Math.abs(r - g)).toBeLessThan(30);
    expect(Math.abs(g - b)).toBeLessThan(30);
    expect(group.getChildByLabel(LOOK_BEHIND_LABEL)!.filters).toHaveLength(1);
    downed.release(group);
    downed.destroy();
  });

  it('cuts the art by its disc with a mesh, never a mask or filter, so ordinary tokens batch', async () => {
    looks = installTestLooks();
    const group = await token('ordinary');
    const parts: Container[] = [];
    const walk = (node: Container): void => {
      parts.push(node);
      node.children.forEach(walk);
    };
    walk(group);
    expect(parts.some((part) => part.mask)).toBe(false);
    expect(parts.some((part) => part.filters && [part.filters].flat().length > 0)).toBe(false);
    expect(group.getChildByLabel('tokenArt', true)).toBeInstanceOf(Mesh);
  });
});

describe('the pictures of looks', () => {
  it('keeps a picture let go of while it loads for whoever holds it again meanwhile, and unloads it after the last hold', async () => {
    const url = solidPicture('#123456', 32);
    const first = holdPicture(url);
    first.release();
    const second = holdPicture(url);
    await second.settled;
    await first.settled;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(second.texture?.destroyed).toBe(false);
    expect(second.texture?.source.width).toBe(32);
    const count = heldPictureCount();
    second.release();
    expect(heldPictureCount()).toBe(count - 1);
  });
});
