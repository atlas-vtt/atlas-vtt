import type { Evidence } from './bookEvidence';
import type { Draft } from './drafts';
import { nameable, styledRuns, VALUE_END, VALUE_START } from './lineLabels';
import { endsSentence, firstLook, keyOf, lineText, sizeOf, textOf, wholeLook, type Line } from './printedLines';
import { isPairList } from './valueParts';
import { BARE } from './valueTables';

/** What a whole line is: a heading, a name over its text, one of a stack of tags, or more of the line above. */

const openBrackets = (text: string): number => (text.match(/\(/g) ?? []).length - (text.match(/\)/g) ?? []).length;
const inCapitals = (text: string): boolean => text === text.toUpperCase();

/** A line that stands alone over what follows in another look or size: a heading where statblocks share it, else an entry's name. */
export function standsAlone(line: Line, next: Line | undefined, evidence: Evidence): 'heading' | 'entry' | null {
  const text = lineText(line);
  const known = evidence.headings.has(keyOf(text));
  if (!next || !(nameable(text) || (known && !/\d/.test(text))) || /[,;]$/.test(text) || line.row.words.length > 7) return null;
  // A number alone is a value, so what stands over it is its name.
  if (/^[+\u2212\u2013-]?\d+\s?%?$/.test(lineText(next))) return null;
  const look = wholeLook(line);
  const larger = sizeOf(line) > 1.12 * sizeOf(next);
  const differs = look !== null && (look !== firstLook(next) || larger);
  if (known && (look === null || evidence.headingLooks.has(`${look}${Math.round(sizeOf(line))}`))) {
    if (!line.first && line.gap > 0.5 && next.gap > 0.5 && styledRuns(next, evidence.prose)[0]?.closed) return 'heading';
    if (differs && (look !== evidence.body || larger || inCapitals(text))) return 'heading';
  }
  // Alone, with nothing to compare it to, a line in capitals over other print is a heading.
  const single = evidence.frames === 1;
  if (single && !line.first && inCapitals(text) && line.row.words.length <= 4 && !/\d/.test(text) && !inCapitals(lineText(next))) return 'heading';
  if (!differs || /[.:]$/.test(text) || (evidence.headings.has(keyOf(lineText(next))) && wholeLook(next) !== null)) return null;
  if (larger) return single ? 'heading' : 'entry';
  return (evidence.leadLooks.has(look) || evidence.overLooks.has(look)) && !/^\p{Ll}/u.test(lineText(next)) ? 'entry' : null;
}

/** How many lines from here are one entry's name over its text: set apart from it, and broken off at a comma, a bracket or the edge. */
export function nameLines(lines: readonly Line[], at: number, evidence: Evidence): number {
  const [line] = lines.slice(at);
  const look = line ? wholeLook(line) : null;
  if (!line || look === null || evidence.prose.has(look) || !/^\p{Lu}/u.test(lineText(line))) return 0;
  let count = 1;
  const goesOn = (): boolean => {
    const [last, next] = [lines[at + count - 1], lines[at + count]];
    if (!last || !next || wholeLook(next) !== look) return false;
    return next.wrapped || /[,\u2013-]$/.test(lineText(last)) || openBrackets(lineText(last)) > 0;
  };
  while (count < 3 && goesOn()) count++;
  const text = firstLook(lines[at + count]);
  return count > 1 && text !== undefined && text !== look && evidence.prose.has(text) ? count : 0;
}

/** Short lines in one look under each other, each opening with a capital: tags, not a sentence ("Normal / 3rd level / Spoiler"). */
export function stacked(lines: readonly Line[], at: number): boolean {
  const [line] = lines.slice(at);
  const look = line ? wholeLook(line) : null;
  const tag = (index: number): boolean => {
    const own = lines[index];
    return own !== undefined && wholeLook(own) === look && own.row.words.length <= 3 && /^[\p{Lu}\d]/u.test(lineText(own)) && !/[,;]$/.test(lineText(own));
  };
  if (look === null || !tag(at)) return false;
  let [from, to] = [at, at];
  while (tag(from - 1)) from--;
  while (tag(to + 1)) to++;
  return to - from >= 2;
}

