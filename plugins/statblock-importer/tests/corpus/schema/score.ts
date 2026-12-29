import { writeFileSync } from 'node:fs';
import { pairUp } from '../unknownMatch';
import { scoreBook, scoreRow, SCORE_HEAD, shareRight, todaysTargets, totalOf, writtenBy, type BookScore, type Frame } from './bookScore';
import { keptBook, type KeptBook } from './keptBooks';
import { sloppyFrames } from './sloppy';

/**
 * The written draft against the truth: `node score.js <hash,…> <reader,…> [frames] [notes file]`. Frames: `truth`,
 * `1`, `2`, `3`, `8` (found after so many boxes) or `sloppy` (the truth's, off as a hand would draw them).
 */

const [hashes = '', readers = 'schema', source = 'truth', notesFile = ''] = process.argv.slice(2);
const books = hashes.split(',').map(keptBook);
const notes: string[] = [];

function scored(book: KeptBook, reader: string, frames: readonly Frame[]): BookScore {
  const began = performance.now();
  const written = writtenBy(reader, book, frames);
  const ms = performance.now() - began;
  // What is printed is what the true frame holds, wherever the drawn one lies.
  return { ...scoreBook(book, book.targets, written, reader === 'today' ? todaysTargets(book) : book.targets), ms };
}

/** Frames of a finding run: the statblock each truth found, none where it found none. */
function scoredFound(book: KeptBook, reader: string): BookScore {
  const frames = book.found[source] ?? [];
  const written = writtenBy(reader, book, frames);
  const pairs = pairUp(frames, book.truths);
  const at = (index: number): number => pairs.get(index) ?? -1;
  return scoreBook(book, book.truths.map((_, index) => frames[at(index)]), book.truths.map((_, index) => written[at(index)]), reader === 'today' ? todaysTargets(book) : book.targets);
}

function table(reader: string, score: (book: KeptBook) => BookScore, each: boolean): void {
  const scores = books.map(score);
  if (each) for (const own of scores) console.log(scoreRow(own.hash.slice(0, 11), own));
  console.log(scoreRow(reader, totalOf(scores)), ` mean ${((100 * scores.reduce((sum, own) => sum + shareRight(own), 0)) / scores.length).toFixed(1)}`);
  for (const own of scores) notes.push(...own.notes.map((note) => `${reader}\t${note}`));
}

console.log(SCORE_HEAD);
const chosen = readers.split(',');
for (const reader of chosen) {
  if (source === 'sloppy') {
    const all = books.map((book) => ({ book, frames: sloppyFrames(book.truths) }));
    for (const stress of Object.keys(all[0]?.frames ?? {}).filter((each) => !process.env.STRESS || process.env.STRESS.split(',').includes(each))) table(stress, (book) => scored(book, reader, all.find((each) => each.book === book)?.frames[stress] ?? []), false);
  } else table(reader, (book) => (source === 'truth' ? scored(book, reader, reader === 'today' ? book.today.map((frame, at) => ({ ...frame, parts: book.truths[at]?.parts ?? [] })) : book.truths) : scoredFound(book, reader)), chosen.length === 1);
}
if (notesFile) writeFileSync(notesFile, `${notes.join('\n')}\n`);
