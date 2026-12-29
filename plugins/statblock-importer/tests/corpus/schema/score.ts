import { writeFileSync } from 'node:fs';
import { pairUp } from '../unknownMatch';
import { scoreBook, shareRight, totalOf, writtenBy, type BookScore, type Frame } from './bookScore';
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
  return { ...scoreBook(book, book.truths, written), ms };
}

/** Frames of a finding run: the statblock each truth found, none where it found none. */
function scoredFound(book: KeptBook, reader: string): BookScore {
  const frames = book.found[source] ?? [];
  const written = writtenBy(reader, book, frames);
  const pairs = pairUp(frames, book.truths);
  const at = (index: number): number => pairs.get(index) ?? -1;
  return scoreBook(book, book.truths.map((_, index) => frames[at(index)]), book.truths.map((_, index) => written[at(index)]));
}

const percent = (part: number, whole: number, width = 6): string => (whole === 0 ? '-' : ((100 * part) / whole).toFixed(1)).padStart(width);

function row(label: string, score: BookScore): string {
  const token = Object.values(score.tokens).map((each) => `${String(each.right).padStart(4)}/${each.empty}/${each.doubted}/${each.silent}`).join(' ');
  return `${label.padEnd(12)}${percent(100 * shareRight(score), 100)} ${percent(score.right, score.atoms)} |${percent(score.silent, score.atoms)} ${String(score.silent).padStart(4)} |${percent(score.falseDoubts, score.right)}${percent(score.doubted, score.cells)} | ${token.padEnd(44)} |${percent(score.lost, score.printed)}${percent(score.kept, score.neighbours)} ${String(score.invented).padStart(5)} |${percent(score.sameKey, score.keys)} |${percent(score.digitsRight, score.digits)}${percent(score.signsRight, score.signs)} ${score.ms.toFixed(0).padStart(5)}`;
}

const head = `${''.padEnd(12)} right  atoms | silent     n | false  items | hit points   armour   initiative (ok/empty/doubt/silent) | lost%  order  inv. | same key | digits signs    ms`;

function table(reader: string, score: (book: KeptBook) => BookScore, each: boolean): void {
  const scores = books.map(score);
  if (each) for (const own of scores) console.log(row(own.hash.slice(0, 11), own));
  console.log(row(reader, totalOf(scores)), ` mean ${((100 * scores.reduce((sum, own) => sum + shareRight(own), 0)) / scores.length).toFixed(1)}`);
  for (const own of scores) notes.push(...own.notes.map((note) => `${reader}\t${note}`));
}

console.log(head);
const chosen = readers.split(',');
for (const reader of chosen) {
  if (source === 'sloppy') {
    const all = books.map((book) => ({ book, frames: sloppyFrames(book.truths) }));
    for (const stress of Object.keys(all[0]?.frames ?? {}).filter((each) => !process.env.STRESS || process.env.STRESS.split(',').includes(each))) table(stress, (book) => scored(book, reader, all.find((each) => each.book === book)?.frames[stress] ?? []), false);
  } else table(reader, (book) => (source === 'truth' ? scored(book, reader, reader === 'today' ? book.today.map((frame, at) => ({ ...frame, parts: book.truths[at]?.parts ?? [] })) : book.truths) : scoredFound(book, reader)), chosen.length === 1);
}
if (notesFile) writeFileSync(notesFile, `${notes.join('\n')}\n`);
