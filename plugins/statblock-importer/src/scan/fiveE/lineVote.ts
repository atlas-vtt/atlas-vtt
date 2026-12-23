import type { WordEvidence } from '../scanTypes';
import { isAbilityRow, TABLE_HEADING } from './abilityTable';
import { mergeSigns, type ReadLine } from './lines';
import type { Looks } from './looks';
import { clean } from './textDistance';
import { withEdits, wordEdits, type WordChange } from './wordVote';

/**
 * The lines with the word vote taken in each of those `takes` names (`wordVote.ts`), and every word
 * it replaced. The ability table's heading and rows are numbers and tags, which the table's own
 * reading settles: they are left as they are, and so is a line whose text is not its words one by
 * one (specks were cleaned off it).
 */
export function voteLines(lines: readonly ReadLine[], takes: (line: ReadLine, index: number) => boolean, evidence: WordEvidence | null, looks: Looks): { lines: ReadLine[]; changes: WordChange[] } {
  const changes: WordChange[] = [];
  const voted = lines.map((line, index): ReadLine => {
    if (!takes(line, index) || isAbilityRow(line) || TABLE_HEADING.test(line.text) || line.tokens.map((word) => word.text).join(' ') !== line.text) return line;
    const next = lines[index + 1];
    const edits = wordEdits(line.tokens, line.layerWords.map((word) => word.text), evidence, looks, next?.part === line.part ? next.tokens[0]?.text : undefined);
    if (!edits.length) return line;
    const made = withEdits(line.tokens, edits, index);
    changes.push(...made.changes);
    return { ...line, tokens: made.words, words: mergeSigns(made.words), text: clean(made.words.map((word) => word.text).join(' ')) };
  });
  return { lines: voted.filter((line) => line.text !== ''), changes };
}
