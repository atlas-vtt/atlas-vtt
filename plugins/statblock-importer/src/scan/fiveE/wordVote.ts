import type { OcrWord, WordCounts, WordEvidence } from '../scanTypes';
import { wordKey } from '../vocabulary';
import { agreedWord, pictureVotes, wordsAt, type Spot } from './lookVotes';
import { spanOf, type Look, type Looks } from './looks';
import { distance } from './textDistance';
import { hunksOf, type Hunk } from './wordHunks';
import { addsApostrophe, digitsLike, isCleanWord, isLetters, isOdd, isSmallWord, partsOf, plainToken, sameLetters } from './wordTokens';

/**
 * A word-level vote over running text. The recogniser slips single characters in prose ("halfits",
 * an apostrophe lost, a speck read as a hyphen) and nothing there checks itself as numbers do. The
 * page has more to say: the embedded layer is a second reading of the same line, a second look at
 * the spot in line mode is a third (`secondLook.ts`), and the book's own vocabulary says what is a
 * word in it. A word of ours is replaced only by one a witness read; where the witnesses stand even,
 * ours stays. What may go without a witness reading its replacement is a speck alone: a hyphen
 * between two small words that two pictures read as a space, and a mark or a stray character or two
 * at a line's end where the layer has the line without them.
 */

/** One replacement the vote made in a line. */
export interface WordChange {
  /** Which of the statblock's lines it was made in, counted from its first. */
  readonly line: number;
  readonly from: string;
  readonly to: string;
  /** What decided it: `layer-word`, `apostrophe`, `odd-character`, `joined`, `sign`, `punctuation`, `speck-hyphen`, `speck-end`, `line-end-hyphen`. */
  readonly rule: string;
}

/** Words of ours from `at` on, `count` of them, to be replaced by `to`. */
export interface WordEdit {
  readonly at: number;
  readonly count: number;
  readonly to: readonly string[];
  readonly rule: string;
}

/** How many words to either side of a spot a second look takes in: enough for the recogniser to read it as text. */
const WORDS_AROUND = 2;
/** A word of the layer may stand in for ours when it is this near to it: two letters, and a third of the word at most. */
const MOST_LETTERS_OFF = 2;
/** A speck at a line's end is shorter than this and read with less confidence than that. */
const SPECK_LETTERS = 3;
const SPECK_CONFIDENCE = 60;
/** A word is at home in a reading of the book that has it this often. */
const AT_HOME = 2;
/** A word of ours joined of two is no word of the book when we have it this often at most (a slip made alike a few times) and the layer never. */
const FEW_OF_OURS = 3;
/** A mark that ends a word: a slip of the recogniser may take one for another. */
const MARK = /^[.,;:]$/;

interface Candidate {
  readonly to: readonly string[];
  readonly rule: string;
  /** What speaks for the candidate before any picture: the layer reads it (1), and the book's words may add to that. */
  readonly forIt: number;
  /** What speaks for our reading: that we read it (1), and the book's words may add to that; 0 where only pictures are to decide. */
  readonly forOurs: number;
  /** How many pictures must read the candidate, whatever else speaks for it. */
  readonly pictures: number;
  /**
   * Set where the layer and the book's words settle it between them. No picture turns that: a second
   * look is the same recogniser as our reading, and reads a letter it took for another the same way
   * again ("Ceas" for "Geas" in every picture); its pictures count where they side with the layer.
   */
  readonly settled?: true;
}

function count(counts: WordCounts | undefined, word: string): number {
  return counts?.get(wordKey(word)) ?? 0;
}

/** Whether a word stands a few times in each of the book's two readings. */
function atHomeInBoth(word: string, evidence: WordEvidence | null): boolean {
  return evidence !== null && count(evidence.ours, word) >= AT_HOME && count(evidence.layer, word) >= AT_HOME;
}

