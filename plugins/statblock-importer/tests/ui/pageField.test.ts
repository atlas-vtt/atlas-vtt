// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook } from '../tokens/tokenBookRig';
import { mountPanel, type MountedPanel } from '../tokens/tokensPanel';

/** The page label in the book's bar, which a press turns into a field to type a page in. */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function panelOnBook(): Promise<{ panel: MountedPanel; page: () => number }> {
  const vault = memoryApp();
  const rig = await openBook({ library: tokenLibrary(), app: vault.app });
  const panel = mountPanel({ job: rig.job, vault });
  await panel.settle();
  return { panel, page: () => rig.job.reader.store.getState().page };
}

const label = (panel: MountedPanel): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>('button.asi-book-bar__where');
const fieldOf = (panel: MountedPanel): HTMLInputElement | null => panel.host.querySelector<HTMLInputElement>('.asi-book-bar__page-field');

/** Types `text` in the field, then presses `key` in it. */
async function typeIn(panel: MountedPanel, text: string, key: string): Promise<void> {
  const field = fieldOf(panel);
  panel.type(field, text);
  act(() => void field?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await panel.settle();
}

describe('the page label in the bar', () => {
  it('turns into a field holding the page in view, named as the way to go to a page', async () => {
    const { panel, page } = await panelOnBook();
    panel.click(label(panel));
    await panel.settle();
    const field = fieldOf(panel);
    expect([field?.value, field?.getAttribute('aria-label'), document.activeElement === field]).toEqual([String(page() + 1), t('book.goToPage'), true]);
  });

  it('goes to the page typed on Enter, a number or "p. n", and gives the label back', async () => {
    const { panel, page } = await panelOnBook();
    panel.click(label(panel));
    await typeIn(panel, '5', 'Enter');
    const first = page();
    panel.click(label(panel));
    await typeIn(panel, 'p. 2', 'Enter');
    expect([first, page(), fieldOf(panel), label(panel) !== null]).toEqual([4, 1, null, true]);
  });

  it('is given up on Escape, and a page past the book goes nowhere', async () => {
    const { panel, page } = await panelOnBook();
    const before = page();
    panel.click(label(panel));
    await typeIn(panel, '5', 'Escape');
    panel.click(label(panel));
    await typeIn(panel, '999', 'Enter');
    expect([page(), fieldOf(panel)]).toEqual([before, null]);
  });
});
