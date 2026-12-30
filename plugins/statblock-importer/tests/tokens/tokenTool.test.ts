// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { BookTeacher } from '../../src/teach/BookTeacher';
import { EXTRACTION_WORDS, drawnName, mountPanel, shownTexts, type MountedPanel } from './tokensPanel';
import { openTokenBook, type TokenBookRig } from './tokenBookRig';

/** The worker's methods that only reading, teaching or recognising a book for statblocks asks for; its text layer serves Read's search too. */
const EXTRACTION_METHODS = ['read-text', 'teach-text', 'scan-gray'];

/** Every method of the teacher, watched: a book that makes tokens alone calls none. */
function watchTeacher(): ReturnType<typeof vi.spyOn>[] {
  const prototype = BookTeacher.prototype as unknown as Record<string, () => unknown>;
  return Object.getOwnPropertyNames(BookTeacher.prototype)
    .filter((name) => name !== 'constructor' && typeof Object.getOwnPropertyDescriptor(BookTeacher.prototype, name)?.value === 'function')
    .map((name) => vi.spyOn(prototype, name));
}

const buttonNamed = (root: ParentNode, name: string): HTMLButtonElement | undefined => [...root.querySelectorAll('button')].find((button) => button.textContent === name || button.getAttribute('aria-label') === name);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a book in a build that extracts no statblocks', () => {
  it('reads, makes a token, imports it into the chosen collection and takes it back, and nothing of extraction runs or shows', async () => {
    const teacher = watchTeacher();
    const rig: TokenBookRig = await openTokenBook();
    const readPages = vi.spyOn(rig.job.document, 'readPages');
    const panel: MountedPanel = mountPanel(rig);
    const { host } = panel;
    const seen: string[] = [];
    const look = (): void => {
      seen.push(...shownTexts(document.body));
    };
    await panel.settle();
    look();

    // The book opens reading; its one tool makes tokens.
    const tools = [...host.querySelectorAll('.asi-reader-tools button')];
    expect([host.querySelector('.asi-reader-page') !== null, tools.map((each) => [each.getAttribute('aria-label'), each.getAttribute('aria-pressed')])]).toEqual([true, [[t('reader.tool.tokens'), 'false']]]);
    panel.click(tools[0]);
    await panel.settle();
    look();

    // The tool draws on the reader's pages; its list stands in its own panel at the right, with its count and Import at
    // its foot, and the side panel stays.
    const panelOf = host.querySelector('.asi-reader-end.asi-token-side');
    expect([tools[0]?.getAttribute('aria-pressed'), host.querySelector('.asi-reader-page .asi-token-layer')?.getAttribute('data-drawing'), panelOf !== null, panelOf?.querySelector('.asi-token-foot .asi-token-count')?.textContent, panelOf?.querySelector('.asi-token-foot .asi-book-bar__import') !== null, host.querySelector('.asi-reader-side') !== null]).toEqual(['true', 'crop', true, t('tokens.count', { count: 0 }), true, true]);
    expect(buttonNamed(host, t('book.next')) !== undefined).toBe(true);
    expect(host.querySelectorAll('.asi-book-bar__mode, .asi-book-bar__add, .asi-book-bar__tick-all, .asi-book-bar__more, .asi-book-bar__teach, .asi-header__recognition, .asi-find-start, .asi-book-box, .asi-book-card').length).toBe(0);

    panel.click(buttonNamed(host, t('book.next')));
    await panel.settle();
    // The cover stands alone; the next spread starts on the second page.
    expect(rig.job.reader.store.getState().page).toBe(1);

    panel.drag(host.querySelector('.asi-token-layer'), [20, 20], [200, 300]);
    await panel.settle();
    const name = host.querySelector<HTMLTextAreaElement>('.asi-token-row__name');
    expect(name?.value).toBe(drawnName(rig.job, 1));
    panel.type(name, 'Gnoll');
    await panel.settle();
    look();

    panel.click(host.querySelector('.asi-book-bar__import button'));
    await panel.settle();
    const dialog = document.body.querySelector('.asi-book-save-dialog');
    expect([dialog?.querySelector('.asi-book-save__scope'), dialog?.querySelector('.asi-select') !== null]).toEqual([null, true]);
    look();
    panel.click(dialog && buttonNamed(dialog, t('book.import')));
    await vi.waitFor(() => expect(rig.library.made).toHaveLength(1));
    await panel.settle();
    look();
    expect(rig.library.made.map(({ name: made, collectionId, image }) => [made, collectionId, image])).toEqual([['Gnoll', 'c1', 'square']]);
    expect(host.textContent).toContain(t('book.saved.tokensTitle', { count: 1 }));

    panel.click(buttonNamed(host, t('undo.confirm')));
    await panel.settle();
    look();
    const undo = document.body.querySelector('.asi-scan-undo')?.closest('[role="dialog"]') ?? document.body;
    panel.click(undo.querySelector('.btn--destructive') ?? [...undo.querySelectorAll('button')].filter((button) => button.textContent === t('undo.confirm')).at(-1));
    await vi.waitFor(() => expect(rig.library.removed).toEqual([['t1']]));
    await panel.settle();
    look();

    expect(rig.job.extraction).toBeNull();
    panel.unmount();
    await rig.sessions.dispose();

    // What was looked at: the tool, the token, the import's dialog, what it made and its undo.
    expect([t('reader.tool.tokens'), 'Gnoll', t('book.saveDialog.title'), t('book.saved.tokensTitle', { count: 1 }), t('tokens.undo.hint')].filter((text) => !seen.some((each) => each.includes(text)))).toEqual([]);
    expect(seen.filter((text) => EXTRACTION_WORDS.test(text))).toEqual([]);
    expect(rig.asked.filter((method) => EXTRACTION_METHODS.includes(method))).toEqual([]);
    expect(readPages.mock.calls.length).toBe(0);
    expect(teacher.filter((spy) => spy.mock.calls.length > 0)).toEqual([]);
  });

  it('opens on Read, whose search is of pages and text', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    await panel.settle();
    panel.click(panel.host.querySelector(`[aria-label="${t('book.find.label', { key: 'Ctrl+F' })}"]`) ?? panel.host.querySelector('.asi-book-find button'));
    await panel.settle();
    expect(panel.host.querySelector('input[placeholder]')?.getAttribute('placeholder')).toBe(t('tokens.findPlaceholder'));
    panel.unmount();
    await rig.sessions.dispose();
  });
});
