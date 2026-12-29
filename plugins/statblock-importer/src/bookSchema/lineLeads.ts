import type { Evidence } from './bookEvidence';
import { isStrip } from './frameColumns';
import type { Word } from './frameWords';
import { colonLead, nameable, styledRuns, VALUE_END, VALUE_START, valueEnds, type StyledRun } from './lineLabels';
import { keyOf, lineText, MARK, textOf, type Line } from './printedLines';
import { isPairList, listItems } from './valueParts';

/** Where in a line labels and names stand. */

export interface Lead {
  /** Word indices, the end not included; none between them for a value without a label. */
  readonly from: number;
  readonly to: number;
  readonly closed: boolean;
  /** Other statblocks print it as a label too. */
  readonly common: boolean;
  readonly look?: string;
  /** It ends at a number inside its look ("Long claws +8"). */
  readonly cut?: boolean;
}

/** What the line stands under. */
export interface LineContext {
  /** It begins something of its own, as far as its place tells. */
  readonly open: boolean;
  /** It goes on with an entry's text. */
  readonly inEntry: boolean;
  /** It goes on with a sentence. */
  readonly inProse: boolean;
  /** The entry above it is named in the look entries' names are set in. */
  readonly underEntry: boolean;
}

/** A space this wide (em) ends a value, whatever follows it: the next box of a sheet. */
const BOX_EM = 2.5;
const APART_EM = 1.4;

const gapBefore = (words: readonly Word[], at: number): number => (words[at]?.x0 ?? 0) - (words[at - 1]?.x1 ?? Infinity);
const holds = (leads: readonly Lead[], at: number): boolean => leads.some((lead) => at >= lead.from && at < lead.to);

