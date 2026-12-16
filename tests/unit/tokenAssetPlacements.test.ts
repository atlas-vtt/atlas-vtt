import { expect, it, vi } from 'vitest';
import { findTokenPlacements, removeTokenPlacements } from '../../src/app/services/tokenAssetPlacements';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const map = (tokens: Record<string, { id: string; imagePath: string }>) =>
  JSON.stringify({ version: 4, state: { objects: { tokens } } });

it('finds maps placing the image and strips those tokens from closed maps', async () => {
  const { app, files } = createInMemoryApp({
    files: {
      'a.atlasmap': map({ t1: { id: 't1', imagePath: 'goblin.webp' }, t2: { id: 't2', imagePath: 'orc.webp' } }),
      'b.atlasmap': map({ t3: { id: 't3', imagePath: 'orc.webp' } }),
    },
  });
  app.workspace = { getLeavesOfType: () => [] } as any;

  const placements = await findTokenPlacements(app as any, ['goblin.webp']);
  expect(placements.map((f) => f.path)).toEqual(['a.atlasmap']);

  await removeTokenPlacements(app as any, placements, ['goblin.webp']);
  expect(Object.keys(JSON.parse(files.get('a.atlasmap')!).state.objects.tokens)).toEqual(['t2']);
  expect(files.get('b.atlasmap')).toBe(map({ t3: { id: 't3', imagePath: 'orc.webp' } }));
});

it('takes the auras of the tokens it strips from a closed map along, and leaves every other measurement', async () => {
  const measures = {
    a: { id: 'a', kind: 'measure', shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], follows: 't1', aura: 10 },
    b: { id: 'b', kind: 'measure', shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], follows: 't2', aura: 10 },
    c: { id: 'c', kind: 'measure', shape: 'ruler', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }] },
  };
  const tokens = { t1: { id: 't1', imagePath: 'goblin.webp' }, t2: { id: 't2', imagePath: 'orc.webp' } };
  const { app, files } = createInMemoryApp({ files: { 'a.atlasmap': JSON.stringify({ version: 4, state: { objects: { tokens, measures } } }) } });
  app.workspace = { getLeavesOfType: () => [] } as any;
  await removeTokenPlacements(app as any, await findTokenPlacements(app as any, ['goblin.webp']), ['goblin.webp']);
  expect(Object.keys(JSON.parse(files.get('a.atlasmap')!).state.objects.measures)).toEqual(['b', 'c']);
});

it('rewrites closed maps side by side, so a slow one holds up no other', async () => {
  const goblin = map({ t1: { id: 't1', imagePath: 'goblin.webp' } });
  const { app, files } = createInMemoryApp({ files: { 'a.atlasmap': goblin, 'b.atlasmap': goblin } });
  app.workspace = { getLeavesOfType: () => [] } as any;
  const process = vi.mocked(app.vault.process).getMockImplementation()!;
  let letFirstFinish = (): void => undefined;
  const firstHeld = new Promise<void>((resolve) => { letFirstFinish = resolve; });
  let started = 0;
  vi.mocked(app.vault.process).mockImplementation(async (file, fn) => {
    started += 1;
    // The first rewrite finishes only once another has started beside it.
    if (started === 1) await firstHeld;
    else letFirstFinish();
    return process(file, fn);
  });

  const outcome = await Promise.race([
    removeTokenPlacements(app as any, await findTokenPlacements(app as any, ['goblin.webp']), ['goblin.webp']).then(() => 'done'),
    new Promise((resolve) => { setTimeout(() => resolve('held up'), 500); }),
  ]);
  letFirstFinish();

  expect(outcome).toBe('done');
  expect([files.get('a.atlasmap'), files.get('b.atlasmap')].map((text) => Object.keys(JSON.parse(text!).state.objects.tokens))).toEqual([[], []]);
});
