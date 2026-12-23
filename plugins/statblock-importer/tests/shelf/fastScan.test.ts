import { describe, expect, it } from 'vitest';
import type { RawIndexPage } from '../../src/read/headingDetect';
import { scanPageText } from '../../src/read/searchPageText';
import { parseSearchQuery, resolveAlike } from '../../src/read/searchQuery';
import { buildIndexedPage, type IndexedPage } from '../../src/read/searchSnippets';
import { fastScanPageText } from '../../src/shelf/fastScan';
import { Slices } from '../../src/shelf/shelfSearch';

function makePage(page: number, lines: readonly string[]): IndexedPage {
  const raw: RawIndexPage = {
    height: 792,
    lines: lines.map((text, index) => ({
      text,
      size: 10,
      bold: false,
      rect: [54, 60 + index * 14, 540, 72 + index * 14] as const,
      block: index,
    })),
  };
  return buildIndexedPage(page, raw, 10).indexed;
}

describe('fastScanPageText matches scanPageText identically', () => {
  const asciiPage = makePage(0, [
    'The fire giant raises a burning blade over the bridge.',
    'Fire and flame spread across the stone floor while fire lingers.',
    'An ordinary middle line without the target terms at all.',
    'Another filler line to push the distance past one hundred sixty characters easily.',
    'Yet another long line of chronicle text so that scattered words stand far apart.',
    'A lone giant stands guard by the obsidian gate at the bottom.',
  ]);
  const unicodePage = makePage(1, [
    'The storm sent light-',
    'ning over the café and its ﬁre giant.',
    'Crookhorns blow horny tunes while a horny toad watches.',
    'A single lantern hangs above the lanterm post.',
  ]);
  const singleLinePage = makePage(2, ['Only one fire line on this entire page.']);
  const emptyPage = makePage(3, []);
  const scatteredOnlyPage = makePage(4, [
    'The amber cloak hangs by the entry door.',
    'Filler one two three four five six seven eight nine ten eleven twelve thirteen.',
    'Filler fourteen fifteen sixteen seventeen eighteen nineteen twenty twenty-one.',
    'Far below, a lanterm flickers in the dark.',
  ]);
  const vocab = new Set(['fire', 'giant', 'lightning', 'cafe', 'crookhorns', 'horny', 'lantern', 'lanterm', 'obsidian', 'amber', 'bridge']);
  const pages = [asciiPage, unicodePage, singleLinePage, emptyPage, scatteredOnlyPage];

  it('produces identical PageScan results for single-term, near-word, phrase, and multi-word queries across ASCII and non-ASCII pages', () => {
    const queries = [
      'fire',
      'giant',
      'obsidian',
      'lightning',
      'cafe',
      'horns',
      'lanterns',
      'fire giant',
      '"fire giant"',
      'fire obsidian',
      'amber lantern',
      'amber lanterns',
      'bridge gate',
      'nonexistent',
      'a',
    ];
    for (const raw of queries) {
      const query = resolveAlike(parseSearchQuery(raw), vocab);
      for (const page of pages) {
        expect(fastScanPageText(page, query), `page ${page.page} query "${raw}"`).toEqual(scanPageText(page, query));
      }
    }
  });

  it('respects Slices cancellation and yielding without breaking abort semantics', async () => {
    const controller = new AbortController();
    const slices = new Slices(controller.signal, 0);
    expect(slices.aborted).toBe(false);
    // Sampling triggers after SLICE_CHECK_EVERY checks.
    let becameDue = false;
    for (let i = 0; i < 16; i++) {
      if (slices.due()) {
        becameDue = true;
        break;
      }
    }
    expect(becameDue).toBe(true);
    expect(await slices.yield()).toBe(false);
    controller.abort();
    expect(slices.aborted).toBe(true);
    expect(await slices.stopped()).toBe(true);
  });
});
