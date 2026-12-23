import { afterEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';

const FOLDER = 'atlas-vtt/rings';
const ringFile = (id: string, fields: Record<string, unknown> = {}): string =>
  JSON.stringify({ format: 1, id, name: id, picture: `${id}.webp`, opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2, colouring: 'recolour', ...fields }, null, 2);

const libraries: RingLibrary[] = [];
afterEach(() => {
  for (const library of libraries.splice(0)) library.destroy();
});

async function loaded(files: Record<string, string> = {}): Promise<{ library: RingLibrary } & ReturnType<typeof createInMemoryApp>> {
  const vault = createInMemoryApp({ files });
  const library = RingLibrary.forApp(vault.app);
  libraries.push(library);
  await library.load();
  return { library, ...vault };
}

const ids = (library: RingLibrary): string[] => library.list().map(({ ring }) => ring.id);
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the ring library', () => {
  it('offers the built-in rings first, then the vault\'s own by name, each once its picture is there', async () => {
    const { library } = await loaded({
      [`${FOLDER}/ring_b.json`]: ringFile('ring_b', { name: 'Brambles' }), [`${FOLDER}/ring_b.webp`]: 'b',
      [`${FOLDER}/ring_a.json`]: ringFile('ring_a', { name: 'Ashes' }), [`${FOLDER}/ring_a.webp`]: 'a',
      [`${FOLDER}/ring_c.json`]: ringFile('ring_c', { name: 'Coals' }),
    });
    expect(ids(library)).toEqual(['atlas:iron', 'atlas:iron-slim', 'atlas:wood', 'atlas:wood-slim', 'atlas:oak', 'ring_a', 'ring_b']);
    expect(library.get('ring_a')?.shown).toMatchObject({ builtIn: false, picture: { kind: 'vault', path: `${FOLDER}/ring_a.webp` }, span: 1.2, recolours: true });
    expect(library.get('ring_c')).toBeNull();
    expect(library.get('atlas:oak')).toMatchObject({ builtIn: true, readOnly: true, shown: { picture: { kind: 'built-in', ringId: 'atlas:oak' } } });
  });

  it('follows what sync brings, changes and takes away, naming the rings that changed', async () => {
    const { library, files, emit } = await loaded({ [`${FOLDER}/ring_a.json`]: ringFile('ring_a') });
    const changes: string[][] = [];
    library.onChange((changed) => changes.push([...changed]));

    // The record came first; the ring shows once its picture is there too.
    files.set(`${FOLDER}/ring_a.webp`, 'a');
    emit('create', new TFile(`${FOLDER}/ring_a.webp`));
    expect(ids(library)).toContain('ring_a');

    files.set(`${FOLDER}/ring_a.json`, ringFile('ring_a', { span: 2 }));
    emit('modify', new TFile(`${FOLDER}/ring_a.json`));
    await settle();
    expect(library.get('ring_a')?.shown.span).toBe(2);

    files.delete(`${FOLDER}/ring_a.json`);
    emit('delete', new TFile(`${FOLDER}/ring_a.json`));
    expect(library.get('ring_a')).toBeNull();
    expect(changes).toEqual([['ring_a'], ['ring_a'], ['ring_a']]);
  });

  it('adds a ring as its pictures beside one file named by its id', async () => {
    const { library, files } = await loaded();
    const added = await library.add(
      { name: 'Fire', picture: 'fire.webp', animation: 'fire.webm', opening: { x: 0, y: 0, radius: 0.6 }, span: 1.5, colouring: 'none' },
      { 'fire.webp': new Uint8Array([1]).buffer, 'fire.webm': new Uint8Array([2]).buffer },
    );
    const { id } = added.ring;
    expect(id).toMatch(/^ring_/);
    expect(added.ring).toMatchObject({ name: 'Fire', picture: `${id}-fire.webp`, animation: `${id}-fire.webm` });
    expect(JSON.parse(files.get(`${FOLDER}/${id}.json`)!)).toMatchObject({ format: 1, id, picture: `${id}-fire.webp`, colouring: 'none' });
    expect(files.has(`${FOLDER}/${id}-fire.webm`)).toBe(true);
    expect(ids(library)).toContain(id);
  });

  it('changes a ring on what its file holds, keeping a newer Atlas\'s fields, and never a built-in or a newer file', async () => {
    const { library, files } = await loaded({
      [`${FOLDER}/ring_a.json`]: ringFile('ring_a', { glow: 3 }), [`${FOLDER}/ring_a.webp`]: 'a',
      [`${FOLDER}/ring_n.json`]: ringFile('ring_n', { format: 2 }), [`${FOLDER}/ring_n.webp`]: 'n',
    });
    library.update('ring_a', { name: 'Ashes', span: 1.6 });
    await library.flush();
    expect(JSON.parse(files.get(`${FOLDER}/ring_a.json`)!)).toMatchObject({ name: 'Ashes', span: 1.6, glow: 3, picture: 'ring_a.webp' });
    expect(library.get('ring_a')?.ring.name).toBe('Ashes');

    expect(library.get('ring_n')?.readOnly).toBe(true);
    expect(() => library.update('ring_n', { name: 'x' })).toThrow();
    expect(() => library.update('atlas:iron', { name: 'x' })).toThrow();
  });

  it('puts a deleted ring in the trash with the pictures no other ring names', async () => {
    const { library, app, files } = await loaded({
      [`${FOLDER}/ring_a.json`]: ringFile('ring_a', { background: 'shared.webp' }), [`${FOLDER}/ring_a.webp`]: 'a',
      [`${FOLDER}/ring_b.json`]: ringFile('ring_b', { background: 'shared.webp' }), [`${FOLDER}/ring_b.webp`]: 'b',
      [`${FOLDER}/shared.webp`]: 's',
    });
    const trashed = vi.mocked(app.fileManager.trashFile);
    await library.remove('ring_a');
    expect(trashed.mock.calls.map(([file]) => file.path).sort()).toEqual([`${FOLDER}/ring_a.json`, `${FOLDER}/ring_a.webp`]);
    expect(files.has(`${FOLDER}/shared.webp`)).toBe(true);
    expect(library.get('ring_a')).toBeNull();
  });
});
