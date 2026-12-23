// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { appWithPictures, atlasTokens } from './atlasTokens';
import { mountPanel } from './tokensPanel';
import { openBook } from './tokenBookRig';
import { draw, importInto } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a book imported before the importer was restarted', () => {
  it('keeps its tokens tied, and offers no Undo import, whose record lived only with the session', async () => {
    const disk = memoryAdapter();
    const { app, pictures } = appWithPictures(memoryApp());
    const atlas = atlasTokens(pictures);
    const before = await openBook({ library: atlas, app, disk });
    const work = before.job.open();
    draw(work, 'Token 1');
    await importInto(work, 'c1');
    expect(work.store.getState().lastImport).not.toBeNull();
    await before.sessions.dispose();

    const after = await openBook({ library: atlas, app, disk });
    const panel = mountPanel({ job: after.job, vault: { app } });
    await panel.settle();
    panel.click(panel.host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    panel.click(panel.host.querySelector(`[aria-label="${t('book.import.more')}"]`));
    const offered = ((await import('obsidian')).Menu as unknown as { shown: { items: { title: string }[] } | null }).shown?.items.map((item) => item.title) ?? [];
    expect([after.job.tokens?.store.getState().draft?.library.length, after.job.tokens?.store.getState().lastImport, offered]).toEqual([1, null, [t('book.import.options')]]);
    panel.unmount();
    await after.sessions.dispose();
  });
});
