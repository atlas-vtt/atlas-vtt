// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { onlineDataFile } from '../../src/app/online/gm/onlineData';
import { createInMemoryApp } from '../mocks/inMemoryVault';

it('keeps online play\'s data where a hard stop cuts its write: the next start reads what was there before', async () => {
  const { app, files } = createInMemoryApp();
  const data = onlineDataFile(app);
  await data.write({ playMode: 'table', reportErrors: true });

  // The process is stopped while the file is written: what was written of it stays, and nothing after it runs.
  const write = app.vault.adapter.write.getMockImplementation()!;
  app.vault.adapter.write = vi.fn(async (path: string, text: string) => {
    if (!path.includes('online.json')) return write(path, text);
    files.set(path, '');
    throw new Error('killed');
  });
  await data.write({ playMode: 'remote', reportErrors: false }).catch(() => undefined);
  app.vault.adapter.write = vi.fn(write);

  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(await onlineDataFile(app).read()).toEqual({ playMode: 'table', reportErrors: true });
  expect(errors).not.toHaveBeenCalled();
});
