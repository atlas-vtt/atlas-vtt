import { afterEach, expect, it } from 'vitest';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';

const FOLDER = 'atlas-vtt/rings';
const libraries: RingLibrary[] = [];
afterEach(() => {
  for (const library of libraries.splice(0)) library.destroy();
});

const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer;

it('gives an own ring new pictures under new names, takes an optional one away, and trashes what no ring names any more', async () => {
  const { app, files } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  const added = await library.add(
    { name: 'Gold', picture: 'ring.png', background: 'back.png', opening: { x: 0, y: 0, radius: 0.7 }, span: 1, colouring: 'recolour' },
    { 'ring.png': bytes('old ring'), 'back.png': bytes('old back') },
  );
  const id = added.ring.id;
  const oldPicture = `${FOLDER}/${added.ring.picture}`;
  const oldBackground = `${FOLDER}/${added.ring.background!}`;

  await library.replace(id, { name: 'Gilded', span: 1.4 }, { picture: { name: 'ring.webp', data: bytes('new ring') }, background: null });

  const now = library.get(id)!;
  expect(now.ring).toMatchObject({ id, name: 'Gilded', span: 1.4 });
  expect(now.ring.background).toBeUndefined();
  expect(now.ring.picture).not.toBe(added.ring.picture);
  expect(files.get(`${FOLDER}/${now.ring.picture}`)).toBe('new ring');
  expect(files.has(oldPicture)).toBe(false);
  expect(files.has(oldBackground)).toBe(false);
  await expect(library.replace('atlas:iron', {}, {})).rejects.toThrow('cannot be changed');
  await expect(library.replace(id, {}, { picture: null })).rejects.toThrow('cannot be changed');
});
