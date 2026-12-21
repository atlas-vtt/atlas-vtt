import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { Rect } from '../../src/panels/panelGeometry';
import { layerBooks, type LayerBooks } from '../support/layerBooks';

/**
 * A floating panel of the real layer that grew by the token panel as the token tool came on, then was resized or moved
 * by the GM while the tool was on: as the tool goes, it gives back the token panel's width alone, from where the GM left
 * it, and keeps the rest of what the GM did.
 */

const OPENED: Rect = { x: 40, y: 60, width: 900, height: 640 };
const TOKEN_PANEL = 264;

let books: LayerBooks | null = null;

beforeAll(async () => {
  await page.viewport(1600, 900);
});

afterEach(async () => {
  await books?.dispose();
  books = null;
});

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

/** The panel's box in the layer as its record keeps it. */
function rectOf(at: LayerBooks): Rect | undefined {
  return at.at.layer.store.getSnapshot().panels[0]?.rect;
}

describe('a panel resized while the token tool widened it', () => {
  for (const [name, resized] of [
    ['wider', { x: 40, y: 60, width: 1300, height: 640 }],
    ['narrower', { x: 40, y: 60, width: 1000, height: 600 }],
    ['moved', { x: 220, y: 120, width: 900 + TOKEN_PANEL, height: 640 }],
  ] as const) {
    it(`keeps what the GM did and gives back the token panel's width as the tool goes, ${name}`, async () => {
      books = await layerBooks(['Book']);
      const [book] = books.books;
      if (!book) throw new Error('no book');
      const { frame } = await book.open(OPENED);
      const tool = (): HTMLElement => frame.querySelector<HTMLElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)!;
      await userEvent.click(tool());
      await wait(400);
      const grown = rectOf(books);
      const id = books.at.layer.store.getSnapshot().panels[0]?.id ?? -1;
      // As the GM's drag of an edge or of the top row ends.
      act(() => books?.at.layer.store.dispatch({ type: 'rect', id, rect: resized }));
      await wait(300);
      await userEvent.click(tool());
      await wait(400);
      expect([grown, rectOf(books)]).toEqual([{ ...OPENED, width: OPENED.width + TOKEN_PANEL }, { ...resized, width: resized.width - TOKEN_PANEL }]);
    });
  }
});