/** The layer's word for ours, where both are words and the two are near: "Ceas" and "Geas". */
function otherWord(ours: string, theirs: string, evidence: WordEvidence | null): Candidate | null {
  const mine = partsOf(ours);
  const other = partsOf(theirs);
  if (/\d/.test(mine.core + other.core) || !isCleanWord(other.core) || mine.core.length < 2) return null;
  const off = distance(wordKey(mine.core), wordKey(other.core));
  const longest = Math.max(mine.core.length, other.core.length);
  if (off > MOST_LETTERS_OFF || off > Math.max(1, Math.floor(longest / 3))) return null;
  // a word the layer never has anywhere, against one we read elsewhere ourselves: the book says which is a word
  const bookForIt = evidence !== null && count(evidence.layer, mine.core) === 0 && count(evidence.ours, other.core) >= 1;
  const bookForOurs = evidence !== null && count(evidence.ours, other.core) === 0 && count(evidence.layer, mine.core) >= 1;
  return { to: [mine.lead + other.core + mine.trail], rule: 'layer-word', forIt: 1, forOurs: 1 + (bookForOurs ? 1 : 0), pictures: 1, ...(bookForIt ? { settled: true as const } : {}) };
}

/** What the layer has where we have one word, if the difference is one a witness can settle. */
function sameSpot(ours: string, theirs: string, evidence: WordEvidence | null): Candidate | null {
  const mine = partsOf(ours);
  const other = partsOf(theirs);
  if (!sameLetters(ours, theirs)) {
    const signed = /^-\d+$/.exec(digitsLike(other.lead.slice(-1) + other.core));
    if (/^\d+$/.test(mine.core) && !mine.lead && signed && signed[0] === `-${mine.core}`) return { to: [`-${mine.core}${mine.trail}`], rule: 'sign', forIt: 1, forOurs: 1, pictures: 1 };
    return otherWord(ours, theirs, evidence);
  }
  if (addsApostrophe(mine.core, other.core)) return { to: [mine.lead + other.core + mine.trail], rule: 'apostrophe', forIt: 1, forOurs: 1, pictures: 1 };
  // the layer has a hyphen where we have one word and the book none: a speck at the place two words part ("inthe", "in-the")
  const halves = /^([A-Za-z]{2,})-([A-Za-z]{2,})$/.exec(other.core);
  if (halves && !mine.core.includes('-')) return twoForOne(ours, other.lead + (halves[1] ?? ''), (halves[2] ?? '') + other.trail, evidence, 1);
  // a character no statblock is printed with, where the layer reads the same letters without it
  if (isOdd(ours) && !isOdd(theirs) && isCleanWord(other.core)) return { to: [theirs], rule: 'odd-character', forIt: 2, forOurs: 1, pictures: 0 };
  if (mine.lead + mine.core === other.lead + other.core && MARK.test(mine.trail) && MARK.test(other.trail) && mine.trail !== other.trail) {
    return { to: [mine.lead + mine.core + other.trail], rule: 'punctuation', forIt: 1, forOurs: 1, pictures: 1 };
  }
  return null;
}

/**
 * What the layer has in two words where we have one: a word of ours joined of two, or a mark the
 * layer sets apart. A word is taken apart on the book's word alone where the book knows the two and
 * not the one: the layer never has the one anywhere (`layerMay` times at most, where its reading
 * here counts as one), we have it a few times at most, and each of the two is at home in both.
 */
function twoForOne(ours: string, first: string, second: string, evidence: WordEvidence | null, layerMay = 0): Candidate | null {
  const mine = partsOf(ours);
  if (MARK.test(second) && MARK.test(mine.trail) && mine.trail !== second && mine.lead + mine.core === first) {
    return { to: [first + second], rule: 'punctuation', forIt: 1, forOurs: 1, pictures: 1 };
  }
  const head = partsOf(first);
  const tail = partsOf(second);
  const whole = wordKey(head.core) + wordKey(tail.core);
  if (!isLetters(mine.core) || !isLetters(head.core) || !isLetters(tail.core) || head.core.length < 2 || tail.core.length < 2 || head.trail || tail.lead || wordKey(mine.core) !== whole) return null;
  const bookForIt = evidence !== null && count(evidence.ours, mine.core) <= FEW_OF_OURS && count(evidence.layer, mine.core) <= layerMay && atHomeInBoth(head.core, evidence) && atHomeInBoth(tail.core, evidence);
  const to = [mine.lead + mine.core.slice(0, head.core.length), mine.core.slice(head.core.length) + mine.trail];
  return { to, rule: 'joined', forIt: 0, forOurs: 1, pictures: 1, ...(bookForIt ? { settled: true as const } : {}) };
}

