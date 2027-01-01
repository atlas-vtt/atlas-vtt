import { ColorMatrixFilter, Container } from 'pixi.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { composedPictureCount } from '../../src/app/pixi/token-renderer/look/composedPictures';
import { seenFromAbove } from '../../src/app/pixi/token-renderer/look/depth/eye';
import { LOOK_BEHIND_LABEL } from '../../src/app/pixi/token-renderer/look/lookParts';
import { DEPTH_PART_LABEL } from '../../src/app/pixi/token-renderer/look/depth/depthPart';
import { depthLook as look, DepthView, isBlue, isGreen, isRed, redRing, type Pixels } from '../helpers/depthView';
import { IRON_RING_ID, shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { ownRing, picture } from '../helpers/lookFixtures';

/** A token drawn with depth, read as pixels. */

const view = new DepthView();
const hasRing = (pixel: Pixels): boolean => isRed(pixel(0, -85));
/** Its ring and its whole art are there: the bar comes over the ring on the right and past it. */
const isWhole = (pixel: Pixels): boolean => hasRing(pixel) && isGreen(pixel(105, 0));

/** How far right of the centre the green bar still shows. */
const reach = (pixel: Pixels): number => {
  let far = 0;
  for (let dx = 0; dx < 190; dx++) if (isGreen(pixel(dx, 0))) far = dx;
  return far;
};
/** Where the ring's outer edge ends above the centre. */
const top = (pixel: Pixels): number => {
  for (let dy = -130; dy < 0; dy++) if (isRed(pixel(0, dy))) return dy;
  return 0;
};
/** How far the ring reaches into its opening past its inner edge, 40 points below the middle: from the left and from the right. */
const wall = (pixel: Pixels): { left: number; right: number } => {
  const from = (side: 1 | -1): number => {
    for (let dx = 90; dx > 0; dx--) if (isBlue(pixel(side * dx, 40))) return 90 - dx;
    return 90;
  };
  return { left: from(-1), right: from(1) };
};

beforeAll(() => view.init());
beforeEach(() => view.start());
afterEach(() => view.end());

describe('a token drawn with depth', () => {
  it('lies in the middle of the view as the flat one does, art over the ring only in its slice', async () => {
    const flat = await view.token('flat', look({ depth: false }), isWhole);
    const before = view.at(400, 400);
    const [flatReach, flatTop] = [reach(before), top(before)];
    flat.visible = false;
    await view.deepToken('deep', look(), isWhole);
    const middle = view.at(400, 400);
    expect(Math.abs(reach(middle) - flatReach)).toBeLessThanOrEqual(2);
    expect(Math.abs(top(middle) - flatTop)).toBeLessThanOrEqual(1);
    // Left, outside the slice, the ring cuts the bar.
    expect(isRed(middle(-85, 0))).toBe(true);
    expect(isGreen(middle(85, 0))).toBe(true);
    expect(isGreen(middle(0, 0))).toBe(true);
  });

  it('brings its art out away from the middle of the view, the ring staying on the footprint', async () => {
    await view.deepToken('deep', look(), isWhole);
    const middle = view.at(400, 400);
    const right = view.at(600, 400);
    const left = view.at(200, 400);
    expect(reach(right)).toBeGreaterThan(reach(middle) + 5);
    expect(reach(left)).toBeLessThan(reach(middle) - 5);
    for (const pixel of [right, left]) expect(Math.abs(top(pixel) - top(middle))).toBeLessThanOrEqual(1);
  });

  it('turns a figure inside its ring as the view moves, though nothing of it comes over the ring', async () => {
    // A disc that fills the opening, with a mark in its middle: the mark stands far higher than the disc's edge.
    view.looks.files.set('face.png', picture(256, 256, (context) => {
      context.fillStyle = '#00ff00';
      context.beginPath();
      context.arc(128, 128, 90, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#ff00ff';
      context.fillRect(120, 120, 16, 16);
    }));
    await view.deepToken('face', look({ over: null, art: { picture: { kind: 'vault', path: 'face.png' }, scale: 1, x: 0, y: 0 } }), (pixel) => pixel(0, 0)[2] > 150 && pixel(0, 0)[1] < 90);
    const markAt = (x: number): number => {
      const pixel = view.at(x, 400);
      const on = Array.from({ length: 121 }, (_, i) => i - 60).filter((dx) => pixel(dx, 0)[2] > 120 && pixel(dx, 0)[1] < 110);
      return on.reduce((sum, dx) => sum + dx, 0) / on.length;
    };
    expect(Math.abs(markAt(400))).toBeLessThan(2);
    expect(markAt(700)).toBeGreaterThan(6);
    expect(markAt(100)).toBeLessThan(-6);
  });

  it('never doubles what lies in a narrow opening, wherever the view is', async () => {
    view.looks.files.set('stripe.png', picture(256, 256, (context) => {
      context.fillStyle = '#00ff00';
      context.beginPath();
      context.arc(128, 128, 126, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#ff00ff';
      context.fillRect(127, 0, 2, 256);
    }));
    view.looks.files.set('narrow.png', picture(256, 256, (context) => { context.fillStyle = '#ff0000'; context.fillRect(0, 0, 256, 256); context.clearRect(118, 118, 20, 20); }));
    const ring = ownRing('narrow.png', { opening: { x: 0, y: 0, radius: 0.08 } });
    await view.deepToken('narrow', look({ ring, over: null, art: { picture: { kind: 'vault', path: 'stripe.png' }, scale: 1, x: 0, y: 0 } }), (pixel) => pixel(0, 0)[2] > 120 && isRed(pixel(0, -85)));
    for (const x of [100, 250, 400, 550, 700]) {
      const pixel = view.at(x, 400);
      const on = Array.from({ length: 80 }, (_, i) => pixel((i - 40) / 4, 0)[2] > 90);
      expect(on.filter((shown, i) => shown && !on[i - 1]).length, `${x}`).toBeLessThanOrEqual(1);
    }
  });

  it('takes the lean from the screen, whatever its own turn', async () => {
    const deep = await view.deepToken('deep', look({ over: null }), hasRing);
    view.factory.updateTokenRotation(deep, 180);
    const turned = wall(view.at(600, 400));
    view.factory.updateTokenRotation(deep, 0);
    const unturned = wall(view.at(600, 400));
    // Seen from its left, a token shows the wall of its ring on the right of its opening and none on the left.
    expect(unturned.right).toBeGreaterThan(unturned.left + 2);
    expect(Math.abs(turned.right - unturned.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(turned.left - unturned.left)).toBeLessThanOrEqual(1);
  });

  it('keeps its lean under a filter, as a downed token\'s grey', async () => {
    const deep = await view.deepToken('deep', look(), isWhole);
    const without = reach(view.at(600, 400));
    const layer = deep.getChildByLabel(LOOK_BEHIND_LABEL)!;
    layer.filters = [new ColorMatrixFilter()];
    expect(Math.abs(reach(view.at(600, 400)) - without)).toBeLessThanOrEqual(1);
    layer.filters = null;
  });

  it('is seen from the middle of each picture drawn of it, however sharp', async () => {
    await view.deepToken('deep', look(), isWhole);
    const main = reach(view.at(600, 400));
    // The player window's frame of the same world, wider: the token lies in its middle.
    expect(reach(view.at(600, 400, { width: 1200 }))).toBeLessThan(main - 5);
    expect(Math.abs(reach(view.at(600, 400, { resolution: 2 })) - main)).toBeLessThanOrEqual(1);
    expect(reach(view.at(600, 400))).toBe(main);
  });

  it('shows no lean in a picture kept while the view pans over it, as of a floor below', async () => {
    const deep = await view.deepToken('deep', look(), isWhole);
    const middle = reach(view.at(400, 400));
    expect(reach(view.at(600, 400))).toBeGreaterThan(middle);
    const kept = new Container({ isRenderGroup: true });
    seenFromAbove(kept);
    view.tokens.parent!.addChild(kept);
    kept.addChild(deep);
    expect(Math.abs(reach(view.at(600, 400)) - middle)).toBeLessThanOrEqual(1);
    view.tokens.addChild(deep);
    kept.destroy();
  });

  it('stands over the map without a ring, and shows a hand-trimmed slice only where it was left', async () => {
    await view.deepToken('bare', look({ ring: null, background: null }), (pixel) => isGreen(pixel(85, 0)));
    expect(isGreen(view.at(400, 400)(85, 0))).toBe(true);
    expect(isGreen(view.at(400, 400)(-85, 0))).toBe(true);
    view.empty();
    // A stroke over the bar's right end, in ten-thousandths of the art's side from its middle.
    await view.deepToken('trimmed', look({ over: { kind: 'arc', arc: { at: 90, width: 90, erasures: [[1200, 4000, -200, 4000, 200]] } } }), hasRing);
    const pixel = view.at(400, 400);
    expect(isGreen(pixel(0, 0))).toBe(true);
    expect(isGreen(pixel(85, 0))).toBe(false);
    expect(pixel(85, 0)[0]).toBeGreaterThan(90);
  });

  it('lights a round body smoothly, without the grid its heights are kept on', async () => {
    view.looks.files.set('disc.png', picture(256, 256, (context) => {
      context.fillStyle = '#808080';
      context.beginPath();
      context.arc(128, 128, 100, 0, Math.PI * 2);
      context.fill();
    }));
    await view.deepToken('round', look({ over: null, art: { picture: { kind: 'vault', path: 'disc.png' }, scale: 1.4, x: 0, y: 0 } }), (pixel) => isRed(pixel(0, -250)), 2);
    const pixel = view.at(400, 400);
    const row = Array.from({ length: 201 }, (_, i) => pixel(i - 100, i - 100)[1]);
    // Away from the light a dome only darkens; the cells of its heights would show as steps up and down.
    expect(row[0]! - row.at(-1)!).toBeGreaterThan(6);
    expect(row).toEqual([...row].sort((a, b) => b - a));
  });

  it('keeps fine detail of art far larger than it is drawn', async () => {
    // Stripes that come out about four pixels a pair: copies of the picture too coarse for them turn them grey.
    view.looks.files.set('stripes.png', picture(1024, 1024, (context) => {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 1024, 1024);
      context.fillStyle = '#000000';
      for (let x = 0; x < 1024; x += 20) context.fillRect(x, 0, 10, 1024);
    }));
    await view.deepToken('stripes', look({ over: null, art: { picture: { kind: 'vault', path: 'stripes.png' }, scale: 1, x: 0, y: 0 } }), (pixel) => hasRing(pixel) && pixel(0, 0)[2] > 20);
    const pixel = view.at(400, 400);
    const row = Array.from({ length: 81 }, (_, i) => pixel(i - 40, 0)[1]);
    const mean = row.reduce((sum, value) => sum + value, 0) / row.length;
    const contrast = Math.sqrt(row.reduce((sum, value) => sum + (value - mean) ** 2, 0) / row.length) / mean;
    expect(contrast).toBeGreaterThan(0.72);
  });

  it('lets go of all it held', async () => {
    const held = composedPictureCount();
    await view.deepToken('held', look({ background: { kind: 'gradient', colours: ['#000000', '#ffffff'] } }), hasRing);
    expect(composedPictureCount()).toBe(held + 1);
    view.empty();
    expect(composedPictureCount()).toBe(held);
  });

  it('gives art of any proportions its relief', async () => {
    // 200 wide and 300 high: its heights are kept 43 cells wide, a width WebGL does not read rows of.
    view.looks.files.set('tall.png', picture(200, 300, (context) => {
      context.fillStyle = '#808080';
      context.fillRect(20, 30, 160, 240);
    }));
    await view.deepToken('tall', look({ over: null, art: { picture: { kind: 'vault', path: 'tall.png' }, scale: 1, x: 0, y: 0 } }), hasRing);
    const pixel = view.at(400, 400);
    expect(pixel(-45, -30)[1]).toBeGreaterThan(pixel(45, 30)[1] + 6);
    expect(view.renderer.gl.getError()).toBe(0);
  });

  it('never tears thin art, at the edge of the widest view', async () => {
    view.looks.files.set('strip.png', picture(256, 256, (context) => {
      context.fillStyle = '#00ff00';
      context.fillRect(160, 0, 18, 256);
    }));
    await view.deepToken('strip', look({ background: null, over: { kind: 'arc', arc: { at: 0, width: 120 } }, art: { picture: { kind: 'vault', path: 'strip.png' }, scale: 2, x: 0, y: 0 } }), (pixel) => hasRing(pixel) && isGreen(pixel(53, -30)));
    const pixel = view.at(1920, 288, { width: 2048, height: 576 });
    // From where it stands out above the ring down into the opening.
    const rows = Array.from({ length: 200 }, (_, i) => Array.from({ length: 128 }, (_column, dx) => pixel(dx, i - 180)).some(isGreen));
    expect(rows.slice(rows.indexOf(true), 150)).not.toContain(false);
  });

  it('keeps a ring one can see through as clear as it is, however little the view moved', async () => {
    view.looks.files.set('ring.png', redRing(0.36));
    await view.deepToken('glass', look({ background: null, over: null, art: { picture: { kind: 'vault', path: 'bar.png' }, scale: 0.5, x: 0, y: 0 } }), (pixel) => pixel(0, -85)[0] > pixel(0, -85)[1] + 60);
    let before = view.at(400, 400)(0, -85);
    for (let x = 402; x <= 600; x += 6) {
      const now = view.at(x, 400)(0, -85);
      expect(Math.abs(now[1] - before[1])).toBeLessThan(25);
      expect(now[1]).toBeGreaterThan(90);
      before = now;
    }
  });

  it('shows what an own ring has inside its opening', async () => {
    view.looks.files.set('ring.png', redRing(1, (context) => {
      context.fillStyle = '#ff0000';
      context.fillRect(118, 60, 20, 20);
    }));
    await view.deepToken('gem', look({ over: null }), hasRing);
    expect(isRed(view.at(400, 400)(0, -45))).toBe(true);
  });

  it('cuts its art by a ring\'s shape as the flat token does, however large the scene\'s rings are', async () => {
    view.looks.files.set('shape.png', picture(256, 256, (context) => context.fillRect(64, 32, 128, 192)));
    const ring = ownRing('ring.png', { opening: { x: 0, y: 0, radius: 0.5, reach: 0.75 }, shape: { kind: 'vault', path: 'shape.png' } });
    const reaches: number[] = [];
    for (const depth of [false, true]) {
      const group = await view[depth ? 'deepToken' : 'token'](`shaped${depth}`, look({ ring, over: null, depth }), hasRing);
      view.factory.createTokenRing(group, null, group.tokenSize * 1.5);
      // Until the picture of the shape is here its opening cuts the art round.
      await expect.poll(() => reach(view.at(400, 400))).toBe(reaches[0] ?? 49);
      expect(group.getChildByLabel(DEPTH_PART_LABEL, true) !== null).toBe(depth);
      reaches.push(reach(view.at(400, 400)));
      view.empty();
    }
    expect(reaches).toEqual([49, 49]);
  });

  it('shows no art through an opening closed to a point, as the flat token', async () => {
    const ring = ownRing('ring.png', { opening: { x: 1, y: 0, radius: 0.5 } });
    for (const depth of [false, true]) {
      await view.token(`closed${depth}`, look({ ring, over: null, background: null, depth }), (pixel) => isRed(pixel(-185, 0)));
      expect(isGreen(view.at(400, 400)(-100, 0))).toBe(false);
      view.empty();
    }
  });

  it('lights the walls that face the light, from the top left', async () => {
    await view.deepToken('walled', look({ over: null }), hasRing);
    /** The brightest of the wall seen beyond the inner edge of the ring, `side` of the middle. */
    const lit = (pixel: Pixels, side: 1 | -1): number => Math.max(...[1, 2, 3].map((d) => pixel(side * (69 - d) * 0.71, side * (69 - d) * 0.71)[0]));
    // Down to the right one sees the wall that faces up to the left, and the other way round.
    expect(lit(view.at(650, 650), 1)).toBeGreaterThan(lit(view.at(150, 150), -1) + 10);
  });

  it('never opens a gap between its art and the foot of the ring', async () => {
    view.looks.files.set('sheet.png', picture(256, 256, (context) => {
      context.fillStyle = '#00ff00';
      context.fillRect(0, 0, 256, 256);
    }));
    // No whole picture: its own art, which ends a little under the ring's inner edge.
    view.looks.files.set('bar.png', view.looks.files.get('sheet.png')!);
    await view.deepToken('sheet', look({ background: null, over: null, art: { picture: { kind: 'vault', path: 'bar.png' }, scale: 0.74, x: 0, y: 0 } }), (pixel) => hasRing(pixel) && isGreen(pixel(0, 40)));
    const pixel = view.at(1500, 400, { width: 1600 });
    for (let dx = -72; dx <= 72; dx++) expect(Math.min(...pixel(dx, 0)), `the map shows at ${dx}`).toBeLessThan(120);
  });

  it('lies in a thumbnail of the scene as the thumbnail shows it, wherever the view is', async () => {
    await view.deepToken('deep', look(), isWhole);
    const seen = [[0, 0], [3000, 0]].map(([x, y]) => {
      const texture = view.thumbnail(x!, y!);
      const { pixels, width } = view.renderer.extract.pixels({ target: texture });
      texture.destroy(true);
      return Array.from({ length: 190 }, (_, dx) => (400 * width + 400 + dx) * 4).filter((o) => isGreen([pixels[o]!, pixels[o + 1]!, pixels[o + 2]!])).length;
    });
    expect(seen[0]).toBeGreaterThan(50);
    expect(seen[1]).toBe(seen[0]);
  });

  it('shades an empty opening without a step', async () => {
    await view.deepToken('empty', look({ ring: shownBuiltInRing(IRON_RING_ID)!, background: null, over: null, art: { picture: { kind: 'vault', path: 'bar.png' }, scale: 0.5, x: 0, y: 0 } }), (pixel) => pixel(0, -85)[0] < 200 && pixel(0, 63)[0] < 250);
    const pixel = view.at(400, 400);
    // Up to just before the ring's inner edge, 67 points below the middle: its shadow alone.
    const across = Array.from({ length: 24 }, (_, i) => pixel(0, 40 + i)[0]);
    expect(across.at(-1)).toBeLessThan(across[0]! - 5);
    for (let i = 1; i < across.length; i++) expect(Math.abs(across[i]! - across[i - 1]!)).toBeLessThanOrEqual(12);
  });

  it('keeps the colour of art that rises over the ring all the way out', async () => {
    await view.deepToken('risen', look(), isWhole);
    const pixel = view.at(600, 400);
    const along = Array.from({ length: 60 }, (_, i) => pixel(40 + i, 0)[1]);
    expect(Math.min(...along)).toBeGreaterThan(Math.max(...along) - 25);
  });

  it('loses nothing of its art where a scene\'s rings are larger', async () => {
    const group = await view.deepToken('large', look(), isWhole);
    view.factory.createTokenRing(group, null, group.tokenSize * 1.5);
    const pixel = view.at(400, 400);
    expect(Array.from({ length: 100 }, (_, dx) => isGreen(pixel(dx, 0)))).not.toContain(false);
  });

  it('shows all that a painted mask lifts over the ring, inside its opening too', async () => {
    view.looks.files.set('ring.png', redRing(1, (context) => {
      context.fillStyle = '#ff0000';
      context.fillRect(150, 118, 20, 20);
    }));
    view.looks.files.set('mask.png', picture(256, 256, (context) => context.fillRect(0, 0, 256, 256)));
    await view.deepToken('painted', look({ over: { kind: 'mask', mask: { kind: 'vault', path: 'mask.png' } } }), (pixel) => hasRing(pixel) && isGreen(pixel(85, 0)));
    expect(isGreen(view.at(400, 400)(25, 0))).toBe(true);
  });

  it('draws consecutive 3D tokens in two passes each using only the shared shadow and body programs', async () => {
    for (let i = 0; i < 4; i++) {
      const group = await view.deepToken(`batch-${i}`, look(), isWhole);
      group.position.set(i * 10, 0);
    }
    const gl = view.renderer.gl;
    // Warm up once so any first-frame uploads are done before counting.
    view.at(400, 400);
    const draws = vi.spyOn(gl, 'drawElements');
    const programs = vi.spyOn(gl, 'useProgram');
    view.at(400, 400);
    try {
      expect(draws).toHaveBeenCalledTimes(8);
      expect(new Set(programs.mock.calls.map(([program]) => program)).size).toBeLessThanOrEqual(2);
    } finally {
      draws.mockRestore();
      programs.mockRestore();
    }
  });
});
