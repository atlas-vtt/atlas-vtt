import { originOf } from '../read/bookSearch';
import { PROXIMITY_CHARS, type PageScan } from '../read/searchPageText';
import type { TextProximity } from '../read/searchModel';
import { isWholeWordMatch, MIN_SEARCH_CHARS, type ParsedQuery } from '../read/searchQuery';
import type { IndexedPage } from '../read/searchSnippets';

/**
 * Zero-allocation fast page scanner for cross-book shelf search (`shelfSearch.ts`). Produces the exact same
 * `PageScan` (`page`, `count`, `proximity`, `near`) as `scanPageText`, avoiding per-occurrence `LineCandidate`,
 * `spans`, `Map`, and line-sort allocations on both single-term and multi-word queries.
 */

const MAX_TERM_OCCURRENCES = 250;
const TIER_PROXIMITY: readonly TextProximity[] = ['phrase', 'same-line', 'near', 'scattered'];

let lineMarks = new Int32Array(256);
let lineTiers = new Uint8Array(256);
let markGen = 0;

function nextMarkGen(lineCount: number): number {
  if (lineCount > lineMarks.length) {
    const size = Math.max(lineCount, lineMarks.length * 2);
    lineMarks = new Int32Array(size);
    lineTiers = new Uint8Array(size);
  }
  if (++markGen >= 0x7fffffff) {
    lineMarks.fill(0);
    markGen = 1;
  }
  return markGen;
}

