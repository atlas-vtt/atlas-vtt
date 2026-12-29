import { breadthBook } from './breadthBooks';
import { keptBook } from './keptBooks';
import { correctedSession } from './schemaUser';

/** The simulated user on each book, frames given: `node user.js <hash or folder/book,…> [corrections] [steps]`. */

const [hashes = '', most = '8', detail = ''] = process.argv.slice(2);
const sessions = hashes.split(',').map((hash) => {
  const book = hash.includes('/') ? breadthBook(hash) : keptBook(hash);
  return { hash, session: correctedSession(book, book.targets, Number(most)) };
});
const curve = Array.from({ length: Number(most) + 1 }, () => 0);
let atoms = 0;
for (const { hash, session } of sessions) {
  atoms += session.atoms;
  curve.forEach((_, at) => {
    curve[at] = (curve[at] ?? 0) + (at === 0 ? session.start : session.steps[Math.min(at, session.steps.length) - 1]?.right ?? session.start);
  });
  const share = (right: number): string => ((100 * right) / session.atoms).toFixed(1);
  console.log(`${hash} ${share(session.start)} -> ${[...session.steps.map((step) => share(step.right))].join(' ')} | obeyed ${session.steps.filter((step) => step.obeyed).length}/${session.steps.length}, carried to ${session.steps.map((step) => step.carried).join(' ')}, broke ${session.steps.reduce((sum, step) => sum + step.broken.length, 0)}`);
  if (detail) for (const step of session.steps) console.log(`    ${step.obeyed ? ' ' : '!'} ${step.correction.slice(0, 130)} | carried ${step.carried}, mended ${step.mended}, broke ${step.broken.length}${step.broken.length > 0 ? `: ${step.broken.slice(0, 3).join(' ; ').slice(0, 160)}` : ''}`);
}
const steps = sessions.flatMap(({ session }) => session.steps);
console.log(`all: ${curve.map((right) => ((100 * right) / atoms).toFixed(1)).join(' ')} | ${steps.length} corrections, obeyed ${steps.filter((step) => step.obeyed).length}, mended ${steps.reduce((sum, step) => sum + step.mended, 0)}, broke ${steps.reduce((sum, step) => sum + step.broken.length, 0)} (${steps.reduce((sum, step) => sum + step.strayed, 0)} on other statblocks), carried further in ${steps.filter((step) => step.carried > 0).length}`);
