// @vitest-environment jsdom
import React, { act, useReducer } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import { ringReader, type TokenRing } from '../../src/atlas/tokenRing';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { TokenPictures } from '../../src/tokens/TokenPictures';
import { CropToken, TokenRingPicture } from '../../src/ui/scan/book/CropToken';
import { atlasWith, bookPdf, tokenLibrary } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';
import { declarations } from '../support/stylesheet';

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

/** An Atlas whose ring is what `now` says at each ask, a new object each time as Atlas makes it. */
function changing(first: TokenRing | null): { atlas: Atlas; set: (ring: TokenRing | null) => void } {
  let now = first;
  return { atlas: atlasWith({ tokens: { ...tokenLibrary(), ring: ringReader({ ring: () => structuredClone(now) }) } }), set: (ring) => { now = ring; } };
}

/**
 * The two tokens under the ring's element, which renders again at `again()` as the list over it does; the tokens' own
 * elements stay the same, so they render again only for a ring that changed.
 */
function list(): { element: React.ReactElement; again: () => void } {
  let bump: () => void = () => undefined;
  const crop = (page: number): React.ReactElement => React.createElement(CropToken, { key: page, token: { id: `token-${page}`, name: `Token ${page}`, crop: { page, rect: [100, 100, 200, 200] } }, label: `Token ${page}` });
  const children = [crop(1), crop(2)];
  function List(): React.JSX.Element {
    const [, rendered] = useReducer((count: number) => count + 1, 0);
    bump = rendered;
    return React.createElement(TokenRingPicture, { className: 'scope' }, children);
  }
  return { element: React.createElement(List), again: () => act(() => bump()) };
}

let view: BookHarness | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, 'win');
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

  it('shows a ring the user changed in Atlas at the list\'s next render, and renders no token again while Atlas answers the same ring', () => {
    // Obsidian's window of an element, which a token reads its screen's pixels from as it renders again.
    Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
    const { atlas, set } = changing({ ...RING, picture: PICTURE });
    const shown = list();
    view = renderInBook(shown.element, draft, atlas);
    const scope = view.host.querySelector<HTMLElement>('.scope')!;
    const styled = new MutationObserver(() => undefined);
    styled.observe(scope, { attributes: true, attributeFilter: ['style'] });
    // A token asks for its picture at each of its renders.
    const rendered = vi.spyOn(TokenPictures.prototype, 'picture');
    shown.again();
    expect([rendered.mock.calls.length, styled.takeRecords().length]).toEqual([0, 0]);
    const gold = 'data:image/webp;base64,Z29sZA==';
    set({ opening: { x: 0.5, y: 0.5, radius: 0.3 }, outer: { x: 0.5, y: 0.5, radius: 0.5 }, picture: gold });
    shown.again();
    expect([art(view.host), scope.style.getPropertyValue('--asi-token-ring'), new Set(rendered.mock.calls.map(([id]) => id))]).toEqual([[20, 20, 60, 60], `url("${gold}")`, new Set(['token-1', 'token-2'])]);
    styled.takeRecords();
    rendered.mockClear();
    shown.again();
    expect([rendered.mock.calls.length, styled.takeRecords().length]).toEqual([0, 0]);
    set(null);
    shown.again();
    expect([art(view.host), view.host.querySelector('.asi-book-token-art__ring')]).toEqual([[0, 0, 100, 100], null]);
  });
});

describe('the ring\'s picture over a token', () => {
  /** Pictures that load at once, `width` by `height` pixels. */
  function picturesOf(width: number, height: number): void {
    vi.stubGlobal('Image', class {
      naturalWidth = width;
      naturalHeight = height;
      onload: (() => void) | null = null;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
    });
  }

  async function shapeOf(width: number, height: number): Promise<string | undefined> {
    picturesOf(width, height);
    view = renderInBook(tokens(), draft, library({ ...RING, picture: PICTURE }));
    await act(async () => undefined);
    const shape = view.host.querySelector<HTMLElement>('.scope')?.style.getPropertyValue('--asi-token-ring-shape');
    view.unmount();
    view = null;
    return shape;
  }

  it('is told its height over its width once it has loaded, on the one element above the tokens', async () => {
    expect([await shapeOf(512, 512), await shapeOf(400, 600), await shapeOf(600, 300)]).toEqual(['1', '1.5', '0.5']);
  });

  it('stands as wide as the ring\'s outer edge and centred on it, at its own proportions: a square one fills the token\'s box as before', () => {
    const ring = declarations('.asi-importer .asi-book-token-art__ring');
    expect(ring).toEqual(expect.arrayContaining([
      'position: absolute',
      'top: calc((1 - var(--asi-token-ring-shape, 1)) * 50%)',
      'left: 0',
      'width: 100%',
      'height: calc(var(--asi-token-ring-shape, 1) * 100%)',
      'background: var(--asi-token-ring) center/100% 100% no-repeat',
    ]));
    expect(ring.filter((each) => /^(inset|bottom|right|overflow|transform)\b/.test(each))).toEqual([]);
    expect(declarations('.asi-importer .asi-book-token-art').filter((each) => each.startsWith('overflow'))).toEqual([]);
  });
});
