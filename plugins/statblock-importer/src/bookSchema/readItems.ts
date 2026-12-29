import { colonLead, endsSentence, keyOf, lineText, linesOf, MARK, nameable, stringsOf, styledRuns, textOf, type Evidence, type Line } from './bookEvidence';
import { isStrip, type Flow } from './frameColumns';
import type { GridTable } from './frameTables';
import type { Word } from './frameWords';
import { statString } from './statStrings';
import { isPairList, listItems } from './valueParts';

/**
 * One frame cut into items: each label with its value, each named entry with its text, each heading,
 * and the lines that are none of these. Every word of the frame goes into exactly one item.
 */

export interface Draft {
  kind: 'name' | 'value' | 'entry' | 'heading' | 'text';
  label: Word[];
  value: Word[];
  heading: string | null;
  /** The line a text stands on had room left above it, or a new flow began: where a slot may start. */
  readonly size: number;
  readonly unsure?: boolean;
  /** The cells of a table's line, each under its column's name. */
  readonly cells?: readonly { readonly column: readonly Word[]; readonly words: readonly Word[] }[];
  /** The labels of the printed table it is a cell or a line of. */
  readonly table?: string;
  /** The label the user typed for a value the book prints none for. */
  readonly typed?: string;
  /** The user said what it is. */
  readonly sure?: boolean;
  /** The look its label is set in. */
  readonly look?: string | undefined;
}

interface Lead { readonly from: number; readonly to: number; readonly closed: boolean; readonly common: boolean; readonly look?: string; readonly cut?: boolean }

const VALUE_START = /^[+\-\u2212\u2013\u2014(]?(\d|d\d)|^[\u2013\u2014-]$/i;
/** What stands before a label on its line ends a value: a number, its short unit, a bracket, a separator. */
const valueEnds = (words: readonly Word[]): boolean => /(\d\S*( \p{L}{1,4}\.?)?|[)%,;:\u201d\u2013\u2014\u2212-])$/u.test(textOf(words.slice(-2)));
const VALUE_END = /[\d)%\u201d.,;:\u2013\u2014\u2212-]$|^[\u2013\u2014-]$/;