/** Where a label of the kind stands in a line that sets it in the look of the text ("HP 5 Morale 7"). */
function knownAt(line: Line, at: number, evidence: Evidence): number | null {
  const { words } = line.row;
  // "Hit Points 25" where most statblocks print "Hit" for something else: a line of a name and its number has the whole name.
  const number = words.findIndex((word, index) => index > at && VALUE_START.test(word.text));
  if (at === line.start && number > at + 1 && number - at <= 4 && words.slice(at, number).every((word) => /^\p{L}[\p{L}'\u2019-]*$/u.test(word.text)) && words.slice(number + 1).every((word) => /^(%|\([^()]*\))$/.test(word.text)) && evidence.common.has(keyOf(words[at]?.text ?? ''))) return number;
  for (let count = Math.min(5, words.length - at - 1); count >= 1; count--) {
    const text = textOf(words.slice(at, at + count));
    if (!/^\p{L}/u.test(text) || !/[\p{L}#:)]$/u.test(text) || !evidence.common.has(keyOf(text))) continue;
    // "Skills Perception +4, Stealth +4": every statblock names the same skill first, and the list goes on with others.
    const list = listItems(textOf(words.slice(at + count)));
    const taken = count > 1 && list.length > 1 && /^[+\-\u2212\u2013]?\d+$/.test(list[0] ?? '') && isPairList([...list.slice(1), ...list.slice(1), ...list.slice(1)].join(','));
    if (at === line.start || /:$/.test(text) || VALUE_START.test(words[at + count]?.text ?? '')) return at + count - (taken ? 1 : 0);
  }
  return null;
}

/** An entry's name in the text's own look, opening a paragraph: "Keen Nose. The hound has …". */
function plainEntry(line: Line, open: boolean): number | null {
  if (!open) return null;
  const match = /^(["'\u201c]?\p{Lu}[^.:;!?]{1,60}?(?:\([^)]{1,60}\))?)[.:]\s+["'\u201c(+\p{Lu}\d]/u.exec(lineText(line));
  if (!match?.[1] || !nameable(match[1]) || match[1].replace(/\([^)]*\)/g, '').split(/[\s-]+/).some((word) => /^\p{Ll}{4,}/u.test(word))) return null;
  const count = match[1].split(' ').length;
  const { words } = line.row;
  return /[.:]$/.test(words[line.start + count - 1]?.text ?? '') ? line.start + count : null;
}

/** What ends before a further label on the line: a mark, a comma, a bracket, a number with its unit. */
const opensAnew = (words: readonly Word[], at: number): boolean => MARK.test(words[at - 1]?.text ?? '') || valueEnds(words.slice(0, at)) || gapBefore(words, at) > APART_EM * (words[at]?.size ?? 9);

/** "AC: 13 | DR: +4", "HP: 10, Mana: 4": labels closed with a colon, two or more on a line, whatever they are set in. */
function colonLabels(line: Line, evidence: Evidence): Lead[] {
  const { words } = line.row;
  const leads: Lead[] = [];
  for (let from = line.start; from < words.length; from++) {
    // "Loot: BW: 2": what stands right behind a label is its value.
    if (from > line.start && (!opensAnew(words, from) || leads.at(-1)?.to === from)) continue;
    const length = words.slice(from, from + 4).findIndex((word) => word.text.endsWith(':')) + 1;
    const text = textOf(words.slice(from, from + length));
    if (length === 0 || !nameable(text) || /[,;|]/.test(text)) continue;
    leads.push({ from, to: from + length, closed: true, common: evidence.common.has(keyOf(text)) });
    from += length - 1;
  }
  return leads.length >= 2 ? leads : [];
}

/** "INT 6  REF 8  DEX 8": each number under the words before it. */
function stripLeads(line: Line, evidence: Evidence): Lead[] {
  const { words } = line.row;
  let from = line.start;
  return words.flatMap((word, at): Lead[] => {
    if (at < line.start || !/^[+\-\u2212\u2013]?\d+$/.test(word.text)) return [];
    const lead = { from, to: at, closed: false, common: evidence.common.has(keyOf(textOf(words.slice(from, at)))) };
    from = at + 1;
    return [lead];
  });
}

/** What a run set apart is: the label or name that opens the line, a further label after a value, or no lead. */
function styledLead(line: Line, run: StyledRun, evidence: Evidence, { inEntry, inProse }: LineContext): Lead | null {
  const { words } = line.row;
  const { from, to, look, closed, cut } = run;
  const common = evidence.common.has(run.key);
  const isLook = evidence.leadLooks.has(look);
  const afterValue = VALUE_END.test(words[from - 1]?.text ?? '');
  if (run.weak && from === line.start && (knownAt(line, line.start, evidence) ?? to) < to) return null;
  if (run.opens) {
    const goesOn = inProse && !common && !(closed && isLook) && !evidence.openLooks.has(look);
    return (isLook || (common && !inEntry)) && !goesOn ? { from, to, closed, common, look, cut } : null;
  }
  const apart = from > 0 && gapBefore(words, from) > APART_EM * (words[from - 1]?.size ?? 9);
  if (common && isLook && !(inEntry && closed) && (apart || afterValue)) return { from, to, closed, common, look, cut };
  // "Effort: 10      Guard: 0": the next box of the line, whether other statblocks print it or not.
  if (closed && !inProse && nameable(run.text) && /:$/.test(run.text) && gapBefore(words, from) > APART_EM * (words[from]?.size ?? 9)) return { from, to, closed, common, look, cut };
  return isLook && !inEntry && !closed && afterValue ? { from, to, closed: false, common: false, look } : null;
}

/** The label or name that opens a line without setting itself apart. */
function plainLead(line: Line, evidence: Evidence, { open, inEntry, underEntry }: LineContext, styled: boolean): Lead | null {
  const from = line.start;
  const known = inEntry ? null : knownAt(line, from, evidence);
  if (known !== null) return { from, to: known, closed: false, common: true };
  if (styled) return null;
  const colon = colonLead(line);
  const common = colon !== null && evidence.common.has(keyOf(colon.text));
  if (colon && (common || ((open || !line.wrapped) && !underEntry))) return { from, to: colon.to, closed: true, common };
  const name = underEntry ? null : plainEntry(line, open);
  return name === null ? null : { from, to: name, closed: true, common: false };
}

/** Labels of the kind further on in the line, each after a value. */
function furtherLeads(line: Line, evidence: Evidence, leads: readonly Lead[]): Lead[] {
  const { words } = line.row;
  const [first] = leads;
  const opens = first?.from === line.start;
  // "Saving Throws Dex +6, Wis +7": a label over a list of names keeps the list.
  if (first && opens && !VALUE_START.test(words[first.to]?.text ?? '') && listItems(textOf(words.slice(first.to))).length > 1) return [];
  if (first?.cut === true && !first.common) return [];
  const out: Lead[] = [];
  for (let at = line.start + 1; at < words.length - 1; at++) {
    if (holds(leads, at) || !(valueEnds(words.slice(0, at)) || MARK.test(words[at - 1]?.text ?? ''))) continue;
    // Beside styled labels, the same words in the text's look are text ("Saving Throws" with "Dex +6, Wis +7").
    if (first?.look !== undefined && line.runs.find((run) => at >= run.from && at < run.to)?.look !== first.look) continue;
    const to = knownAt(line, at, evidence);
    if (to === null) continue;
    out.push({ from: at, to, closed: false, common: true });
    at = to;
  }
  return out;
}

/** The last run of a line in the labels' look, after a value: a value with no label of its own ("No armor"). */
function lastRun(line: Line, evidence: Evidence, leads: readonly Lead[]): Lead[] {
  const last = line.runs.at(-1);
  if (!last || last.from <= line.start || !evidence.leadLooks.has(last.look) || !nameable(last.text) || leads.some((lead) => lead.from >= last.from)) return [];
  return VALUE_END.test(line.row.words[last.from - 1]?.text ?? '') ? [{ from: last.from, to: last.to, closed: false, common: false }] : [];
}

/** Values without a label, each after a space as wide as between the boxes of a sheet. */
function boxLeads(line: Line, leads: readonly Lead[]): Lead[] {
  const { words } = line.row;
  const out: Lead[] = [];
  // "MOD SAVE   MOD SAVE   MOD SAVE" is one line of names, over and over.
  if (new Set(words.slice(line.start).map((word) => word.text)).size <= 0.5 * (words.length - line.start) && !words.some((word) => /\d/.test(word.text))) return [];
  for (let at = line.start + 2; at < words.length; at++) {
    const all = [...leads, ...out];
    const behindLabel = all.findLast((lead) => lead.from < at)?.to === at;
    if (behindLabel || all.some((lead) => at >= lead.from && at < Math.max(lead.to, lead.from + 1))) continue;
    if (gapBefore(words, at) > BOX_EM * Math.min(words[at - 1]?.size ?? 9, words[at]?.size ?? 9)) out.push({ from: at, to: at, closed: false, common: false });
  }
  return out;
}

export function leadsOf(line: Line, evidence: Evidence, context: LineContext): Lead[] {
  const { words } = line.row;
  if (isStrip({ words: words.slice(line.start) })) return stripLeads(line, evidence);
  const styled = styledRuns(line, evidence.prose);
  if (styled.length === 0) {
    const colons = context.inProse ? [] : colonLabels(line, evidence);
    if (colons.length > 0) return colons;
    if (!colonLead(line) && isPairList(lineText(line))) return [];
  }
  const leads = styled.flatMap((run) => styledLead(line, run, evidence, context) ?? []);
  const plain = leads.some((lead) => lead.from === line.start) ? null : plainLead(line, evidence, context, styled.length > 0);
  if (plain) leads.unshift(plain);
  if (!context.inEntry) {
    leads.push(...furtherLeads(line, evidence, leads));
    leads.push(...lastRun(line, evidence, leads));
    leads.push(...boxLeads(line, leads));
  }
  // What an entry's name opens is its text to the end of the line: another look's "Hit:" in it is a part of it.
  const [first] = leads.sort((a, b) => a.from - b.from);
  if (first?.from !== line.start || !first.closed) return leads;
  return /\.$/.test(textOf(words.slice(first.from, first.to))) ? [first] : leads.filter((lead) => lead === first || lead.look === first.look);
}
