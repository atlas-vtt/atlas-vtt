import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { importRings, type Measure } from '../../../src/app/ringPanel/import/importRings';
import { importNotice } from '../../../src/app/ringPanel/useRingImport';
import { readFoundrySet, foundrySpan } from '../../../src/app/ringPanel/import/foundryRingSet';

const libraries: RingLibrary[] = [];
afterEach(() => {
  for (const library of libraries.splice(0)) library.destroy();
});

const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0));
/** A still PNG's head: signature, then its image data. */
const png = (): Uint8Array => new Uint8Array([0x89, ...ascii('PNG'), 13, 10, 26, 10, 0, 0, 0, 0, ...ascii('IDAT'), 0, 0, 0, 0]);
/** A PNG's head as far as its size, 4 pixels a side. */
const sizedPng = (): Uint8Array => new Uint8Array([0x89, ...ascii('PNG'), 13, 10, 26, 10, 0, 0, 0, 13, ...ascii('IHDR'), 0, 0, 0, 4, 0, 0, 0, 4, 8, 6, 0, 0, 0]);
/** An animated WebP's head: its extended header with the animation flag. */
const animatedWebp = (): Uint8Array => new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8X'), 10, 0, 0, 0, 0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const file = (name: string, bytes: Uint8Array | string = png()): File => new File([bytes], name);

const found = { found: { opening: { x: 0, y: -0.05, radius: 0.62 }, span: 1.3 } };

async function setup(): Promise<{ app: ReturnType<typeof createInMemoryApp>['app']; files: Map<string, unknown>; library: RingLibrary }> {
  const vault = createInMemoryApp();
  const library = RingLibrary.forApp(vault.app);
  libraries.push(library);
  await library.load();
  return { app: vault.app, files: vault.files, library };
}

