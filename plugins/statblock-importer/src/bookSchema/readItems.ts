import type { Evidence } from './bookEvidence';
import type { Draft } from './drafts';
import type { Flow } from './frameColumns';
import type { GridTable } from './frameTables';
import { rowOf, type Word } from './frameWords';
import type { TableCells } from './headedTables';
import { colonLead, styledRuns } from './lineLabels';
import { leadsOf, type Lead } from './lineLeads';
import { goesOn, hangs, inBracket, inSentence, nameLines, stacked, standsAlone } from './lineRoles';
import { endsSentence, firstLook, keyOf, lineText, linesOf, lookOf, stringsOf, textOf, wholeLook, type Line } from './printedLines';
import { numbersAlong, pairsAlong } from './gridSides';
import { statString, type StringPart } from './statStrings';
import { isPairList } from './valueParts';

/**
 * One frame cut into drafts: each label with its value, each named entry with its text, each heading,
 * and the lines that are none of these. Every word of the frame goes into exactly one of them.
 */

/** A printed table: a line with one number is that number under the line's name; one with more is an entry with a part for each column. */
function gridDrafts(table: GridTable, heading: string | null): Draft[] {
  const id = keyOf(textOf(table.columns[0] ?? []));
  // Two columns of one name ("MOD SAVE MOD SAVE") cannot name a cell: such a line reads as it is printed.
  const named = new Set(table.columns.map((column) => keyOf(textOf(column)))).size === table.columns.length;
  const [first = [], ...others] = table.columns;
  const columns: Draft = { kind: 'heading', label: [...first], value: others.flat(), heading, table: id };
  return [columns, ...table.entries.map((entry): Draft => {
    const value = entry.cells.flatMap((cell) => cell.words);
    // A line that begins with a number goes by the name over it ("Rank 1/8").
    const counted = /^[^\p{L}]*\d[^\p{L}]*$/u.test(textOf(entry.name));
    const facts = { label: [...entry.name], value, heading, ...(counted ? { typed: `${textOf(table.columns[0] ?? [])} ${textOf(entry.name)}` } : {}) };
    if (entry.name.length === 0) return { ...facts, kind: 'text' };
    return table.columns.length <= 2 ? { ...facts, kind: 'value' } : { ...facts, kind: 'entry', ...(named ? { cells: entry.cells } : {}), table: id };
  })];
}

/** Labels with their values, cell by cell. */
function tableDrafts(cells: readonly TableCells[]): Draft[] {
  const table = cells.map((cell) => keyOf(textOf(cell.label))).join(' ');
  return cells.map((cell) => (cell.label.length === 0 ? { kind: 'text', label: [], value: [...cell.value], heading: null } : { kind: 'value', label: [...cell.label], value: [...cell.value], heading: null, table, unsure: !cell.sure }));
}

const wordsOf = (line: Line): Word[] => line.row.words.slice(line.start);

/** The lines of one flow read from the top, each as what it is beside the draft it stands under. */
class FlowReader {
  readonly drafts: Draft[] = [];
  private current: Draft | null = null;
  /** A heading or a name over its text was passed: what is closed with a colon is an entry. */
  private entries = false;
  /** The line above was a string of values that may go on. */
  private string = false;
  private readonly strings: readonly (readonly Line[])[];

  constructor(private readonly lines: readonly Line[], private readonly evidence: Evidence, public heading: string | null, private readonly overTable: boolean) {
    this.strings = stringsOf(lines);
  }

  read(): void {
    for (let at = 0; at < this.lines.length;) at += this.take(at);
  }

  private add(draft: Draft): void {
    this.drafts.push(draft);
    this.current = draft;
  }

