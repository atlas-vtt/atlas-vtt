import { expect, it } from 'vitest';
import { inFileTurn } from '../../src/app/services/fileTurns';

it('runs the tasks of one file one after another, a failed one too, and those of others beside them', async () => {
  const log: string[] = [];
  let finish = (): void => undefined;
  const first = inFileTurn('a.webp', async () => {
    log.push('first');
    await new Promise<void>((resolve) => { finish = resolve; });
    throw new Error('Disk full');
  });
  const second = inFileTurn('a.webp', async () => { log.push('second'); return 2; });
  await inFileTurn('b.webp', async () => { log.push('other'); });
  expect(log).toEqual(['first', 'other']);
  finish();
  await expect(first).rejects.toThrow('Disk full');
  await expect(second).resolves.toBe(2);
  expect(log).toEqual(['first', 'other', 'second']);
});
