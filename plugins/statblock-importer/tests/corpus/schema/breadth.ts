import { writeFileSync } from 'node:fs';
import { scoreBook, scoreRow, SCORE_HEAD, shareRight, totalOf, writtenBy } from './bookScore';
import { breadthBook } from './breadthBooks';
import { sloppyFrames } from './sloppy';

/** The breadth books, frames given: `node breadth.js <folder/book,…> [reader] [stress] [notes file]`. */

const [names = '', reader = 'schema', stress = '', notesFile = ''] = process.argv.slice(2);
const scores = names.split(',').map((name) => {
  const book = breadthBook(name);
  const frames = stress ? sloppyFrames(book.targets)[stress] ?? [] : book.targets;
  return scoreBook(book, book.targets, writtenBy(reader, book, frames));
});
console.log(SCORE_HEAD);
for (const score of scores) console.log(scoreRow(score.hash.slice(0, 11), score));
console.log(scoreRow('all', totalOf(scores)), ` mean ${((100 * scores.reduce((sum, own) => sum + shareRight(own), 0)) / scores.length).toFixed(1)}`);
if (notesFile) writeFileSync(notesFile, `${scores.flatMap((score) => score.notes.map((note) => `${reader}\t${note}`)).join('\n')}\n`);