/** Words at a line's end that the layer does not have, where it has the line up to them: specks of the border or the art. */
function specksAtEnd(hunk: Hunk, tokens: readonly OcrWord[]): WordEdit | null {
  if (hunk.theirs.length || !hunk.ours.length || !hunk.before || hunk.at + hunk.ours.length !== tokens.length) return null;
  const extra = tokens.slice(hunk.at);
  const isSpeck = (word: OcrWord): boolean => !/[A-Za-z0-9]/.test(word.text) || (word.text.length <= SPECK_LETTERS && word.confidence < SPECK_CONFIDENCE);
  return extra.every(isSpeck) ? { at: hunk.at, count: extra.length, to: [], rule: 'speck-end' } : null;
}

/**
 * A candidate we think of ourselves for a word both readings have alike: a hyphen between two small
 * words ("on-its") is a speck where the book has no such compound, and a semicolon before a word in
 * small letters may be a comma under a speck. No witness reads the candidate yet, so two pictures
 * must, and more of them than read ours.
 */
function ownDoubt(token: string, next: string | undefined, evidence: WordEvidence | null): Candidate | null {
  const hyphened = /^([A-Za-z]+)-([A-Za-z]+)([.,;:]?)$/.exec(token);
  if (hyphened && isSmallWord(hyphened[1] ?? '') && isSmallWord(hyphened[2] ?? '')) {
    const unknown = evidence !== null && count(evidence.ours, token) <= 1 && count(evidence.layer, token) <= 1;
    return { to: [hyphened[1] ?? '', (hyphened[2] ?? '') + (hyphened[3] ?? '')], rule: 'speck-hyphen', forIt: unknown ? 1 : 0, forOurs: 1, pictures: 2 };
  }
  if (/[A-Za-z];$/.test(token) && next !== undefined && /^[a-z]/.test(next)) return { to: [`${token.slice(0, -1)},`], rule: 'punctuation', forIt: 0, forOurs: 0, pictures: 2 };
  return null;
}

/**
 * A word divided at the line's end whose hyphen we lost and the layer has ("Counter" / "spell"):
 * the hyphen is put back where the book knows the two halves as one word.
 */
function lostHyphen(ours: string, theirs: string, nextWord: string | undefined, evidence: WordEvidence | null): boolean {
  const mine = partsOf(ours);
  const next = partsOf(nextWord ?? '');
  if (!evidence || theirs !== `${ours}-` || !isLetters(mine.core) || mine.trail || !/^[a-z]+$/.test(next.core) || next.lead) return false;
  const whole = mine.core + next.core;
  return count(evidence.ours, whole) >= 1 || count(evidence.layer, whole) >= AT_HOME;
}

/**
 * What stands in place of a word with an odd character where the layer has no clean reading beside
 * it: what two pictures read there, if that is near; or what one reads there, where it is a word at
 * home in the book that the odd character alone keeps ours from being.
 */
function oddWithoutLayer(token: string, look: string | null, spot: Spot, evidence: WordEvidence | null): string | null {
  const agreed = agreedWord(look, spot);
  const seen = agreed !== null && !isOdd(agreed)
    ? agreed
    : wordsAt(look, spot).find((word) => !isOdd(word) && isCleanWord(partsOf(word).core) && atHomeInBoth(word, evidence) && distance(word, token) <= 1);
  return seen !== undefined && seen !== token && distance(seen, token) <= MOST_LETTERS_OFF ? seen : null;
}

/** What the layer offers for one word of ours: its one or two words there, the specks it has beside them left out. */
function candidateFor(mine: string, theirs: readonly string[], evidence: WordEvidence | null): Candidate | null {
  const [first, second] = theirs;
  if (first !== undefined && second !== undefined && theirs.length === 2) {
    const asTwo = twoForOne(mine, first, second, evidence);
    if (asTwo) return asTwo;
  }
  const [solid, further] = theirs.filter((word) => /[A-Za-z0-9]/.test(word));
  if (solid === undefined || theirs.length > 3) return null;
  return further === undefined ? sameSpot(mine, solid, evidence) : null;
}

