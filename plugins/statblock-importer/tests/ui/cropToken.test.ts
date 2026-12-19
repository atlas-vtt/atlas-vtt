// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import type { TokenRing } from '../../src/atlas/tokenRing';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { CropToken, TokenRingPicture } from '../../src/ui/scan/book/CropToken';
import { atlasWith, bookPdf, tokenLibrary } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const RING: TokenRing = { opening: { x: 0.5, y: 0.375, radius: 0.25 }, outer: { x: 0.5, y: 0.5, radius: 0.45 } };
const PICTURE = 'data:image/webp;base64,UklGRg==';
const draft = draftOf(bookPdf('f00d', 'B.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'B' });

function library(ring: TokenRing | null): Atlas {
  return atlasWith({ tokens: tokenLibrary(undefined, ring) });
}

/** Two tokens under the element that carries the ring's picture. */
function tokens(): React.ReactElement {
  const token = (page: number): React.ReactElement => React.createElement(CropToken, { key: page, token: { id: `token-${page}`, name: `Token ${page}`, crop: { page, rect: [100, 100, 200, 200] } }, label: `Token ${page}` });
  return React.createElement(TokenRingPicture, { className: 'scope' }, [token(1), token(2)]);
}

/** Where a token's art stands in its box, in percent of the box's side. */
function art(host: HTMLElement): (number | null)[] {
  const picture = host.querySelector<HTMLElement>('.asi-book-token-art__picture');
  return [picture?.style.left, picture?.style.top, picture?.style.width, picture?.style.height].map((each) => (each ? Number(parseFloat(each).toFixed(2)) : null));
}

let view: BookHarness | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('a token beside the pages', () => {
  it('is drawn in Atlas\'s own ring: its art in the ring\'s opening, the ring\'s picture over the whole token', () => {
    view = renderInBook(tokens(), draft, library({ ...RING, picture: PICTURE }));
    // The ring's outer edge is the token's box, and its opening sits above the middle, as Atlas draws it.
    expect(art(view.host)).toEqual([22.22, 8.33, 55.56, 55.56]);
    expect(view.host.querySelectorAll('.asi-book-token-art__ring')).toHaveLength(2);
  });

  it('gets the ring\'s picture from the one element above the tokens, never written on a token', () => {
    view = renderInBook(tokens(), draft, library({ ...RING, picture: PICTURE }));
    expect(view.host.querySelector<HTMLElement>('.scope')?.style.getPropertyValue('--asi-token-ring')).toBe(`url("${PICTURE}")`);
    expect([...view.host.querySelectorAll<HTMLElement>('.asi-book-token-art, .asi-book-token-art *')].filter((each) => each.style.cssText.includes('--asi-token-ring') || each.style.backgroundImage !== '')).toEqual([]);
  });

  it('is its art alone, round and filling its box, where Atlas hands no ring picture or names no ring', () => {
    for (const atlas of [library(RING), library(null), null]) {
      view = renderInBook(tokens(), draft, atlas);
      expect([art(view.host), view.host.querySelector('.asi-book-token-art__ring'), view.host.querySelector<HTMLElement>('.scope')?.style.getPropertyValue('--asi-token-ring')]).toEqual([[0, 0, 100, 100], null, '']);
      view.unmount();
      view = null;
    }
  });
});