describe('importing rings', () => {
  it('makes a ring of every picture with an opening, and tells each that is none with its reason, without stopping', async () => {
    const { app, library } = await setup();
    const measure = vi.fn<Measure>(async ({ picture }) => ((picture as File).name === 'solid.png' ? { found: null } : found));
    const progress = vi.fn();
    const outcome = await importRings(app, [file('Gold rim.png'), file('photo.jpg'), file('solid.png'), file('notes.txt'), file('Silver.webp')], measure, progress);

    expect(outcome.refused).toEqual([
      { name: 'photo.jpg', reason: 'noTransparency' },
      { name: 'solid.png', reason: 'noOpening' },
      { name: 'notes.txt', reason: 'notPicture' },
    ]);
    expect(outcome.added).toHaveLength(2);
    const gold = library.get(outcome.added[0]!)!;
    expect(gold.ring).toMatchObject({ name: 'Gold rim', opening: { x: 0, y: -0.05, radius: 0.62 }, span: 1.3, colouring: 'recolour' });
    expect(gold.ring.animation).toBeUndefined();
    expect(progress).toHaveBeenLastCalledWith(5, 5);
    expect(importNotice(outcome)).toBe('Imported 2 rings. Not imported: photo.jpg (no transparency), solid.png (no opening found), and notes.txt (not a ring picture).');
  });

  it('keeps a moving picture as the ring\'s animation, its first frame made the still', async () => {
    const { app, library, files } = await setup();
    const still = new Blob(['first frame']);
    const measure = vi.fn<Measure>(async () => ({ ...found, still }));
    const outcome = await importRings(app, [file('Flames.webp', animatedWebp())], measure, () => undefined);

    expect(measure).toHaveBeenCalledWith(expect.objectContaining({ still: true }));
    const flames = library.get(outcome.added[0]!)!.ring;
    expect(flames.picture).toMatch(/still\.webp$/);
    expect(flames.animation).toMatch(/animation\.webp$/);
    expect(files.has(`atlas-vtt/rings/${flames.picture}`)).toBe(true);
    expect(files.has(`atlas-vtt/rings/${flames.animation}`)).toBe(true);
  });

  it('names every picture by what its bytes are, which players\' asset store holds it to', async () => {
    const { app, library } = await setup();
    // A browser hands a video's first frame over as a PNG, and a download may be named for another format than it is.
    const measure: Measure = async () => ({ ...found, still: new Blob([sizedPng()]) });
    const outcome = await importRings(app, [file('Flames.webp', animatedWebp()), file('Misnamed.webp', sizedPng())], measure, () => undefined);
    const [flames, misnamed] = outcome.added.map((id) => library.get(id)!.ring);
    expect(flames!.picture).toMatch(/still\.png$/);
    expect(flames!.animation).toMatch(/animation\.webp$/);
    expect(misnamed!.picture).toMatch(/ring\.png$/);
  });

  it('writes the shape where the opening is clearly no circle', async () => {
    const { app, library } = await setup();
    const measure: Measure = async () => ({ found: { ...found.found, shape: new Blob(['mask']) } });
    const outcome = await importRings(app, [file('Shield.png')], measure, () => undefined);
    expect(library.get(outcome.added[0]!)!.ring.shape).toMatch(/shape\.png$/);
  });

  it('makes one ring of a Foundry ring set, its sheet\'s ring for one square cut out with its background', async () => {
    const { app, library } = await setup();
    const json = JSON.stringify({
      frames: {
        'med-ring-bkg': { frame: { x: 0, y: 0, w: 512, h: 512 } },
        'med-ring': { frame: { x: 512, y: 0, w: 512, h: 512 }, gridTarget: 1, ringThickness: 0.12 },
        'lrg-ring': { frame: { x: 1024, y: 0, w: 1024, h: 1024 }, gridTarget: 2, ringThickness: 0.12 },
      },
      meta: { image: 'example-rings.webp' },
    });
    const measure = vi.fn<Measure>(async () => ({ found: { opening: { x: 0, y: 0, radius: 0.665 }, span: 1.2 }, still: new Blob(['ring']), background: new Blob(['bkg']) }));
    const outcome = await importRings(app, [file('example-rings.json', json), file('example-rings.webp')], measure, () => undefined);

    expect(outcome).toMatchObject({ refused: [] });
    expect(measure).toHaveBeenCalledWith(expect.objectContaining({ crop: { x: 512, y: 0, w: 512, h: 512 }, background: { x: 0, y: 0, w: 512, h: 512 } }));
    const ring = library.get(outcome.added[0]!)!.ring;
    expect(ring.name).toBe('example-rings');
    expect(ring.span).toBeCloseTo(foundrySpan(0.12));
    expect(ring.background).toMatch(/background\.webp$/);
  });

  it('says so where a ring set\'s sheet is missing', async () => {
    const { app } = await setup();
    const json = JSON.stringify({ frames: { 'med-ring': { frame: { x: 0, y: 0, w: 512, h: 512 } } }, meta: { image: 'sheet.webp' } });
    const outcome = await importRings(app, [file('set.json', json)], vi.fn(), () => undefined);
    expect(outcome).toEqual({ added: [], refused: [{ name: 'set.json', reason: 'noSheet' }] });
  });
});

describe('a Foundry ring set read', () => {
  it('picks the frame nearest to one square, the larger on a tie, with its background', () => {
    const set = readFoundrySet({ frames: {
      'sm-ring': { frame: { x: 0, y: 0, w: 256, h: 256 }, gridTarget: 0.5 },
      'a-ring': { frame: { x: 0, y: 0, w: 400, h: 400 }, gridTarget: 1.5, ringThickness: 0.1 },
      'b-ring': { frame: { x: 9, y: 0, w: 500, h: 500 }, gridTarget: 0.5 },
      'a-ring-bkg': { frame: { x: 1, y: 2, w: 400, h: 400 } },
    } });
    expect(set).toEqual({ ring: { ring: { x: 0, y: 0, w: 400, h: 400 }, thickness: 0.1, background: { x: 1, y: 2, w: 400, h: 400 } } });
  });

  it('is no ring set without a ring frame', () => {
    expect(readFoundrySet({ frames: { 'a-ring-bkg': { frame: { x: 0, y: 0, w: 1, h: 1 } } } })).toBeNull();
    expect(readFoundrySet({ name: 'notes' })).toBeNull();
  });
});
