// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftPdfOf } from '../../src/book/pdfRecord';
import { t } from '../../src/i18n';
import { draftOf, withArt } from '../../src/scanJob/book/bookDraft';
import { NO_TEACHING } from '../../src/teach/bookTeaching';
import { fiveE, memoryAdapter } from '../scanJob/scanFixtures';
import { storeOn } from '../scanJob/scanJobFixtures';
import { info, SHA } from '../support/jobFixtures';
import { drawnName, mountPanel, shownTexts } from './tokensPanel';
import { BOOK_PATH, openTokenBook, PAGES } from './tokenBookRig';

afterEach(() => {
  vi.restoreAllMocks();
});

/** A plugin folder as a build that extracts left it: the book read, drafted with a statblock's art, and taught. */
async function extractedBefore(): Promise<ReturnType<typeof memoryAdapter>> {
  const disk = memoryAdapter();
  const books = storeOn(disk);
  const pdf = draftPdfOf(info(PAGES), 'Deep Dwellers.pdf', { kind: 'vault', path: BOOK_PATH });
  const statblocks = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];
  const draft = draftOf(pdf, statblocks, { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' });
  const [aboleth, goblin] = draft.statblocks;
  if (!aboleth || !goblin) throw new Error('The draft has no statblocks.');
  await books.drafts.write({ ...draft, collectionId: 'c1', statblocks: [withArt(aboleth, { kind: 'crop', crop: { page: 1, rect: [300, 80, 400, 180] } }), goblin] });
  await books.readings.write({ version: 1, pdf, reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks, skippedPages: [], progress: { kind: 'complete' } });
  await books.teachings.write({ sha256: SHA, teaching: { ...NO_TEACHING, boxes: [{ parts: [{ page: 1, rect: [36, 72, 300, 400] }] }] } });
  return disk;
}

/** The plugin folder's files that hold what extracting kept: every one but the books' list, the reader records and the drafts. */
function keptFiles(disk: ReturnType<typeof memoryAdapter>): Map<string, string> {
  return new Map([...disk.files].filter(([path]) => /\/(readings|teaching|recognitions?)\//.test(path)));
}

describe('a book an earlier build extracted, opened in a build that extracts no statblocks', () => {
  it('shows none of its statblocks, imports none of them, and keeps every one of them and its reading and teaching as they were', async () => {
    const disk = await extractedBefore();
    const kept = keptFiles(disk);
    expect(kept.size).toBe(2);
    const draftBefore = [...disk.files].find(([path]) => path.includes('/drafts/'))?.[1] ?? '';
    const rig = await openTokenBook(disk);
    const panel = mountPanel(rig);
    const { host } = panel;
    await panel.settle();

    rig.job.reader.edit({ type: 'toggleBookmark', page: 1 });
    panel.click(host.querySelector(`.asi-reader-bar [aria-label="${t('reader.side.show')}"]`));
    await panel.settle();
    // A book without an outline opens its side panel on its pages.
    panel.click([...host.querySelectorAll('.asi-reader-side__tabs button')].find((button) => button.textContent === t('reader.side.bookmarks')));
    await panel.settle();
    const read = shownTexts(document.body);

    panel.click(host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    panel.click([...host.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === t('book.next')));
    await panel.settle();
    panel.click(host.querySelector('.asi-book-marks__open'));
    await panel.settle();
    const tokens = shownTexts(document.body);
    expect(host.querySelectorAll('.asi-book-box, .asi-book-art-mark, .asi-book-card').length).toBe(0);

    // A square drawn above a statblock's box takes no name of it.
    panel.drag(host.querySelector('.asi-token-layer'), [10, 10], [140, 140]);
    await panel.settle();
    const drawnOn = rig.job.tokens?.store.getState().draft?.tokens[0]?.crop.page ?? -1;
    expect(host.querySelector<HTMLTextAreaElement>('.asi-token-cell__name')?.value).toBe(drawnName(rig.job, drawnOn));
    panel.click(host.querySelector('.asi-book-bar__import button'));
    await vi.waitFor(() => expect(rig.library.made).toHaveLength(1));
    await panel.settle();
    const imported = shownTexts(document.body);
    panel.unmount();
    await rig.sessions.dispose();

    // The bookmark is listed in both tabs, by its page alone.
    expect([read, tokens].map((texts) => texts.some((text) => text.includes(t('book.find.page', { page: 2 }))))).toEqual([true, true]);
    expect([...read, ...tokens, ...imported].filter((text) => /Aboleth|Goblin/.test(text))).toEqual([]);
    expect(rig.library.made.map((token) => token.name)).toEqual([drawnName(rig.job, drawnOn)]);
    expect([...rig.vault.files.keys()]).toEqual([]);
    expect(keptFiles(disk)).toEqual(kept);
    const draftAfter = [...disk.files].find(([path]) => path.includes('/drafts/'))?.[1] ?? '';
    const parts = (text: string): unknown => {
      const { statblocks, templateId, createMode, saveScope, folder } = JSON.parse(text) as Record<string, unknown>;
      return { statblocks, templateId, createMode, saveScope, folder };
    };
    expect(parts(draftAfter)).toEqual(parts(draftBefore));
  });
});
