import { describe, expect, it } from 'vitest';
import { cleanParts, cleanTitle, isContentsLine } from '../../src/read/snippetClean';
import type { SnippetPart } from '../../src/read/searchModel';

/** A line as the search marks it: `[druid]` is a match. */
function line(text: string): SnippetPart[] {
  return text.split(/(\[[^\]]+\])/u).filter(Boolean).map((piece) => (piece.startsWith('[') ? { text: piece.slice(1, -1), match: true } : { text: piece, match: false }));
}

const shown = (parts: readonly SnippetPart[]): string => parts.map((part) => (part.match ? `[${part.text}]` : part.text)).join('');
const matches = (parts: readonly SnippetPart[]): string[] => parts.filter((part) => part.match).map((part) => part.text);
const BOOK_WORDS = new Set(['understands', 'twilight', 'outcast', 'grove', 'languages', 'common', 'druidic']);

describe('a line of a book\'s text as a list of results shows it', () => {
  it('shrinks a table of contents\' dot leaders to a dot between what they join, and drops them at the line\'s ends', () => {
    expect(shown(cleanParts(line('. . . . . . . . 28 [Druid] . . . . . . . . . . . . 30'), BOOK_WORDS))).toBe('28 [Druid] · 30');
    expect(shown(cleanParts(line('Challenge Rating ............ 382 [Druid]'), BOOK_WORDS))).toBe('Challenge Rating · 382 [Druid]');
    expect(shown(cleanParts(line('[Druid]…… 30'), BOOK_WORDS))).toBe('[Druid] · 30');
    expect(shown(cleanParts(line('so it goes... and [druid] ends'), BOOK_WORDS))).toBe('so it goes... and [druid] ends');
  });

  it('tells a line of a table of contents or an index from running text', () => {
    expect(isContentsLine(line('28 [Druid] . . . . . . . . 30'))).toBe(true);
    expect(isContentsLine(line('[Druid]…… 30'))).toBe(true);
    expect(isContentsLine(line('the [druid] waits... then speaks'))).toBe(false);
  });

  it('joins a word the extraction spread over pieces where the book holds the whole word, and leaves words that are words', () => {
    expect(shown(cleanParts(line('Languages Unde rstands Common and [Druid]ic but'), BOOK_WORDS))).toBe('Languages Understands Common and [Druid]ic but');
    expect(shown(cleanParts(line('[DRUID] OF THE TWIL I GHT GROVE, O UT CAST'), BOOK_WORDS))).toBe('[DRUID] of the Twilight Grove, Outcast');
    expect(shown(cleanParts(line('BE L AK TH E O UT CAST, [DRUID]'), BOOK_WORDS))).toBe('Be L AK the Outcast, [DRUID]');
    // Two words of the language, and a piece that may begin a word: nothing to join.
    expect(shown(cleanParts(line('any way the [druid] stands'), new Set(['anyway', 'thestands'])))).toBe('any way the [druid] stands');
    // Without the book's words nothing is joined.
    expect(shown(cleanParts(line('Unde rstands [druid]'), new Set()))).toBe('Unde rstands [druid]');
  });

  it('puts a run of capitals in title case, keeps abbreviations and numerals, and never touches the match', () => {
    expect(shown(cleanParts(line('[THORNWAKE] TEAM LEAD GAME DESIGNER: Rowan'), BOOK_WORDS))).toBe('[THORNWAKE] Team Lead Game Designer: Rowan');
    expect(shown(cleanParts(line('A [THORNWAKE] EXPANSION'), BOOK_WORDS))).toBe('A [THORNWAKE] Expansion');
    expect(shown(cleanParts(line('[Druid]ic CR 16 (XP 15,000; PB +5) AC HP'), BOOK_WORDS))).toBe('[Druid]ic CR 16 (XP 15,000; PB +5) AC HP');
    expect(shown(cleanParts(line('INTRODUCTION Welcome to the [druid] TIER II'), BOOK_WORDS))).toBe('Introduction Welcome to the [druid] Tier II');
    expect(shown(cleanParts(line('the [druid] in the DPCGL'), BOOK_WORDS))).toBe('the [druid] in the DPCGL');
  });

  it('takes stray backslashes, replacement characters and invisible glyphs away', () => {
    expect(shown(cleanParts(line('Perception 19 I\\ T\uFFFD [druid]\u00AD to\u200Bday\uE012'), BOOK_WORDS))).toBe('Perception 19 I T [druid] today');
  });

  it('never alters the match, whatever stands around it', () => {
    for (const text of ['. . . . . [D r u i d] . . . . .', 'O UT [CA ST] W AY', '[Unde] rstands', 'x\\ [a\\b] y']) {
      expect(matches(cleanParts(line(text), BOOK_WORDS))).toEqual(matches(line(text)));
    }
  });
});

describe('a title found on a page, as a list shows it', () => {
  it('reads a title in capitals in title case, and leaves others as they are', () => {
    expect(cleanTitle('DRUID')).toBe('Druid');
    expect(cleanTitle('CIRCLE OF THE MOON')).toBe('Circle of the Moon');
    expect(cleanTitle('Druids')).toBe('Druids');
    expect(cleanTitle('NPC')).toBe('NPC');
  });
});