/** "Rusty knife d4" says all it has to. */
const saidItAll = (draft: Draft): boolean => draft.kind === 'entry' && draft.value.length <= 2 && VALUE_START.test(textOf(draft.value)) && !/[.:]$/.test(textOf(draft.label));

/** Set in under a value and not under its label: more of the value, however short the line above it is. */
export function hangs({ row, gap }: Line, { label, value }: Draft): boolean {
  const [name, first, own] = [label[0], value[0], row.words[0]];
  if (!name || !first || !own || gap > 1 || name.page !== own.page || first.y0 > own.y0 || /^[([]/.test(own.text)) return false;
  return Math.abs(own.x0 - first.x0) < 0.3 * own.size && first.x0 - name.x0 > own.size;
}

/** "Hit Points 44", "Magic 5D6 (11)": a line that is a name and its number, and no more. */
const PAIR = /^\p{Lu}[\p{L}' -]{1,30}\s+[+\u2212\u2013-]?\d[\dDdWw+\u2212\u2013-]*\s?%?(?:\s*\([^()]{1,12}\))?[.,]?$/u;

/** A label with a number and no more ("TN: 12"): a line of words under it is another thing. */
const isBareValue = (draft: Draft): boolean => (draft.kind === 'value' || /:$/.test(textOf(draft.label))) && draft.value.length === 1 && BARE.test(draft.value[0]?.text ?? '');

/** Whether the line is more of what the line before it says. */
export function goesOn(line: Line, before: Line, current: Draft, evidence: Evidence): boolean {
  const [text, above, look] = [lineText(line), lineText(before), wholeLook(line)];
  const small = /^\p{Ll}/u.test(text);
  const otherPrint = look !== null && !evidence.prose.has(look) && before.runs.at(-1)?.look !== look;
  if (otherPrint && (!small || evidence.headings.has(keyOf(text)))) return false;
  // "*A shield gives \u2026" under "kite shield*": a footnote belongs to no value.
  if (/^[*\u2020\u2021\u00a7]\p{L}/u.test(text)) return false;
  if (isPairList(text) && isPairList(above)) return !line.apart;
  if (!line.wrapped && PAIR.test(text) && PAIR.test(above)) return false;
  if (isBareValue(current) && /^[\p{Lu}\d]/u.test(text) && line.row.words.length >= 5) return false;
  if (saidItAll(current) && /^\p{Lu}/u.test(text)) return false;
  if (small || /[,;(\u2013+-]$/.test(above) || openBrackets(above) > 0) return true;
  if (line.gap > 0.6 && line.gap > before.gap + 0.25) return false;
  // A sentence under a line that had room for its first word begins something of its own.
  if (!line.wrapped && current.kind === 'value' && /^\p{Lu}/u.test(text) && line.row.words.length >= 6 && !isPairList(text)) return false;
  return line.wrapped || (line.gap <= 0.35 && current.kind !== 'text' && !endsSentence(above));
}

/** The item above opened a bracket that this line closes, or goes on in: nothing begins inside one. */
export function inBracket(line: Line, { label, value }: Draft): boolean {
  const said = textOf([...label, ...value]);
  const open = openBrackets(said);
  if (open < 1 || line.bullet || line.gap > 0.6 || said.length - said.lastIndexOf('(') > 400) return false;
  return (lineText(line).includes(')') || /[,\p{L}-]$/u.test(said));
}

/** The item above is running text broken off in a sentence, not a short value. */
export function inSentence(current: Draft, before: Line): boolean {
  const above = lineText(before);
  return current.value.length >= 6 && !endsSentence(above) && !VALUE_END.test(above);
}
