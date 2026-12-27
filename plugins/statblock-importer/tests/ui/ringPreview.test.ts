// @vitest-environment jsdom
import React, { act, useReducer } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import { ringReader, type TokenRing } from '../../src/atlas/tokenRing';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { CropPreview, TokenBox } from '../../src/ui/scan/book/PageOverlays';
import { atlasWith, bookPdf, tokenLibrary } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const RING: TokenRing = { opening: { x: 0.5, y: 0.375, radius: 0.25 }, outer: { x: 0.5, y: 0.5, radius: 0.45 } };
const PAGE = { width: 600, height: 800 };
const draft = draftReducer(draftOf(bookPdf('f00d', 'B.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'B' }), { type: 'addToken', name: 'Cave bat', crop: { page: 1, rect: [100, 100, 200, 200] } });
const token = draft.tokens[0]!;

function library(ring: TokenRing | null): Atlas {
  return atlasWith({ tokens: tokenLibrary(undefined, ring) });
}

/** The circles of the ring drawn over a square, in fractions of its side: the outer edge, then the opening. */
function circles(host: HTMLElement): { x: number; y: number; radius: number }[] {
  const d = host.querySelector('.asi-book-square .asi-book-ring path, .asi-book-crop .asi-book-ring path')?.getAttribute('d') ?? '';
  return [...d.matchAll(/M (\S+) (\S+) a (\S+)/g)].map(([, left, y, radius]) => ({ x: Number(left) + Number(radius), y: Number(y), radius: Number(radius) }));
}

let view: BookHarness | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

describe('a square framed on a page', () => {
  it('shows Atlas\'s ring around its circle, its opening the circle and its band the margin a token\'s picture grows by', () => {
    view = renderInBook(React.createElement(TokenBox, { token, page: PAGE }), draft, library(RING));
    expect(circles(view.host)).toEqual([{ x: 0.5, y: 0.75, radius: 0.9 }, { x: 0.5, y: 0.5, radius: 0.5 }]);
    expect(view.host.querySelector('.asi-book-ring')?.getAttribute('viewBox')).toBe('0 0 1 1');
    expect(view.host.querySelectorAll('.asi-book-square__grip')).toHaveLength(4);
  });

  it('shows the ring while it is drawn too', () => {
    view = renderInBook(React.createElement(CropPreview, { rect: [100, 100, 200, 200], page: PAGE }), draft, library(RING));
    expect(circles(view.host)).toEqual([{ x: 0.5, y: 0.75, radius: 0.9 }, { x: 0.5, y: 0.5, radius: 0.5 }]);
  });

  it('shows no ring where Atlas names none', () => {
    view = renderInBook(React.createElement(TokenBox, { token, page: PAGE }), draft, library(null));
    expect(view.host.querySelector('.asi-book-ring')).toBeNull();
    view.unmount();
    view = renderInBook(React.createElement(TokenBox, { token, page: PAGE }), draft, null);
    expect(view.host.querySelector('.asi-book-ring')).toBeNull();
  });

  it('shows the ring Atlas answers at its next render, the user having changed Atlas\'s ring meanwhile', () => {
    let now: TokenRing | null = RING;
    let bump: () => void = () => undefined;
    function Square(): React.JSX.Element {
      const [, rendered] = useReducer((count: number) => count + 1, 0);
      bump = rendered;
      return React.createElement(TokenBox, { token, page: PAGE });
    }
    view = renderInBook(React.createElement(Square), draft, atlasWith({ tokens: { ...tokenLibrary(), ring: ringReader({ ring: () => structuredClone(now) }) } }));
    now = { opening: { x: 0.5, y: 0.5, radius: 0.4 }, outer: { x: 0.5, y: 0.5, radius: 0.5 } };
    act(() => bump());
    expect(circles(view.host)).toEqual([{ x: 0.5, y: 0.5, radius: 0.625 }, { x: 0.5, y: 0.5, radius: 0.5 }]);
    now = null;
    act(() => bump());
    expect(view.host.querySelector('.asi-book-ring')).toBeNull();
  });
});
