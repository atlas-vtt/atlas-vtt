import type { OcrWord, WordCounts } from '../scanTypes';
import { wordKey } from '../vocabulary';
import { compactName } from './knownNames';
import type { ReadLine } from './lines';
import type { Look } from './looks';
import { clean, distance } from './textDistance';

/** From this confidence on, the recogniser's reading of a word is taken as it is. */
const SURE_OF_A_WORD = 88;
const SMALL_WORDS: ReadonlySet<string> = new Set(['of', 'the', 'and', 'in', 'to', 'with', 'a', 'an', 'or', 'for', 'from', 'on', 'at']);
/** What a name's words never hold: a reading of the name line is split into words at these. */
const NOT_IN_A_NAME = /[^A-Za-z0-9'\u2019() -]/g;
/** A known name is held to a reading this many letters from it, and neither may be shorter than `LEAST_KNOWN` letters. */
const KNOWN_NEAR = 2;
const LEAST_KNOWN = 3;

/** Where a name's words may be found in plain text. */
export interface NameVocabulary {
  readonly pageWords?: WordCounts | undefined;
  readonly bookWords?: WordCounts | undefined;
  /** The words of the statblock's own body. */
  readonly ownWords?: WordCounts | undefined;
  /** The names a picture of the name line is held to, by `compactName`. */
  readonly knownNames?: ReadonlyMap<string, string> | undefined;
}

export interface SettledName {
  readonly name: string;
  /** Whether every word of it was found in plain text or read with confidence. */
  readonly sure: boolean;
  /** Whether every word of it stands in plain text just as it was read: nothing was put right, nothing taken on trust. */
  readonly sighted: boolean;
}

/**
 * A name in title case. A single letter that an apostrophe cuts short inside a hyphenated name stays
 * small ("Will-o'-Wisp"); one that begins a word before an apostrophe is a particle, and the name
 * after it has its own capital. The particle itself is small where it is an elided "de" or "le"
 * ("d'Arc"), as names are written, and a capital otherwise ("O'Hound").
 */
function titleCase(name: string): string {
  const capital = (_: string, lead: string, letter: string): string => (/^[dl]['\u2019]$/.test(lead) ? lead : lead.toUpperCase()) + letter.toUpperCase();
  return name.toLowerCase().split(' ')
    .map((word, i) => (i && SMALL_WORDS.has(word) ? word : word.replace(/(^[a-z]['\u2019]|^|[-(/])([a-z])(?!['\u2019]-)/g, capital)))
    .join(' ');
}

/** All capitals or a capitalised word, with nothing in it a misreading leaves behind. */
function isCleanlySet(word: string): boolean {
  return /^[A-Z]+(?:['\u2019-][A-Z]+)*$/.test(word) || /^[A-Z][a-z]+(?:['\u2019-][A-Za-z][a-z]*)*$/.test(word);
}

/** A number or a word of a note in brackets ("(Type 3)"): words of a name no plain text needs to bear out. */
function isNumberOrNote(word: string): boolean {
  return /^\(|\)$/.test(word) || /^\d+$/.test(word);
}

function wordsOf(text: string): string[] {
  return text.replace(NOT_IN_A_NAME, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
}

/** The name's own words: what stands far to the right of them in the name's band is ornament. */
export function nameWords(line: ReadLine): readonly OcrWord[] {
  const words = line.words;
  const height = Math.max(...words.map((word) => word.y1 - word.y0));
  let end = 1;
  for (let word = words[end], before = words[end - 1]; word && before && word.x0 - before.x1 < height * 2.5; word = words[end], before = words[end - 1]) end++;
  return words.slice(0, end);
}

export function nameText(line: ReadLine): string {
  return clean(nameWords(line).map((word) => word.text).join(' '));
}

/** How sure the recogniser was of a word of the name line. */
export function nameConfidence(line: ReadLine): (word: string) => number {
  return (word) => line.words.find((candidate) => candidate.text.replace(NOT_IN_A_NAME, '') === word)?.confidence ?? 0;
}

/** The word of the vocabulary nearest to a misread one, if any is near enough. */
function nearestWord(word: string, { pageWords, bookWords, ownWords }: NameVocabulary): string | null {
  const key = wordKey(word);
  const limit = key.length <= 4 ? 1 : 2;
  let best: { candidate: string; score: number } | null = null;
  const sources: readonly (readonly [WordCounts | undefined, number])[] = [[ownWords, 1], [pageWords, 2], [bookWords, 3]];
  for (const [source, floor] of sources) {
    for (const [candidate, count] of source ?? []) {
      if (count < floor || Math.abs(candidate.length - key.length) > 1 || candidate.length < 3 || (source === bookWords && key.length <= 5)) continue;
      const d = distance(key, candidate);
      if (d > limit) continue;
      const nearness = source === ownWords ? 0.4 : source === pageWords ? 0.2 : 0;
      const score = d - nearness - Math.min(count, 5) * 0.02;
      if (!best || score < best.score) best = { candidate, score };
    }
  }
  return best?.candidate ?? null;
}

/**
 * A statblock's name is set in display capitals, which read worst of all; the page around it spells
 * the same name in plain text. Each word of the reading is held to the statblock's own words, the
 * page's and the book's, and to the embedded layer's reading of the same word; what follows the last
 * word found there is ornament.
 */
export function settleName(read: string, layer: string | undefined, vocabulary: NameVocabulary = {}, confidence: (word: string) => number = () => 0): SettledName {
  const { pageWords, bookWords, ownWords } = vocabulary;
  const tokens = wordsOf(read);
  const layerTokens = wordsOf(layer ?? '');
  if (!pageWords && !bookWords && !ownWords) return { name: titleCase(tokens.join(' ')), sure: true, sighted: false };
  // how often a word stands in plain text: in this statblock, in the book's statblocks, on the pages around (where one sighting may be the name itself)
  const seen = (word: string): boolean => {
    const key = wordKey(word);
    return (ownWords?.get(key) ?? 0) + ((bookWords?.get(key) ?? 0) >= 2 ? 1 : 0) + ((pageWords?.get(key) ?? 0) >= 2 ? 1 : 0) > 0;
  };
  // how much the statblock's own text and the pages around speak of a word
  const sightings = (word: string): number => {
    const key = wordKey(word);
    return 3 * (ownWords?.get(key) ?? 0) + (pageWords?.get(key) ?? 0);
  };
  // a word that stands in plain text as it was read: in the statblock's own body or twice on the pages around. The book's
  // statblocks do not count here: their names are in them, and a name's word misread alike in several ("ApuLT") is no sighting.
  const inPlainText = (word: string): boolean => (ownWords?.get(wordKey(word)) ?? 0) > 0 || (pageWords?.get(wordKey(word)) ?? 0) >= 2;
  // … or needs no sighting: a small word, a number, a note in brackets
  const isSighted = (word: string): boolean => isNumberOrNote(word) || inPlainText(word) || SMALL_WORDS.has(word.toLowerCase())
    || (word.includes('-') && word.split('-').every((piece) => inPlainText(piece)));
  // where the two readings have not the same number of words (ornament read as one), the layer's word for ours is the one word of it near ours
  const layerTwin = (word: string): string | undefined => {
    const near = layerTokens.filter((layerWord) => wordKey(layerWord) !== wordKey(word) && distance(wordKey(layerWord), wordKey(word)) <= 2);
    return near.length === 1 ? near[0] : undefined;
  };
  const out = tokens.map((word, i): { word: string; ok: boolean } => {
    // both readings are words: the one the page speaks of more, unless ours is read with confidence
    const other = layerTokens.length === tokens.length ? layerTokens[i] : layerTwin(word);
    if (other && wordKey(other) !== wordKey(word) && seen(word) && seen(other) && confidence(word) < SURE_OF_A_WORD
      && distance(wordKey(other), wordKey(word)) <= 2 && sightings(other) > sightings(word) + 1) return { word: other, ok: true };
    if (isNumberOrNote(word) || seen(word)) return { word, ok: true };
    const pieces = word.split('-');
    if (pieces.length > 1 && pieces.every((piece) => seen(piece))) return { word, ok: true };
    if (confidence(word) >= SURE_OF_A_WORD) return { word, ok: true };
    // the layer's reading of the same word: taken when it is a word seen in plain text, or when it is cleanly set and ours is not
    const twin = [other, ...layerTokens].find((layerWord) => layerWord && wordKey(layerWord).length >= 3 && distance(wordKey(layerWord), wordKey(word)) <= 2
      && (seen(layerWord) || (isCleanlySet(layerWord) && (!isCleanlySet(word) || confidence(word) < 70))));
    if (twin) return { word: twin, ok: true };
    const fix = wordKey(word).length >= 3 ? nearestWord(word, vocabulary) : null;
    return fix ? { word: fix, ok: true } : { word, ok: false };
  });
  for (let last = out[out.length - 1]; out.length > 1 && last && !last.ok && wordKey(last.word).length <= 3; last = out[out.length - 1]) out.pop();
  // ours is the layer's name and more, and what is more reads as no word seen anywhere: ornament beside the name, read as letters
  const begins = layerTokens.length > 0 && layerTokens.length < out.length && layerTokens.every((word, i) => wordKey(word) === wordKey(out[i]?.word ?? ''));
  if (begins && layerTokens.every((word) => seen(word)) && tokens.slice(layerTokens.length).every((word) => !seen(word))) {
    return { name: titleCase(layerTokens.join(' ')), sure: true, sighted: false };
  }
  // nothing of ours holds, and every word of the layer's name is seen in plain text: the layer's name
  if (out.some((token) => !token.ok) && layerTokens.length && layerTokens.length <= 6 && layerTokens.every((word) => seen(word))) {
    return { name: titleCase(layerTokens.join(' ')), sure: true, sighted: false };
  }
  const sighted = out.length > 0 && out.length === tokens.length && out.every((token, i) => token.word === tokens[i] && isSighted(token.word));
  return { name: titleCase(out.map((token) => token.word).join(' ')), sure: sighted || out.every((token) => token.ok), sighted };
}

/**
 * A picture's reading of a name line without the specks at its ends: a picture is cut with room
 * around the name, and what stands beside it (ornament, the border) reads as a character or two. A
 * bracket's closing word is no speck where the bracket was opened before it ("(Type 3)").
 */
function withoutSpecks(words: readonly string[]): string[] {
  const isWord = (word: string): boolean => /[A-Za-z]{2}/.test(word);
  let from = 0;
  let to = words.length;
  while (from < to && !isWord(words[from] ?? '')) from++;
  while (to > from && !isWord(words[to - 1] ?? '') && !(/\)$/.test(words[to - 1] ?? '') && words.slice(from, to - 1).some((word) => word.startsWith('(')))) to--;
  return words.slice(from, to);
}

/** The names a second look's pictures read, each with how many pictures read it so (letter for letter, in any case), most first. */
function namesSeen(look: string | null): { text: string; pictures: number }[] {
  const seen = new Map<string, { text: string; pictures: number }>();
  for (const reading of (look ?? '').split('\n')) {
    const text = withoutSpecks(wordsOf(clean(reading))).join(' ');
    const key = text.toLowerCase();
    if (text) seen.set(key, { text: seen.get(key)?.text ?? text, pictures: (seen.get(key)?.pictures ?? 0) + 1 });
  }
  return [...seen.values()].sort((a, b) => b.pictures - a.pictures);
}

/** Whether a name's key lies near a known name without being one. */
function nearAKnownName(key: string, known: ReadonlyMap<string, string>): boolean {
  return key.length >= LEAST_KNOWN && !known.has(key) && [...known.keys()].some((name) => Math.abs(name.length - key.length) <= KNOWN_NEAR && distance(name, key) <= KNOWN_NEAR);
}

/** Whether every word of a name stands in the statblock's own body, small words and notes aside. */
function inOwnBody(name: string, ownWords: WordCounts | undefined): boolean {
  return wordsOf(name).every((word) => isNumberOrNote(word) || SMALL_WORDS.has(word.toLowerCase()) || (ownWords?.get(wordKey(word)) ?? 0) > 0);
}

/** The known name one of a look's pictures read near one of our keys. */
function knownNameSeen(readings: readonly { text: string }[], ours: readonly string[], known: ReadonlyMap<string, string>): string | null {
  for (const { text } of readings) {
    const key = compactName(text);
    const name = known.get(key);
    if (name && key.length >= LEAST_KNOWN && ours.some((own) => own.length >= LEAST_KNOWN && distance(key, own) <= KNOWN_NEAR)) return name;
  }
  return null;
}

/**
 * The name as `settleName` has it, held to second looks at the name's line where its words do not
 * all stand in plain text as read. Display capitals that a band's reading runs together or garbles
 * ("ANCIENTRED", "Teer") often read right when the line is cut out alone; a look's reading counts
 * like ours, by the same sightings: one whose every word stands in plain text is the name. Where
 * nothing is sighted and our own reading is not sure, a name two pictures read alike is.
 *
 * A known name is a closed list, as the headings are: one picture that reads a known name near ours
 * or the layer's is the name, over our reading however sure and over other readings of more
 * pictures. A name near a known one but not it is held to its pictures even where the pages around
 * spell it, since a misread name may be another statblock's word there ("Bear" beside the Black Bear
 * for the Bat); spelled in its own body, it stands.
 *
 * @param looks the looks at the name's line, in the order they are to be asked: in the cleaned picture, then in the picture as scanned
 */
export function settleSeenName(read: string, layer: string | undefined, vocabulary: NameVocabulary, confidence: (word: string) => number, looks: readonly Look[]): SettledName {
  const own = settleName(read, layer, vocabulary, confidence);
  const known = vocabulary.knownNames ?? new Map<string, string>();
  const ownKey = compactName(own.name);
  if (own.sighted && (!nearAKnownName(ownKey, known) || inOwnBody(own.name, vocabulary.ownWords))) return own;
  const ours = known.has(ownKey) ? [] : [ownKey, compactName(layer ?? '')];
  const seen = new Map<string, { text: string; pictures: number }>();
  for (const look of looks) {
    const readings = namesSeen(look());
    const knownName = knownNameSeen(readings, ours, known);
    if (knownName) return { name: knownName, sure: true, sighted: false };
    if (own.sighted) return own;
    for (const { text, pictures } of readings) {
      const settled = settleName(text, layer, vocabulary);
      if (settled.sighted) return settled;
      const key = text.toLowerCase();
      seen.set(key, { text, pictures: (seen.get(key)?.pictures ?? 0) + pictures });
    }
    if (own.sure) return own;
    const agreed = [...seen.values()].find(({ pictures }) => pictures >= 2);
    if (agreed) return { name: titleCase(agreed.text), sure: true, sighted: false };
  }
  return own;
}
