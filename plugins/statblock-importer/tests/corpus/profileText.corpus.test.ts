import { describe, expect, it } from 'vitest';
import { lineStream } from '../../src/detect/bookPages';
import { detectRecords } from '../../src/detect/detectRecords';
import { normKey } from '../../src/detect/textNorm';
import { BookReader } from '../../src/textReader/bookReader';
import { factsFromDetection } from '../../src/textReader/profile/bookFacts';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { isLabelSized, wordsOf } from '../../src/profiles/profileLimits';
import { bookWordsOf } from '../profiles/profileTexts';
import { corpusBooks, harnessBook, loadGolden } from './corpusBooks';
import { matchGolden } from './matchGolden';
import { confirmedGlyphs, readCorpusBookWith } from './readCorpusBook';
import { templateChoice } from './scoreFields';

/**
 * The shipped profiles against the text of the books they were made from (plan §4.4: layout facts,
 * never text). Every string of a profile that a book could have printed must be one of that book's
 * labels or section heads, label-sized; no longer string of the profile occurs in any corpus book.
 */

const books = corpusBooks();

/** A book's text as one string of normalised words, lines joined by a mark no word holds. */
function textOf(lines: readonly { readonly text: string }[]): string {
  return ` ${lines.map((line) => normKey(line.text)).join(' | ')} `;
}

describe.skipIf(books.length === 0)('shipped profiles hold no book text', () => {
  const texts = new Map<string, string>();

  it.each(BUILT_IN_PROFILES.map((profile) => [profile.id, profile] as const))('%s', async (_id, profile) => {
    const slug = profile.id.replace('builtin:', '');
    const sources = books.filter((book) => harnessBook(book.id)?.profile === slug);
    expect(sources.length).toBeGreaterThan(0);
    const words = [...new Set(bookWordsOf(profile).map(normKey).filter(Boolean))];
    const allowed = new Set<string>();
    for (const book of sources) {
      const harness = harnessBook(book.id);
      const golden = loadGolden(book);
      if (!harness || !golden) continue;
      const read = await readCorpusBookWith(book.path, harness.glyphs ?? 'none', (summaries) => confirmedGlyphs(harness, summaries));
      const lines = lineStream(read.pages);
      const detection = detectRecords(lines);
      texts.set(book.id, textOf(lines));
      const facts = factsFromDetection(lines, detection);
      for (const label of facts.labels) allowed.add(label);
      for (const variant of facts.variants) for (const label of variant.order) allowed.add(label);
      const reader = new BookReader(lines, detection);
      const choice = templateChoice(matchGolden(golden.statblocks, detection.records), harness, reader);
      const mapping = reader.derive((variant) => choice.get(variant) ?? null);
      for (const variant of mapping.variants) for (const reading of reader.readingsOf(variant)?.readings ?? []) for (const head of reading.heads) allowed.add(head);
    }
    const longest = Math.max(...[...allowed].map((label) => wordsOf(label).length));
    for (const word of words) {
      expect(isLabelSized(word), `${profile.id}: "${word}"`).toBe(true);
      const printed = [...texts.entries()].some(([book, text]) => sources.some((source) => source.id === book) && text.includes(` ${word} `));
      if (printed && !/[^a-z0-9 ]/.test(word) && wordsOf(word).length > 0) {
        expect(allowed.has(word) || [...allowed].some((label) => ` ${label} `.includes(` ${word} `)), `${profile.id}: "${word}" is printed but is no label or head`).toBe(true);
      }
      expect(wordsOf(word).length, `${profile.id}: "${word}"`).toBeLessThanOrEqual(longest);
    }
    console.log(`${profile.id}: ${words.length} strings, all labels or heads of ${sources.map((book) => book.id).join(', ')} (longest label there: ${longest} words)`);
  });
});
