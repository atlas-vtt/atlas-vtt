import { gmCommentsIn } from '../../utils/gmComments';
import { codeIn } from './codeSpans';
import { fencesOf, isPluginBlock, type Fences } from './fences';
import { Findings } from './findings';
import { hideElements } from './hiddenElements';
import { isBlank, noteLines, type NoteLine } from './noteLines';

/** The name a block is linked by, at the end of its last line (`^orlok-is-the-heir`), which reading view never shows. */
const BLOCK_NAME = /(?:^|[ \t])\^[a-z0-9-]+[ \t]*$/i;
const FENCE = /(?:`{3,}|~{3,})[ \t]*([^\s`~]+)/g;

/** Hides the blocks plugins read and what a fence says after its language. After the first fence that is not plain, a block a plugin may read is in doubt. */
function hideBlocks(text: string, { all, torn }: Fences, findings: Findings): void {
  for (const { from, to, language, info, infoEnd } of all) {
    if (isPluginBlock(language)) findings.hide(from, to);
    else findings.hide(info, infoEnd);
  }
  if (torn === Infinity) return;
  FENCE.lastIndex = torn;
  for (let found = FENCE.exec(text); found !== null; found = FENCE.exec(text)) if (isPluginBlock(found[1] ?? '')) return findings.inDoubt(found.index, 'a block of code (```)');
}

/** Hides the comments the GM wrote for themselves (`gmComments.ts`), or puts all from the first mark on in doubt. */
function hideComments(text: string, start: number, findings: Findings): void {
  const { comments, unclearFrom } = gmCommentsIn(text.slice(start));
  for (const [from, to] of comments) findings.hideComment(start + from, start + to);
  if (unclearFrom < Infinity) findings.inDoubt(start + unclearFrom, 'a comment mark (%% or <!--)');
}

const FOOTNOTE = /\[\^([^\]\s]+)\](:?)/g;

/** Hides the footnotes no word players read refers to (none in the note's properties, nor past what is in doubt), and of two by one name the first, which reading view leaves out, each with what is indented under it. */
function hideUnusedFootnotes(text: string, start: number, lines: readonly NoteLine[], findings: Findings): void {
  const found = [...text.matchAll(FOOTNOTE)].filter(({ index }) => index >= start);
  if (found.length === 0) return;
  const code = codeIn(text, start);
  const starts = new Set(lines.map(({ at }) => at));
  const begins = ({ index, 2: colon }: RegExpExecArray): boolean => colon === ':' && starts.has(index);
  const used = new Set(found.filter((each) => !begins(each) && each.index < findings.doubtFrom && findings.hidden[each.index] === 0 && code[each.index] === 0).map(([, name = '']) => name.toLowerCase()));
  const definitions = new Map(found.filter(begins).map(({ 1: name = '', index }) => [index, name.toLowerCase()]));
  const shown = new Set([...new Map([...definitions].map(([index, name]) => [name, index]))].flatMap(([name, index]) => (used.has(name) ? [index] : [])));
  for (const [index, line] of lines.entries()) {
    if (!definitions.has(line.at) || shown.has(line.at)) continue;
    let [last, blank] = [index, false];
    for (let next = index + 1; next < lines.length; next += 1) {
      const own = lines[next];
      if (own === undefined || definitions.has(own.at)) break;
      const empty = isBlank(own);
      if (!empty && blank && (own.column <= line.column || own.quotes < line.quotes)) break;
      blank = empty;
      if (!empty) last = next;
    }
    findings.hide(line.at, lines[last]?.to ?? text.length);
  }
}

/**
 * Marks what of a note is not for players: the GM's comments (`%% %%`, `<!-- -->`), what a page never
 * shows of its HTML and, unless `blocks` is false, the fenced blocks plugins read, what a fence says
 * after its language, the names of blocks and unused footnotes.
 *
 * Obsidian's reading view, its editor and a browser each pair marks in their own way once one is torn
 * or stands in code, a link or a tag. Atlas does not guess whom to follow: comments are taken out
 * of a plain text alone, and any other is in doubt from its first mark on (`gmComments.ts`, `Findings.doubtFrom`).
 */
export function hiddenIn(text: string, start = 0, blocks = true): Findings {
  const findings = new Findings(text.length);
  const lines = noteLines(text, start);
  const fences = fencesOf(text, lines);
  if (blocks) hideBlocks(text, fences, findings);
  hideComments(text, start, findings);
  hideElements(text, start, findings);
  if (!blocks) return findings;
  for (const line of lines) {
    const name = BLOCK_NAME.exec(text.slice(line.at, line.to));
    if (name !== null) findings.hide(line.at + name.index, line.to);
  }
  hideUnusedFootnotes(text, start, lines, findings);
  return findings;
}
