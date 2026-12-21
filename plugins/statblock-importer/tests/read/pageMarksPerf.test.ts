// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as highlightShapesModule from '../../src/read/pageHighlightShapes';
import * as notePreviewModule from '../../src/read/notePreview';
import { fileNumbers } from '../../src/read/pageNumbers';
import type { Highlight, ReaderPage } from '../../src/read/readerTypes';
import { TooltipProvider } from '../../src/ui/common/primitives';
import { HighlightNoteBadges } from '../../src/ui/read/HighlightNoteBadges';
import { HighlightMarks, PageLinks } from '../../src/ui/read/PageMarks';
import * as placedModule from '../../src/ui/read/placed';
import { PageNumbersProvider } from '../../src/ui/read/PageNumbersContext';
import { ReaderProvider, type Reader } from '../../src/ui/read/ReaderContext';
import { IDLE } from '../../src/ui/read/readerFocus';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const HIGHLIGHTS: readonly Highlight[] = [
  { id: 'h1', page: 0, rects: [[72, 100, 260, 114]], text: 'First passage', color: 'yellow', createdAt: 1, note: 'Important rule' },
  { id: 'h2', page: 0, rects: [[72, 118, 260, 132]], text: 'Adjacent passage', color: 'blue', createdAt: 2 },
  { id: 'h3', page: 0, rects: [[72, 200, 260, 214]], text: 'Third passage', color: 'green', createdAt: 3, note: 'Check errata' },
];

const PAGE_DATA: ReaderPage = {
  lines: [],
  toPage: null,
  links: Array.from({ length: 12 }, (_, i) => ({
    rect: [40, 40 + i * 20, 180, 56 + i * 20] as const,
    target: { kind: 'page' as const, page: i + 1, top: null },
  })),
};

const READER: Reader = {
  focus: IDLE,
  dispatchFocus: () => undefined,
  mark: null,
  go: () => undefined,
  link: () => null,
};

const NUMBERS = fileNumbers(20);

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('page marks and note badges memoization', () => {
  it('shares one pageHighlightShapes computation across HighlightMarks and HighlightNoteBadges and skips re-renders on hover with fresh pageSize objects', () => {
    const shapesSpy = vi.spyOn(highlightShapesModule, 'pageHighlightShapes');
    const noteTipSpy = vi.spyOn(notePreviewModule, 'notePlain');
    const placedSpy = vi.spyOn(placedModule, 'placed');
    let setHover!: (over: string | null) => void;

    function Page(): React.JSX.Element {
      const [over, setOver] = useState<string | null>(null);
      setHover = setOver;
      // Mirrors `job.document.pageSize(page)`, which returns a fresh `{ width, height }` object on every render.
      const size = { width: 612, height: 792 };
      return React.createElement(TooltipProvider, {
        children: React.createElement(PageNumbersProvider, {
          value: NUMBERS,
          children: React.createElement(ReaderProvider, {
            value: READER,
            children: [
              React.createElement(HighlightMarks, { key: 'marks', highlights: HIGHLIGHTS, page: size, over, pressed: null }),
              React.createElement(HighlightNoteBadges, { key: 'badges', highlights: HIGHLIGHTS, pageIndex: 0, page: size }),
              React.createElement(PageLinks, { key: 'links', data: PAGE_DATA, page: size }),
            ],
          }),
        }),
      });
    }

    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() => root?.render(React.createElement(Page)));

    // Initial mount: HighlightMarks and HighlightNoteBadges share a single pageHighlightShapes computation.
    expect(shapesSpy).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll('.asi-reader-note-badge')).toHaveLength(2);
    expect(host.querySelectorAll('.asi-reader-link')).toHaveLength(12);

    noteTipSpy.mockClear();
    placedSpy.mockClear();
    // Rapid highlight hover transitions re-render parent with fresh pageSize objects: 0 shape recomputations, 0 badge/link work.
    for (const id of ['h1', 'h2', 'h3', null, 'h1', null]) act(() => setHover(id));
    expect([shapesSpy.mock.calls.length, noteTipSpy.mock.calls.length, placedSpy.mock.calls.length]).toEqual([1, 0, 0]);
  });
});