/**
 * The replacements for one line's words. `words` are ours and `layer` the embedded layer's words of
 * the same line, `nextWord` the word the next line begins with; `looks` hands out the second looks
 * taken at the line, and notes the spots it is asked about (the same spots whatever the book's words
 * say, so a scan knows them without the book).
 */
export function wordEdits(words: readonly OcrWord[], layer: readonly string[], evidence: WordEvidence | null, looks: Looks, nextWord?: string): WordEdit[] {
  const ours = words.map((word) => plainToken(word.text));
  const edits: WordEdit[] = [];
  const settled = new Set<number>();
  const lookAround = (at: number): Look => looks.at(spanOf(words.slice(Math.max(0, at - WORDS_AROUND), at + 1 + WORDS_AROUND)), 'line');
  const spotAt = (at: number): Spot => ({ before: ours[at - 1] ?? '', after: ours[at + 1] ?? '' });
  const decide = (at: number, candidate: Candidate): void => {
    settled.add(at);
    const votes = pictureVotes(lookAround(at)(), spotAt(at), candidate.to, ours.slice(at, at + 1));
    const byVote = votes.first >= candidate.pictures && candidate.forIt + votes.first > candidate.forOurs + votes.second;
    if (candidate.settled || byVote) edits.push({ at, count: 1, to: candidate.to, rule: candidate.rule });
  };
  for (const hunk of hunksOf(ours, layer.map(plainToken))) {
    const specks = specksAtEnd(hunk, words);
    if (specks) {
      for (let index = specks.at; index < specks.at + specks.count; index++) settled.add(index);
      edits.push(specks);
      continue;
    }
    const [mine] = hunk.ours;
    if (hunk.ours.length !== 1 || mine === undefined) continue;
    const candidate = candidateFor(mine, hunk.theirs, evidence);
    const [only] = hunk.theirs;
    if (!candidate && only !== undefined && hunk.theirs.length === 1 && hunk.at === ours.length - 1 && lostHyphen(mine, only, nextWord, evidence)) {
      settled.add(hunk.at);
      edits.push({ at: hunk.at, count: 1, to: [only], rule: 'line-end-hyphen' });
    } else if (candidate) decide(hunk.at, candidate);
  }
  ours.forEach((token, at) => {
    if (settled.has(at)) return;
    const candidate = ownDoubt(token, ours[at + 1], evidence);
    if (candidate) decide(at, candidate);
    else if (isOdd(token)) {
      const seen = oddWithoutLayer(token, lookAround(at)(), spotAt(at), evidence);
      if (seen !== null) edits.push({ at, count: 1, to: [seen], rule: 'odd-character' });
    }
  });
  return edits.sort((a, b) => a.at - b.at);
}

/**
 * A line's words with the replacements made: a word put in another's place takes its box, two for
 * one share it by their letters. `line` is the line's index in its statblock, which each change names.
 */
export function withEdits(words: readonly OcrWord[], edits: readonly WordEdit[], line = 0): { words: OcrWord[]; changes: WordChange[] } {
  const out: OcrWord[] = [];
  const changes: WordChange[] = [];
  let at = 0;
  for (const edit of edits) {
    if (edit.at < at) continue;
    out.push(...words.slice(at, edit.at));
    const replaced = words.slice(edit.at, edit.at + edit.count);
    const first = replaced[0];
    const last = replaced[replaced.length - 1];
    if (first && last) {
      const letters = edit.to.reduce((sum, text) => sum + text.length, 0) || 1;
      let x = first.x0;
      for (const text of edit.to) {
        const x1 = x + (last.x1 - first.x0) * text.length / letters;
        out.push({ ...first, text, x0: x, x1, y1: Math.max(first.y1, last.y1) });
        x = x1;
      }
      changes.push({ line, from: replaced.map((word) => word.text).join(' '), to: edit.to.join(' '), rule: edit.rule });
    }
    at = edit.at + edit.count;
  }
  out.push(...words.slice(at));
  return { words: out, changes };
}