  /** Reads the line, with those after it that belong to it, and says how many it took. */
  private take(at: number): number {
    const [line, before] = [this.lines[at], this.lines[at - 1]];
    if (!line) return 1;
    if (this.current?.kind === 'value' && before && !line.bullet && hangs(line, this.current) && firstLook(line) === lookOf(this.current.value[0] as Word)) {
      this.current.value.push(...wordsOf(line));
      return 1;
    }
    if (this.current && before && inBracket(line, this.current)) return this.closeBracket(line, this.current);
    const runsOn = before !== undefined && this.current !== null && !line.bullet && goesOn(line, before, this.current, this.evidence) && !stacked(this.lines, at);
    return this.takePairs(line, runsOn) || this.takeString(line, runsOn) || this.takeAlone(line, at, runsOn) || this.takeNames(at) || this.takeLeads(line, before, runsOn);
  }

  /** The words up to the closing bracket are the item's; what stands behind it on the line is read as a line that runs on. */
  private closeBracket(line: Line, current: Draft): number {
    const words = wordsOf(line);
    const end = words.findIndex((word) => word.text.includes(')')) + 1 || words.length;
    current.value.push(...words.slice(0, end));
    const [rest] = end < words.length ? linesOf([rowOf(line.row.part, words.slice(end))]) : [];
    return rest ? this.takeLeads({ ...rest, first: false }, line, true) : 1;
  }

  /** A line of nothing but labels closed with a colon, each with one value. */
  private takePairs(line: Line, runsOn: boolean): number {
    const pairs = runsOn && this.current?.kind === 'entry' ? null : pairsAlong(wordsOf(line)) ?? numbersAlong(wordsOf(line));
    if (!pairs) return 0;
    for (const { label, value } of pairs) this.add({ kind: 'value', label, value, heading: null });
    return 1;
  }

  /** A string of values, over as many lines as it wraps: a value may stand on the line under its label. */
  private takeString(line: Line, runsOn: boolean): number {
    const { openers } = this.evidence;
    if (this.setApart(line)) return 0;
    const colon = colonLead(line);
    const list = colon !== null && isPairList(textOf(line.row.words.slice(colon.to)));
    const fresh = !runsOn && wholeLook(line) !== null;
    const lines = colon ? [line] : this.strings.find((each) => each[0] === line) ?? [line];
    const whole = lines.flatMap(wordsOf);
    const wrapped = lines.length > 1 ? statString(whole, false, openers, fresh) : null;
    const parts = wrapped ?? (list ? null : statString(wordsOf(line), this.string && runsOn && !colon, openers, fresh));
    this.string = parts !== null && /[,;\d]$/.test(lineText(line));
    if (!parts) return 0;
    for (const part of parts) this.addPart(wrapped ? whole : wordsOf(line), part);
    return wrapped ? lines.length : 1;
  }

  /** Labels in a look of their own say more than the commas between them, unless that look runs on over their values. */
  private setApart(line: Line): boolean {
    const { prose, leadLooks, common } = this.evidence;
    const runs = (this.strings.find((each) => each.includes(line)) ?? [line]).flatMap((each) => styledRuns(each, prose));
    return runs.every((run) => !run.cut) && runs.filter((run) => leadLooks.has(run.look) && common.has(run.key)).length >= 2;
  }

  private addPart(words: readonly Word[], { from, to, label }: StringPart): void {
    if (!label) this.add({ kind: 'text', label: [], value: words.slice(from, to), heading: null });
    else this.add({ kind: 'value', label: words.slice(...label), value: words.slice(from, to).filter((_, index) => from + index < label[0] || from + index >= label[1]), heading: null });
  }

  /** A heading, or a name over its text. */
  private takeAlone(line: Line, at: number, runsOn: boolean): number {
    const known = this.evidence.headings.has(keyOf(lineText(line)));
    const next = this.lines[at + 1];
    const alone = !next && this.overTable && known ? 'heading' : runsOn && !known ? null : standsAlone(line, next, this.evidence);
    if (!alone) return 0;
    this.entries = true;
    if (alone === 'entry') this.add({ kind: 'entry', label: wordsOf(line), value: [], heading: this.heading, look: wholeLook(line) ?? undefined });
    else {
      this.add({ kind: 'heading', label: [], value: wordsOf(line), heading: this.heading });
      this.heading = lineText(line);
      this.current = null;
    }
    return 1;
  }

