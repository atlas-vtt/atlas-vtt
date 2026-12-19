import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TokenLibrary } from '../../src/atlas/atlasLibrary';
import { memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { appWithPictures, atlasTokens, type AtlasTokens } from './atlasTokens';
import { openBook } from './tokenBookRig';
import { draw, importInto } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** How the import is cut off at its second token: before Atlas is asked to make it, or once Atlas made it and before the importer heard. */
type Cut = 'before' | 'after';

/** The plugin's folder as a crash leaves it: what was written by then, and nothing written after. */
function copyOf(disk: ReturnType<typeof memoryAdapter>): ReturnType<typeof memoryAdapter> {
  const copy = memoryAdapter();
  for (const [path, text] of disk.files) copy.files.set(path, text);
  for (const [path, data] of disk.binary) copy.binary.set(path, data);
  return copy;
}

/**
 * Imports three tokens of a book into Monsters, cuts the import off at its second (`cut`), and opens the book again over
 * the plugin's folder as the crash left it; resolves with the tokens of Monsters once that second import ended.
 */
async function importCutOff(atlas: AtlasTokens, cut: Cut): Promise<string[]> {
  const { app } = appWithPictures(memoryApp());
  const disk = memoryAdapter();
  let reached: () => void = () => undefined;
  const second = new Promise<void>((resolve) => { reached = resolve; });
  const cutting: TokenLibrary = {
    ...atlas,
    create: async (token) => {
      if (token.name !== 'Token 2') return atlas.create(token);
      if (cut === 'after') await atlas.create(token);
      reached();
      return new Promise(() => undefined);
    },
  };
  const before = await openBook({ library: cutting, app, disk });
  const work = before.job.open();
  draw(work, 'Token 1', 'Token 2', 'Token 3');
  // The tokens were drawn a while before the import: their draft is on disk.
  await work.book.flush();
  void importInto(work, 'c1');
  await second;
  const after = await openBook({ library: atlas, app, disk: copyOf(disk) });
  await importInto(after.job.open(), 'c1');
  await after.sessions.dispose();
  return [...atlas.held.values()].filter((token) => token.collectionId === 'c1').map((token) => token.name).sort();
}

describe('an import of tokens cut off by a crash', () => {
  it('makes no token again that it made before the crash, imported again', async () => {
    const atlas = atlasTokens(new Map());
    expect(await importCutOff(atlas, 'before')).toEqual(['Token 1', 'Token 2', 'Token 3']);
  });

  it('takes in the token Atlas made as it was cut off, and makes it no second time', async () => {
    const atlas = atlasTokens(new Map());
    expect(await importCutOff(atlas, 'after')).toEqual(['Token 1', 'Token 2', 'Token 3']);
  });

  it('leaves the user\'s own token of the same name alone, made before the import', async () => {
    const atlas = atlasTokens(new Map());
    const own = atlas.own('c1', 'Token 2');
    expect(await importCutOff(atlas, 'before')).toEqual(['Token 1', 'Token 2', 'Token 2', 'Token 3']);
    expect(atlas.held.get(own)?.picture).toBe('framed(the user\'s own)');
  });
});
