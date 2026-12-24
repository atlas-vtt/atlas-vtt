import { describe, expect, it, vi } from 'vitest';
import { stoppedTask } from '../../src/worker/protocol';
import { makeBook } from '../fixtures/pdf/makeBook';
import { diskWorld, sha256 } from '../support/diskWorld';
import { vaultFile } from '../support/importerRig';

describe('a book whose PDF is replaced by another PDF while it is open', () => {
  it('says it is missing without a failure, asks the worker for nothing it closed, and reads again once its PDF is back', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const own = (await makeBook()).bytes;
    const other = new Uint8Array([...own, ...new TextEncoder().encode('\n%another book\n')]);
    const disk = await diskWorld();
    disk.write('Books/Wardens.pdf', own);
    await disk.importer.addBook(vaultFile('Books/Wardens.pdf'), 'c1');
    const book = sha256(own);
    const job = disk.sessions.forBook(book);
    if (!job) throw new Error('The book did not open.');
    const page = (at: number): Promise<unknown> => job.document.pageImage(at, null, 0.5, new AbortController().signal);
    const place = (): unknown => disk.library.getSnapshot().books.find((each) => each.sha256 === book)?.pdf;
    await page(0);

    disk.write('Books/Wardens.pdf', other);
    const refused = await page(1).then(() => null, (error: unknown) => error);
    await vi.waitFor(() => expect(place()).toEqual({ kind: 'missing', was: 'Books/Wardens.pdf' }));
    const again = await page(2).then(() => null, (error: unknown) => error);
    expect([stoppedTask(refused), stoppedTask(again)]).toEqual([true, true]);

    disk.write('Books/Wardens.pdf', own);
    await vi.waitFor(() => expect(place()).toEqual({ kind: 'vault', path: 'Books/Wardens.pdf' }));
    await expect(page(3)).resolves.toMatchObject({ width: expect.any(Number) });
    expect(errors).not.toHaveBeenCalled();
  });
});