/** Advances `line` monotonically to the zero-based line holding original offset `orig`. */
function advanceLine(lineStarts: Int32Array, lineCount: number, line: number, orig: number): number {
  if (line + 1 >= lineCount || (lineStarts[line + 1] ?? 0) > orig) return line;
  let lo = line + 1;
  let hi = lineCount - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((lineStarts[mid] ?? 0) <= orig) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Counts distinct lines matching a single exact needle with zero heap allocations. */
function scanSingleExact(page: IndexedPage, needle: string): PageScan | null {
  const text = page.folded.folded;
  let at = text.indexOf(needle);
  if (at < 0) return null;
  const { lineCount, lineStarts, folded } = page;
  if (lineCount <= 1) return { page: page.page, count: 1, proximity: 'same-line', near: false };
  const needleLen = needle.length;
  const isAscii = folded.origin === null;
  const canSkipLine = isAscii && !needle.includes(' ');
  let count = 0;
  let line = 0;
  let lastLine = -1;
  while (at >= 0) {
    const orig = isAscii ? at : originOf(folded, at);
    if (lastLine >= 0 && orig < (lineStarts[line + 1] ?? Infinity)) {
      at = text.indexOf(needle, at + needleLen);
      continue;
    }
    line = advanceLine(lineStarts, lineCount, line, orig);
    if (line !== lastLine) {
      count++;
      lastLine = line;
      if (line + 1 >= lineCount) break;
      if (canSkipLine) {
        const nextStart = lineStarts[line + 1] ?? text.length;
        at = text.indexOf(needle, nextStart > at + needleLen ? nextStart : at + needleLen);
        continue;
      }
    }
    at = text.indexOf(needle, at + needleLen);
  }
  return { page: page.page, count, proximity: 'same-line', near: false };
}

/** Marks distinct lines matching `needle` (optionally whole-word only) using generation-stamped `lineMarks`. */
function markNeedleLines(page: IndexedPage, needle: string, wholeOnly: boolean, gen: number, tier: number, firstAt: number): number {
  const text = page.folded.folded;
  const { lineCount, lineStarts, folded } = page;
  const needleLen = needle.length;
  const isAscii = folded.origin === null;
  const canSkipLine = isAscii && !needle.includes(' ');
  let added = 0;
  let line = 0;
  let at = firstAt;
  while (at >= 0) {
    if (!wholeOnly || isWholeWordMatch(text, at, needleLen)) {
      const orig = isAscii ? at : originOf(folded, at);
      line = advanceLine(lineStarts, lineCount, line, orig);
      if (lineMarks[line] !== gen) {
        lineMarks[line] = gen;
        lineTiers[line] = tier;
        added++;
      } else if (tier < lineTiers[line]!) {
        lineTiers[line] = tier;
      }
      if (canSkipLine && line + 1 < lineCount) {
        const nextStart = lineStarts[line + 1] ?? text.length;
        at = text.indexOf(needle, nextStart > at + needleLen ? nextStart : at + needleLen);
        continue;
      }
    }
    at = text.indexOf(needle, at + needleLen);
  }
  return added;
}

/** Counts distinct lines matching a single term and/or its one-letter-off `alike` words. */
function scanSingleWithAlike(page: IndexedPage, needle: string, alike: readonly string[]): PageScan | null {
  const text = page.folded.folded;
  const exactAt = text.indexOf(needle);
  let gen = 0;
  let count = 0;
  const hasExact = exactAt >= 0;
  if (hasExact) {
    gen = nextMarkGen(Math.max(1, page.lineCount));
    count = markNeedleLines(page, needle, false, gen, 1, exactAt);
  }
  for (let i = 0; i < alike.length; i++) {
    const word = alike[i]!;
    const firstAt = text.indexOf(word);
    if (firstAt < 0) continue;
    if (gen === 0) gen = nextMarkGen(Math.max(1, page.lineCount));
    count += markNeedleLines(page, word, true, gen, 5, firstAt);
  }
  return count > 0 ? { page: page.page, count, proximity: 'same-line', near: !hasExact } : null;
}

interface ScanOcc {
  readonly at: number;
  readonly end: number;
  readonly line: number;
  readonly termIndex: number;
  readonly near: boolean;
}

function collectOccurrences(page: IndexedPage, needle: string, termIndex: number, near: boolean, out: ScanOcc[], firstAt: number): void {
  const text = page.folded.folded;
  const { lineCount, lineStarts, folded } = page;
  const needleLen = needle.length;
  const isAscii = folded.origin === null;
  let line = 0;
  let at = firstAt;
  while (at >= 0 && out.length < MAX_TERM_OCCURRENCES) {
    if (!near || isWholeWordMatch(text, at, needleLen)) {
      const orig = isAscii ? at : originOf(folded, at);
      line = advanceLine(lineStarts, lineCount, line, orig);
      out.push({ at, end: at + needleLen, line, termIndex, near });
    }
    at = text.indexOf(needle, at + needleLen);
  }
}

/** Fast multi-word page scanner matching `scanPageText` proximity, nearness, and distinct-line count. */
function scanMultiWord(page: IndexedPage, query: ParsedQuery): PageScan | null {
  const text = page.folded.folded;
  const { terms, alike } = query;
  const termCount = terms.length;
  const firstExact = new Int32Array(termCount);
  const hasAlike = Boolean(alike);
  for (let i = 0; i < termCount; i++) {
    const pos = text.indexOf(terms[i]!.text);
    firstExact[i] = pos;
    if (pos >= 0) continue;
    const words = alike?.[i];
    if (!words || words.length === 0) return null;
    let found = false;
    for (let j = 0; j < words.length; j++) {
      if (text.indexOf(words[j]!) >= 0) {
        found = true;
        break;
      }
    }
    if (!found) return null;
  }

  const gen = nextMarkGen(Math.max(1, page.lineCount));
  let count = 0;
  let bestTier = 8;

  // Phrase pass (exact folded query).
  const phraseAt = text.indexOf(query.folded);
  if (phraseAt >= 0) {
    count = markNeedleLines(page, query.folded, false, gen, 0, phraseAt);
    if (count > 0) bestTier = 0;
  }
  const phraseLines = count;

  // Collect per-term occurrences up to MAX_TERM_OCCURRENCES.
  const perTerm: ScanOcc[][] = [];
  let totalOccs = 0;
  for (let i = 0; i < termCount; i++) {
    const list: ScanOcc[] = [];
    const exactAt = firstExact[i]!;
    if (exactAt >= 0) collectOccurrences(page, terms[i]!.text, i, false, list, exactAt);
    if (hasAlike && list.length < MAX_TERM_OCCURRENCES) {
      const words = alike?.[i];
      if (words) {
        for (let j = 0; j < words.length && list.length < MAX_TERM_OCCURRENCES; j++) {
          const word = words[j]!;
          const pos = text.indexOf(word);
          if (pos >= 0) collectOccurrences(page, word, i, true, list, pos);
        }
      }
    }
    if (list.length === 0) {
      return count > 0 ? { page: page.page, count, proximity: TIER_PROXIMITY[bestTier & 3]!, near: bestTier >= 4 } : null;
    }
    perTerm.push(list);
    totalOccs += list.length;
  }

  // Merge and sort occurrences across all terms.
  const merged = new Array<ScanOcc>(totalOccs);
  let cursor = 0;
  for (let i = 0; i < termCount; i++) {
    const list = perTerm[i]!;
    for (let j = 0; j < list.length; j++) merged[cursor++] = list[j]!;
  }
  merged.sort((a, b) => a.at - b.at || a.end - b.end);

  const counts = new Int32Array(termCount);
  let covered = 0;
  let nearInWindow = 0;
  let left = 0;
  for (let right = 0; right < totalOccs; right++) {
    const last = merged[right]!;
    if (++counts[last.termIndex]! === 1) covered++;
    if (last.near) nearInWindow++;
    while (covered === termCount && left <= right) {
      const first = merged[left]!;
      if (last.end - first.at <= PROXIMITY_CHARS) {
        const tier = (nearInWindow > 0 ? 4 : 0) + (first.line === last.line ? 1 : 2);
        const line = first.line;
        if (lineMarks[line] !== gen) {
          lineMarks[line] = gen;
          lineTiers[line] = tier;
          count++;
        } else if (tier < lineTiers[line]!) {
          lineTiers[line] = tier;
        }
        if (tier < bestTier) bestTier = tier;
      }
      if (--counts[first.termIndex]! === 0) covered--;
      if (first.near) nearInWindow--;
      left++;
    }
  }

  // Scattered fallback: every term stands on the page, further apart than a passage.
  if (count === phraseLines) {
    let rarest = perTerm[0]!;
    for (let i = 1; i < termCount; i++) if (perTerm[i]!.length < rarest.length) rarest = perTerm[i]!;
    const anchor = rarest.find((each) => !each.near && isWholeWordMatch(text, each.at, each.end - each.at)) ?? rarest[0];
    if (anchor) {
      const anyTermAllNear = perTerm.some((list) => list.every((each) => each.near));
      const tier = (anchor.near || anyTermAllNear ? 4 : 0) + 3;
      const line = anchor.line;
      if (lineMarks[line] !== gen) {
        lineMarks[line] = gen;
        lineTiers[line] = tier;
        count++;
        if (tier < bestTier) bestTier = tier;
      } else if (anyTermAllNear && lineTiers[line]! < 4) {
        lineTiers[line] = lineTiers[line]! + 4;
      }
    }
  }

  return count > 0 ? { page: page.page, count, proximity: TIER_PROXIMITY[bestTier & 3]!, near: bestTier >= 4 } : null;
}

/** Fast equivalent of `scanPageText(page, query)` for cross-book shelf scanning. */
export function fastScanPageText(page: IndexedPage, query: ParsedQuery): PageScan | null {
  const text = page.folded.folded;
  if (query.charCount < MIN_SEARCH_CHARS || !text) return null;
  if (query.terms.length === 1) {
    const needle = query.terms[0]?.text ?? '';
    const alike = query.alike?.[0];
    if (!alike || alike.length === 0) return scanSingleExact(page, needle);
    return scanSingleWithAlike(page, needle, alike);
  }
  return scanMultiWord(page, query);
}