  /** A name on several lines over its text. */
  private takeNames(at: number): number {
    const count = nameLines(this.lines, at, this.evidence);
    if (count === 0) return 0;
    const lines = this.lines.slice(at, at + count);
    this.entries = true;
    this.add({ kind: 'entry', label: lines.flatMap(wordsOf), value: [], heading: this.heading, look: (lines[0] && wholeLook(lines[0])) ?? undefined });
    return count;
  }

  /** The labels and names of the line with what follows each, and what stands before the first of them. */
  private takeLeads(line: Line, before: Line | undefined, runsOn: boolean): number {
    const { words } = line.row;
    const leads = this.leadsIn(line, before, runsOn);
    const loose = words.slice(line.start, leads[0]?.from ?? words.length);
    if (loose.length > 0) {
      if (this.current && (runsOn || this.underEntry(line, this.current))) this.current.value.push(...loose);
      else this.add({ kind: 'text', label: [], value: loose, heading: this.heading });
    }
    leads.forEach((lead, index) => this.addLead(line, lead, leads[index + 1]));
    return 1;
  }

  private leadsIn(line: Line, before: Line | undefined, runsOn: boolean): Lead[] {
    const { current, evidence } = this;
    const entry = current?.kind === 'entry' ? current : null;
    const leads = leadsOf(line, evidence, {
      open: !runsOn || (before !== undefined && endsSentence(lineText(before)) && !line.wrapped),
      inEntry: entry !== null && runsOn,
      inProse: runsOn && current !== null && before !== undefined && inSentence(current, before),
      underEntry: entry !== null && evidence.entryLooks.has(entry.look ?? ''),
    });
    // Where entries stand apart, a name right under an entry's line is a part of that entry.
    return evidence.apart && entry && !line.apart && leads.every((lead) => lead.closed && lead.look !== entry.look) ? [] : leads;
  }

  /** Plain text under an entry is the entry's, where entries stand apart or their names have a look of their own. */
  private underEntry(line: Line, current: Draft): boolean {
    if (current.kind !== 'entry') return false;
    return (!line.apart && this.evidence.apart) || (!line.bullet && this.evidence.entryLooks.has(current.look ?? '') && firstLook(line) === this.evidence.body);
  }

  private addLead(line: Line, lead: Lead, next: Lead | undefined): void {
    const { words } = line.row;
    const { heading } = this;
    const [label, value] = [words.slice(lead.from, lead.to), words.slice(lead.to, next?.from ?? words.length)];
    const nothingBehind = value.length === 0 && next === undefined && !lead.common;
    if (label.length === 0 || nothingBehind) {
      this.add({ kind: 'text', label: [], value: [...label, ...value], heading });
      return;
    }
    const entry = !lead.common || (this.entries && lead.closed) || /\.$/.test(textOf(label));
    this.add({ kind: entry ? 'entry' : 'value', label, value, heading, look: lead.look });
  }
}

/** A row read across is one line of the sheet where its cells did not find each other. */
function wholeRows(drafts: readonly Draft[], heading: string | null): Draft[] {
  const loose = drafts.length > 1 && drafts.some((draft) => draft.kind === 'text');
  const own: readonly Draft[] = loose ? [{ kind: 'text', label: [], value: drafts.flatMap((draft) => [...draft.label, ...draft.value]), heading }] : drafts;
  return own.map((draft) => ({ ...draft, unsure: true }));
}

export function draftsOf(flows: readonly Flow[], evidence: Evidence): Draft[] {
  const drafts: Draft[] = [];
  let heading: string | null = null;
  for (const [index, flow] of flows.entries()) {
    if (flow.kind === 'grid') drafts.push(...gridDrafts(flow.table, heading));
    else if (flow.kind === 'table') drafts.push(...tableDrafts(flow.cells));
    else {
      const next = flows[index + 1];
      const reader: FlowReader = new FlowReader(linesOf(flow.rows, flow.right), evidence, heading, next !== undefined && next.kind !== 'rows');
      reader.read();
      drafts.push(...(flow.unsure ? wholeRows(reader.drafts, heading) : reader.drafts));
      heading = reader.heading;
    }
  }
  return drafts;
}