/** Where a label of the kind stands in a line that sets it in the look of the text ("HP 5 Morale 7"). */
function knownAt(line: Line, at: number, evidence: Evidence): number | null {
  const { words } = line.row;
  for (let count = Math.min(5, words.length - at - 1); count >= 1; count--) {
    const text = textOf(words.slice(at, at + count));
    if (!/^\p{L}/u.test(text) || !/[\p{L}#:)]$/u.test(text) || !evidence.common.has(keyOf(text))) continue;
    // "Skills Perception +4, Stealth +4": every statblock names the same skill first, and the list goes on with others.
    const list = listItems(textOf(words.slice(at + count)));
    const taken = count > 1 && list.length > 1 && /^[+\-\u2212\u2013]?\d+$/.test(list[0] ?? '') && isPairList([...list.slice(1), ...list.slice(1), ...list.slice(1)].join(','));
    if (at === line.start || VALUE_START.test(words[at + count]?.text ?? '')) return at + count - (taken ? 1 : 0);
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
const opensAnew = (words: readonly Word[], at: number): boolean => MARK.test(words[at - 1]?.text ?? '') || valueEnds(words.slice(0, at)) || (words[at]?.x0 ?? 0) - (words[at - 1]?.x1 ?? 0) > 1.4 * (words[at]?.size ?? 9);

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

function leadsOf(line: Line, evidence: Evidence, open: boolean, inEntry: boolean, inProse: boolean, inside: boolean): Lead[] {
  const { words } = line.row;
  if (isStrip({ words: words.slice(line.start) })) {
    let from = line.start;
    return words.flatMap((word, at): Lead[] => {
      if (at < line.start || !/^[+\-\u2212\u2013]?\d+$/.test(word.text)) return [];
      const lead = { from, to: at, closed: false, common: evidence.common.has(keyOf(textOf(words.slice(from, at)))) };
      from = at + 1;
      return [lead];
    });
  }
  const styled = styledRuns(line, evidence.prose);
  const colons = styled.length === 0 && !inProse ? colonLabels(line, evidence) : [];
  if (colons.length > 0) return colons;
  const leads: Lead[] = [];
  if (styled.length === 0 && !colonLead(line) && isPairList(lineText(line))) return [];
  for (const run of styled) {
    const common = evidence.common.has(run.key);
    const before = words[run.from - 1];
    const apart = before !== undefined && words[run.from] !== undefined && (words[run.from]?.x0 ?? 0) - before.x1 > 1.4 * before.size;
    const isLook = evidence.leadLooks.has(run.look);
    if (run.weak && run.from === line.start && (knownAt(line, line.start, evidence) ?? run.to) < run.to) continue;
    const goesOn = inProse && !common && !(run.closed && isLook) && !evidence.openLooks.has(run.look);
    if (run.opens ? (isLook || (common && !inEntry)) && !goesOn : common && isLook && !(inEntry && run.closed) && (apart || VALUE_END.test(before?.text ?? '')))
      leads.push({ from: run.from, to: run.to, closed: run.closed, common, look: run.look, cut: run.cut });
    else if (!run.opens && isLook && !inEntry && !run.closed && VALUE_END.test(before?.text ?? '')) leads.push({ from: run.from, to: run.to, closed: false, common: false, look: run.look });
  }
  if (!leads.some((lead) => lead.from === line.start)) {
    const colon = colonLead(line);
    const known = knownAt(line, line.start, evidence);
    const plain = inside ? null : plainEntry(line, open);
    if (known !== null && !inEntry) leads.unshift({ from: line.start, to: known, closed: false, common: true });
    else if (colon && (evidence.common.has(keyOf(colon.text)) || ((open || !line.wrapped) && !inside)) && styled.length === 0) leads.unshift({ from: line.start, to: colon.to, closed: true, common: evidence.common.has(keyOf(colon.text)) });
    else if (plain !== null && styled.length === 0) leads.unshift({ from: line.start, to: plain, closed: true, common: false });
  }
  const lead = leads[0]?.look;
  // "Saving Throws Dex +6, Wis +7": a label over a list of names keeps the list.
  const listed = leads[0] !== undefined && leads[0].from === line.start && !VALUE_START.test(words[leads[0].to]?.text ?? '') && listItems(textOf(words.slice(leads[0].to))).length > 1;
  const attack = leads[0]?.cut === true && !leads[0].common;
  if (!inEntry && !listed && !attack) for (let at = line.start + 1; at < words.length - 1; at++) {
    if (leads.some((lead) => at >= lead.from && at < lead.to) || !(valueEnds(words.slice(0, at)) || MARK.test(words[at - 1]?.text ?? ''))) continue;
    // Beside styled labels, the same words in the text's look are text ("Saving Throws" with "Dex +6, Wis +7").
    if (lead !== undefined && line.runs.find((run) => at >= run.from && at < run.to)?.look !== lead) continue;
    const to = knownAt(line, at, evidence);
    if (to === null) continue;
    leads.push({ from: at, to, closed: false, common: true });
    at = to;
  }
  // The last run of a line in the labels' look, after a value: a value with no label of its own ("No armor").
  const last = line.runs.at(-1);
  if (last && !inEntry && last.from > line.start && evidence.leadLooks.has(last.look) && nameable(last.text) && VALUE_END.test(words[last.from - 1]?.text ?? '') && !leads.some((lead) => lead.from >= last.from)) leads.push({ from: last.from, to: last.to, closed: false, common: false });
  // "No armor" before "Knife d4" in one run: a value that needs no number, then a name that has one.
  for (const [index, lead] of leads.entries()) for (let count = 2; count <= 3; count++) {
    if (lead.from + count < lead.to && evidence.phrases.has(keyOf(textOf(words.slice(lead.from, lead.from + count)))) && (/^\p{Lu}/u.test(words[lead.from + count]?.text ?? '') || words[lead.from + count - 1]?.text.endsWith(','))) {
      leads.splice(index, 1, { from: lead.from, to: lead.from, closed: false, common: false }, { ...lead, from: lead.from + count });
      break;
    }
  }
  // A wide gap after a value ends it: the next box of a sheet.
  if (!inEntry) for (let at = line.start + 2; at < words.length; at++) {
    const lead = leads.findLast((each) => each.from < at);
    if (leads.some((each) => at >= each.from && at < Math.max(each.to, each.from + 1)) || (lead && at === lead.to)) continue;
    const [before, word] = [words[at - 1], words[at]];
    if (before && word && word.x0 - before.x1 > 2.5 * Math.min(before.size, word.size)) leads.push({ from: at, to: at, closed: false, common: false });
  }
  // What an entry's name opens is its text to the end of the line: another look's "Hit:" in it is a part of it.
  const first = leads.sort((a, b) => a.from - b.from)[0];
  if (first?.from !== line.start || !first.closed) return leads;
  return /\.$/.test(textOf(words.slice(first.from, first.to))) ? [first] : leads.filter((lead) => lead === first || lead.look === first.look);
}

const wholeLook = (line: Line): string | null => {
  const own = line.runs.filter((run) => run.to > line.start && /[\p{L}\p{N}]/u.test(run.text));
  return own.length > 0 && own.every((run) => run.look === own[0]?.look) ? own[0]?.look ?? null : null;
};

const sizeOf = (line: Line): number => Math.max(...line.row.words.filter((word) => /\p{L}/u.test(word.text)).map((word) => word.size), 0);

/** A line that stands alone over what follows in another look or size: a heading where statblocks share it, else an entry's name. */
function standsAlone(line: Line, next: Line | undefined, evidence: Evidence): 'heading' | 'entry' | null {
  const text = lineText(line);
  if (!next || !(nameable(text) || (evidence.headings.has(keyOf(text)) && !/\d/.test(text))) || /[,;]$/.test(text) || line.row.words.length > 7) return null;
  const look = wholeLook(line);
  const nextLook = next.runs.find((run) => run.to > next.start)?.look;
  const shared = evidence.headings.has(keyOf(text)) && (look === null || evidence.headingLooks.has(`${look}${Math.round(sizeOf(line))}`));
  const larger = sizeOf(line) > 1.12 * sizeOf(next);
  const differs = look !== null && (look !== nextLook || larger);
  if (shared && !line.first && line.gap > 0.5 && next.gap > 0.5 && styledRuns(next, evidence.prose)[0]?.closed) return 'heading';
  if (shared && differs && (look !== evidence.body || larger || text === text.toUpperCase())) return 'heading';
  // Alone, with nothing to compare it to, a line in capitals over other print is a heading.
  if (evidence.frames === 1 && !line.first && text === text.toUpperCase() && line.row.words.length <= 4 && !/\d/.test(text) && lineText(next) !== lineText(next).toUpperCase()) return 'heading';
  if (!differs || /[.:]$/.test(text) || (evidence.headings.has(keyOf(lineText(next))) && wholeLook(next) !== null)) return null;
  return larger || ((evidence.leadLooks.has(look ?? '') || evidence.overLooks.has(look ?? '')) && !/^\p{Ll}/u.test(lineText(next))) ? (evidence.frames === 1 && larger ? 'heading' : 'entry') : null;
}

/** How many lines from here are one entry's name over its text: set apart from it, and broken off at a comma, a bracket or the edge. */
function nameLines(lines: readonly Line[], at: number, evidence: Evidence): number {
  const look = wholeLook(lines[at] as Line);
  if (look === null || evidence.prose.has(look) || !/^\p{Lu}/u.test(lineText(lines[at] as Line))) return 0;
  let to = at;
  const brokenOff = (line: Line): boolean => /[,\u2013-]$/.test(lineText(line)) || (lineText(line).match(/\(/g) ?? []).length > (lineText(line).match(/\)/g) ?? []).length || lines[to + 1]?.wrapped === true;
  while (to < at + 2 && lines[to + 1] && brokenOff(lines[to] as Line) && wholeLook(lines[to + 1] as Line) === look) to++;
  const next = lines[to + 1];
  const text = next?.runs.find((run) => run.to > next.start)?.look;
  return to > at && text !== undefined && text !== look && evidence.prose.has(text) ? to - at + 1 : 0;
}

/** Short lines in one look under each other, each opening with a capital: tags, not a sentence ("Normal / 3rd level / Spoiler"). */
function stacked(lines: readonly Line[], at: number): boolean {
  const look = wholeLook(lines[at] as Line);
  if (look === null) return false;
  let from = at;
  let to = at;
  const tag = (line: Line | undefined): boolean => line !== undefined && wholeLook(line) === look && line.row.words.length <= 3 && /^[\p{Lu}\d]/u.test(lineText(line)) && !/[,;]$/.test(lineText(line));
  if (!tag(lines[at])) return false;
  while (tag(lines[from - 1])) from--;
  while (tag(lines[to + 1])) to++;
  return to - from >= 2;
}

function goesOn(line: Line, before: Line, current: Draft, evidence: Evidence): boolean {
  const whole = wholeLook(line);
  if (whole !== null && !evidence.prose.has(whole) && before.runs.at(-1)?.look !== whole && !/^\p{Ll}/u.test(lineText(line)) && !evidence.phrases.has(keyOf(lineText(before)))) return false;
  if (whole !== null && !evidence.prose.has(whole) && before.runs.at(-1)?.look !== whole && evidence.headings.has(keyOf(lineText(line)))) return false;
  const text = lineText(line);
  const above = lineText(before);
  // "*A shield gives …" under "kite shield*": a footnote belongs to no value.
  if (/^[*\u2020\u2021\u00a7]\p{L}/u.test(text)) return false;
  if (isPairList(text) && isPairList(above)) return !line.apart;
  // "Rusty knife d4" says all it has to; a sentence under it is another matter.
  if (current.kind === 'entry' && current.value.length <= 2 && VALUE_START.test(textOf(current.value)) && !/[.:]$/.test(textOf(current.label)) && /^\p{Lu}/u.test(text)) return false;
  // A line set in under the value above it, clear of the labels, goes on with that value.
  const [head, value, lead] = [current.label[0], current.value[0], line.row.words[line.start]];
  if (head && value && lead && value.line !== lead.line && lead.x0 > head.x0 + lead.size && Math.abs(lead.x0 - value.x0) < 0.4 * lead.size) return true;
  if (/^\p{Ll}/u.test(text) || /[,;(\u2013+-]$/.test(above) || (above.match(/\(/g) ?? []).length > (above.match(/\)/g) ?? []).length) return true;
  if (line.gap > 0.6 && line.gap > before.gap + 0.25) return false;
  return line.wrapped || (line.gap <= 0.35 && current.kind !== 'text' && !endsSentence(above));
}

/** The item above is running text broken off in a sentence, not a short value. */
function prose(current: Draft | null, before: Line | undefined): boolean {
  if (!current || !before) return false;
  const above = lineText(before);
  return current.value.length >= 6 && !endsSentence(above) && !VALUE_END.test(above);
}

/** Two or more names with dice or a number each ("Leather -d2 Sword d4"), or one, and a rest with none ("No armor"). */
function namedValues(words: readonly Word[]): { label: Word[]; value: Word[] }[] {
  const out: { label: Word[]; value: Word[] }[] = [];
  let label: Word[] = [];
  words.forEach((word) => {
    const last = out.at(-1);
    if (VALUE_START.test(word.text) && label.length > 0) {
      out.push({ label, value: [word] });
      label = [];
    } else if (label.length === 0 && last && !/^\p{Lu}/u.test(word.text)) last.value.push(word);
    else label.push(word);
  });
  return label.length > 0 ? [...out, { label: [], value: label }] : out;
}

/** A label whose values are one word in most statblocks ("Morale 7") lets go of what follows that word with a capital: values of their own. */
export function withoutTails(blocks: readonly (readonly Draft[])[]): Draft[][] {
  const single = new Map<string, { all: number; one: number }>();
  for (const draft of blocks.flat()) {
    if (draft.kind !== 'value') continue;
    const key = keyOf(textOf(draft.label));
    const seen = single.get(key) ?? { all: 0, one: 0 };
    seen.all++;
    if (draft.value.length === 1) seen.one++;
    single.set(key, seen);
  }
  return blocks.map((own) => own.flatMap((draft): Draft[] => {
    const seen = draft.kind === 'value' ? single.get(keyOf(textOf(draft.label))) : undefined;
    const [head, ...tail] = draft.value;
    if (!seen || seen.all < 3 || seen.one < 0.6 * seen.all || !head || !/^\p{Lu}/u.test(tail[0]?.text ?? '')) return [draft];
    return [{ ...draft, value: [head] }, ...namedValues(tail).map(({ label, value }): Draft => ({ ...draft, kind: label.length > 0 ? 'entry' : 'text', label, value }))];
  }));
}

/** A printed table: a line with one number is that number under the line's name; one with more is an entry with a part for each column. */
function gridDrafts(table: GridTable, heading: string | null): Draft[] {
  const id = keyOf(textOf(table.columns[0] ?? []));
  const [first = [], ...others] = table.columns;
  const columns: Draft = { kind: 'heading', label: [...first], value: others.flat(), heading, size: 0, table: id };
  return [columns, ...table.entries.map((entry): Draft => {
    const value = entry.cells.flatMap((cell) => cell.words);
    const facts = { label: [...entry.name], value, heading, size: 0 };
    if (entry.name.length === 0) return { ...facts, kind: 'text' };
    return table.columns.length <= 2 ? { ...facts, kind: 'value' } : { ...facts, kind: 'entry', cells: entry.cells, table: id };
  })];
}

export function draftsOf(flows: readonly Flow[], evidence: Evidence): Draft[] {
  const drafts: Draft[] = [];
  let heading: string | null = null;
  for (const [index, flow] of flows.entries()) {
    if (flow.kind === 'grid') {
      drafts.push(...gridDrafts(flow.table, heading));
      continue;
    }
    if (flow.kind === 'table') {
      const table = flow.cells.map((cell) => keyOf(textOf(cell.label))).join(' ');
      for (const cell of flow.cells) drafts.push({ table, kind: 'value', label: [...cell.label], value: [...cell.value], heading: null, size: cell.label[0]?.size ?? 0, unsure: !cell.sure });
      continue;
    }
    const lines = linesOf(flow.rows, flow.right);
    let current: Draft | null = null;
    let entries = false;
    let string = false;
    const strings = stringsOf(lines);
    let taken = 0;
    lines.forEach((line, at) => {
      if (at < taken) return;
      const before = lines[at - 1];
      const { words } = line.row;
      const own = words.slice(line.start);
      const runsOn: boolean = before !== undefined && current !== null && !line.bullet && goesOn(line, before, current, evidence) && !stacked(lines, at);
      const list = colonLead(line);
      const whole = strings.find((each) => each[0] === line)?.flatMap((each) => each.row.words.slice(each.start)) ?? own;
      // A string that wraps is read as one: a value may stand on the line under its label.
      const wrapped = whole.length > own.length && !list ? statString(whole, false, evidence.openers, !runsOn && wholeLook(line) !== null) : null;
      const parts = list && isPairList(textOf(words.slice(list.to))) ? null : wrapped ?? statString(own, string && runsOn, evidence.openers, !runsOn && wholeLook(line) !== null);
      if (wrapped) taken = at + (strings.find((each) => each[0] === line)?.length ?? 1);
      string = parts !== null && /[,;\d]$/.test(lineText(line));
      if (parts) {
        for (const part of parts) {
          const [from, to] = part.label ?? [0, 0];
          const said = wrapped ? whole : own;
          const piece = said.slice(part.from, part.to);
          current = part.label ? { kind: 'value', label: said.slice(from, to), value: piece.filter((_, index) => part.from + index < from || part.from + index >= to), heading: null, size: sizeOf(line) } : { kind: 'text', label: [], value: piece, heading: null, size: sizeOf(line) };
          drafts.push(current);
        }
        return;
      }
      const open = !runsOn || (before !== undefined && endsSentence(lineText(before)) && !line.wrapped);
      const over = at === lines.length - 1 && flows[index + 1]?.kind !== 'rows' && evidence.headings.has(keyOf(lineText(line))) && index + 1 < flows.length;
      const alone = over ? 'heading' : runsOn && !evidence.headings.has(keyOf(lineText(line))) ? null : standsAlone(line, lines[at + 1], evidence);
      const names = alone ? 0 : nameLines(lines, at, evidence);
      if (names > 0) {
        const label = lines.slice(at, at + names).flatMap((each) => each.row.words.slice(each.start));
        const made: Draft = { kind: 'entry', label, value: [], heading, size: sizeOf(line), look: wholeLook(line) ?? undefined };
        drafts.push(made);
        taken = at + names;
        entries = true;
        current = made;
        return;
      }
      if (alone) {
        const made: Draft = { kind: alone, label: alone === 'entry' ? own : [], value: alone === 'heading' ? own : [], heading, size: sizeOf(line), look: wholeLook(line) ?? undefined };
        drafts.push(made);
        if (alone === 'heading') heading = lineText(line);
        entries = true;
        current = alone === 'entry' ? made : null;
        return;
      }
      const inEntry = current !== null && (current).kind === 'entry';
      let leads = leadsOf(line, evidence, open, inEntry && runsOn, runsOn && prose(current, before), inEntry && evidence.entryLooks.has((current)?.look ?? ''));
      // Where entries stand apart, a name right under an entry's line is a part of that entry.
      if (evidence.apart && inEntry && !line.apart && leads.every((lead) => lead.closed && lead.look !== (current as Draft).look)) leads = [];
      const upTo = leads[0]?.from ?? words.length;
      const loose = words.slice(line.start, upTo);
      if (loose.length > 0) {
        if (current !== null && (runsOn || (inEntry && !line.apart && evidence.apart) || (inEntry && !line.bullet && evidence.entryLooks.has((current).look ?? '') && line.runs.find((run) => run.to > line.start)?.look === evidence.body))) (current).value.push(...loose);
        else {
          current = { kind: 'text', label: [], value: [...loose], heading, size: sizeOf(line) };
          drafts.push(current);
        }
      }
      leads.forEach((lead, index) => {
        const value = words.slice(lead.to, leads[index + 1]?.from ?? words.length);
        const label = words.slice(lead.from, lead.to);
        const label_ = lead.look !== undefined && evidence.labelLooks.has(lead.look) && !lead.closed && !lead.cut && lead.to > lead.from;
        const entry = (!lead.common && !label_) || (entries && lead.closed) || /\.$/.test(textOf(words.slice(lead.from, lead.to)));
        const bare = lead.to > lead.from && value.length === 0 && index === leads.length - 1 && lead.to === words.length && !lead.common;
        current = bare ? { kind: 'text', label: [], value: [...label], heading, size: sizeOf(line) } : { kind: entry ? 'entry' : 'value', label: [...label], value: [...value], heading, size: sizeOf(line), look: lead.look };
        if (lead.to === lead.from) current = { kind: 'text', label: [], value: [...value], heading, size: sizeOf(line) };
        drafts.push(current);
      });
    });
  }
  return drafts;
}
