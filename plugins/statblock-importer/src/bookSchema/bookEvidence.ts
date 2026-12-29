import type { Flow } from './frameColumns';
import type { Row, Word } from './frameWords';
import { pieceOpeners } from './statStrings';

/**
 * What the statblocks of one kind show together: which runs of words come back in the same place with
 * other words after them (labels), in which looks labels are set, and what stands alone as a heading.
 */

export interface Run {
  /** Word indices of the line, the end not included. */
  readonly from: number;
  readonly to: number;
  readonly look: string;
  readonly text: string;
  readonly key: string;
}

export interface Line {
  readonly row: Row;
  readonly runs: readonly Run[];
  /** First word that is no bullet. */
  readonly start: number;
  readonly bullet: boolean;
  /** More space above it than between the lines of a wrapped text. */
  readonly apart: boolean;
  /** Space above it, in heights of its own; 0 for the first line of a flow. */
  readonly gap: number;
  readonly first: boolean;
  /** The line above ran out of room, so this one goes on with it. */
  readonly wrapped: boolean;
}

export interface Evidence {
  readonly frames: number;
  /** Label key → frames it was seen in as a label. */
  readonly support: ReadonlyMap<string, number>;
  /** What the pieces of a string of values begin with, statblock after statblock. */
  readonly openers: ReadonlySet<string>;
  readonly common: ReadonlySet<string>;
  /** Looks whose runs open lines: labels and entry names, not a stressed word in a sentence. */
  readonly leadLooks: ReadonlySet<string>;
  /** Looks sentences are set in. */
  readonly prose: ReadonlySet<string>;
  /** Looks that stand alone over text in another look: the names of entries set as small headings. */
  readonly overLooks: ReadonlySet<string>;
  /** Words that stand for a value with no number after them, before a name that has one ("No armor" before "Knife d4"). */
  readonly phrases: ReadonlySet<string>;
  /** The look of the running text. */
  readonly body: string;
  /** Looks only labels are set in: what they set apart is a label even where one statblock alone has it. */
  readonly labelLooks: ReadonlySet<string>;
  /** Looks that open lines and hardly ever stand inside one. */
  readonly openLooks: ReadonlySet<string>;
  /** Looks entries' names are set in, closed with a full stop or colon. */
  readonly entryLooks: ReadonlySet<string>;
  /** Looks (with their size) whose lines most statblocks share: headings, where the names of entries differ from one to the next. */
  readonly headingLooks: ReadonlySet<string>;
  /** Lines that stand alone in several frames. */
  readonly headings: ReadonlySet<string>;
  /** Most entries stand apart from the one before, so a lead right under its line belongs to that entry. */
  readonly apart: boolean;
}

/** A number or dice open a value ("+4", "d6", "2d8"). */
export const VALUE = /^[+\-\u2212\u2013]?(\d|d\d)/i;

export const MARK = /^[\u2022\u25cf\u25aa\u25a0\u00b7\u2219\u25e6\u2023*\u00bb|]$/;

export const keyOf = (text: string): string => text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}#]+/gu, ' ').trim();
export const textOf = (words: readonly Word[]): string => words.reduce((text, word, at) => {
  const before = words[at - 1];
  if (!before) return word.text;
  if (before.hyphen === 'join') return text.replace(/-$/, '') + word.text;
  const touching = !word.spaced && before.line === word.line && word.x0 - before.x1 < 0.13 * Math.min(word.size, before.size);
  return `${text}${before.hyphen === 'keep' || touching ? '' : ' '}${word.text}`;
}, '');

const lookOf = (word: Word): string => `${word.face}|${word.bold ? 'b' : ''}${word.italic ? 'i' : ''}|${word.color}`;

function runsOf(words: readonly Word[]): Run[] {
  const runs: { from: number; to: number; look: string }[] = [];
  words.forEach((word, at) => {
    const last = runs.at(-1);
    const before = words[at - 1];
    const look = /^[\p{P}\p{S}]+$/u.test(word.text) && !/^[\u2013\u2014-]$/.test(word.text) && last ? last.look : lookOf(word);
    const sized = before && Math.max(before.size, word.size) > 1.3 * Math.min(before.size, word.size) && /[\p{L}\p{N}]/u.test(word.text);
    if (last && last.look === look && !sized && !MARK.test(word.text) && !(before && MARK.test(before.text))) last.to = at + 1;
    else runs.push({ from: at, to: at + 1, look });
  });
  return runs.map((run) => {
    const text = textOf(words.slice(run.from, run.to));
    return { ...run, text, key: keyOf(text) };
  });
}

/** The lines of a flow of rows, each with its runs and how it follows the one above. */
export function linesOf(rows: readonly Row[], right = Math.max(...rows.map((row) => row.x1))): Line[] {
  const lines = rows.map((row, at) => {
    const before = rows[at - 1];
    const height = row.y1 - row.y0;
    const gap = before && before.part === row.part ? Math.max(0, row.y0 - before.y1) / height : before ? 1 : 0;
    const start = Math.max(0, row.words.findIndex((word) => !word.symbol && !MARK.test(word.text)));
    const lead = row.words[start];
    const wrapped = before !== undefined && lead !== undefined && before.part === row.part && before.x1 + 0.25 * lead.size + (lead.x1 - lead.x0) > right;
    return { row, runs: runsOf(row.words), start, bullet: start > 0, gap, first: before === undefined, wrapped };
  });
  const within = lines.filter((line) => line.wrapped).map((line) => line.gap).sort((a, b) => a - b);
  const usual = within[Math.floor(within.length / 2)] ?? Math.min(...lines.slice(1).map((line) => line.gap), 0.35);
  return lines.map((line) => ({ ...line, apart: line.gap > usual + 0.2 }));
}

export const lineText = (line: Line): string => textOf(line.row.words.slice(line.start));
export const endsSentence = (text: string): boolean => /[.!?:;)\]"\u201d\u2019]$/.test(text.trim());

/** Words that can be a label or an entry's name: a few, the first with a capital, a number only in brackets or at the end. */
export function nameable(text: string): boolean {
  const bare = text.replace(/[.:]$/, '').replace(/\([^()]*\)/g, '').trim();
  return bare.length > 0 && bare.split(/\s+/).length <= 7 && /^["'\u201c\u2018]?\p{Lu}/u.test(bare) && !/^\S*\d/.test(bare) && (!/\d/.test(bare) || /^[^\d]+\d+\+?$/.test(bare) === /:$/.test(text)) && !/([^\s.]{4,}\.|[;!?])\s/.test(bare);
}

/** Bold, italic or a colour no sentence has. */
function setApart(look: string, prose: ReadonlySet<string>): boolean {
  const [, style = '', color = ''] = look.split('|');
  return style !== '' || ![...prose].some((each) => each.endsWith(`|${color}`));
}

/** The runs of a line that look like a label: followed by words of another look, or closed by a colon or full stop. */
export function styledRuns(line: Line, prose: ReadonlySet<string>): (Run & { readonly opens: boolean; readonly closed: boolean; readonly weak: boolean; readonly cut: boolean })[] {
  const { words } = line.row;
  return line.runs.flatMap((run, at) => {
    if (run.to <= line.start) return [];
    const from = Math.max(run.from, line.start);
    // "Long claws +8", "HP 5": a run that sets a name and its number in one look ends at the number.
    const depth = (index: number): number => [...textOf(words.slice(from, index))].reduce((open, char) => open + (char === '(' ? 1 : char === ')' ? -1 : 0), 0);
    const number = words.findIndex((word, index) => index > from && index < run.to && depth(index) <= 0
      && (VALUE.test(word.text) || (words[index - 1]?.text.endsWith(')') === true && word.x0 - (words[index - 1]?.x1 ?? 0) > 1.4 * word.size)));
    const cut = number > 0 && !prose.has(run.look) && setApart(run.look, prose) && !/^\d+\+?[.:]$/.test(words[number]?.text ?? '') ? number : run.to;
    const text = textOf(words.slice(from, cut));
    const next = cut < run.to ? run : line.runs[at + 1];
    const closed = /[.:]$/.test(text) || (cut === run.to && /^[.:]/.test(next?.text ?? ''));
    if (!next || !nameable(closed && !/[.:]$/.test(text) ? `${text}:` : text)) return [];
    return [{ ...run, from, to: cut, text, key: keyOf(text), opens: from === line.start || MARK.test(words[from - 1]?.text ?? ''), closed, cut: cut < run.to, weak: cut < run.to && line.runs.filter((each) => each.to > line.start).length === 1 }];
  });
}

const COLON = /^(["'\u201c]?\p{Lu}[^.:;!?\u2022]{0,38}?):(?=\s|$)/u;

/** The words before a colon that opens a line, where nothing sets them apart. */
export function colonLead(line: Line): { to: number; text: string } | null {
  const match = COLON.exec(lineText(line));
  if (!match?.[1] || match[1].split(' ').length > 5) return null;
  const { words } = line.row;
  const to = words.findIndex((word, at) => at >= line.start && word.text.endsWith(':')) + 1;
  return to > 0 ? { to, text: match[1] } : null;
}

/** The capitalised words a line opens with that come back at other statblocks' lines, for books that set labels in the text's own look. */
function openings(lines: readonly (readonly Line[])[]): Map<string, number> {
  const seen = new Map<string, Set<number>>();
  const next = new Map<string, Set<string>>();
  const looks = new Map<string, Set<string>>();
  lines.forEach((own, frame) => {
    for (const line of own) {
      const words = line.row.words.slice(line.start);
      const look = line.runs.find((run) => run.to > line.start)?.look ?? '';
      for (let count = 1; count <= Math.min(4, words.length - 1); count++) {
        const taken = words.slice(0, count);
        if (/\d/.test(taken.at(-1)?.text ?? '') || /[,;.:]$/.test(taken.slice(0, -1).at(-1)?.text ?? '')) break;
        if (/^\p{Ll}/u.test(taken.at(-1)?.text ?? '')) continue;
        const key = keyOf(textOf(taken));
        if (!nameable(textOf(taken)) || /[,;.]$/.test(textOf(taken))) continue;
        seen.set(key, (seen.get(key) ?? new Set()).add(frame));
        next.set(key, (next.get(key) ?? new Set()).add(words[count]?.text ?? ''));
        looks.set(key, (looks.get(key) ?? new Set()).add(look));
      }
    }
  });
  const out = new Map<string, number>();
  const least = Math.max(2, 0.3 * lines.length);
  for (const [key, frames] of seen) {
    if (frames.size < least) continue;
    // The label ends where the statblocks go on with other words, or with a value.
    const longer = [...seen].filter(([other, own]) => other.startsWith(`${key} `) && own.size >= 0.9 * frames.size);
    const shorter = [...seen].some(([other, own]) => key.startsWith(`${other} `) && own.size > frames.size / 0.9 && own.size >= least);
    const goesOn = [...(next.get(key) ?? [])];
    if (longer.length > 0 || shorter || (goesOn.length < 2 && !goesOn.some((word) => /^[\d+\-\u2212\u2013(]/.test(word)))) continue;
    out.set(key, frames.size);
  }
  // One word that opens many lines of a look ("Medium dragon", "Medium humanoid") is no label; a stat block sets several in it.
  const inLook = (look: string): number => [...out.keys()].filter((key) => looks.get(key)?.has(look)).length;
  for (const key of [...out.keys()].filter((each) => ![...(looks.get(each) ?? [])].some((look) => inLook(look) >= 3))) out.delete(key);
  return out;
}

/** The looks of runs that go on for a sentence. */
function proseLooks(lines: readonly Line[]): Set<string> {
  const words = new Map<string, { all: number; long: number }>();
  for (const line of lines) for (const run of line.runs) {
    const seen = words.get(run.look) ?? { all: 0, long: 0 };
    const count = run.to - run.from;
    seen.all += count;
    if (count >= 5 && /\p{Ll}{2,} \p{Ll}/u.test(run.text)) seen.long += count;
    words.set(run.look, seen);
  }
  const total = [...words.values()].reduce((sum, each) => sum + each.all, 0);
  return new Set([...words].filter(([, { all, long }]) => all >= 0.05 * total && long >= 0.6 * all).map(([look]) => look));
}

function phrasesOf(lines: readonly (readonly Line[])[], prose: ReadonlySet<string>): Set<string> {
  const seen = new Map<string, { frames: Set<number>; next: Set<string> }>();
  lines.forEach((own, frame) => {
    for (const line of own) for (const run of line.runs) {
      if (prose.has(run.look)) continue;
      const words = line.row.words.slice(run.from, run.to);
      for (let count = 2; count <= Math.min(3, words.length); count++) {
        const after = words[count]?.text ?? '';
        if (words.slice(0, count).some((word) => /\d/.test(word.text)) || (after !== '' && !/^\p{Lu}/u.test(after) && !words[count - 1]?.text.endsWith(','))) continue;
        const key = keyOf(textOf(words.slice(0, count)));
        const each = seen.get(key) ?? { frames: new Set(), next: new Set() };
        each.frames.add(frame);
        each.next.add(after);
        seen.set(key, each);
      }
    }
  });
  return new Set([...seen].filter(([, { frames, next }]) => frames.size >= 3 && next.size >= 3).map(([key]) => key));
}

/** How many lines set apart from the text come back in the other statblocks over plain text: headings that do the work of labels. */
function recurringHeads(lines: readonly (readonly Line[])[], prose: ReadonlySet<string>, least: number): number {
  const seen = new Map<string, number>();
  for (const own of lines) for (const key of new Set(own.filter((line) => line.runs.every((run) => !prose.has(run.look)) && line.row.words.length <= 6).map((line) => keyOf(lineText(line))))) seen.set(key, (seen.get(key) ?? 0) + 1);
  return [...seen.values()].filter((count) => count >= least).length;
}

/** Lines that go on with each other in one look, as a string of values wraps: up to a full stop, a gap or other print. */
export function stringsOf(lines: readonly Line[]): Line[][] {
  const lookAt = (line: Line, end: 'first' | 'last'): string | undefined => (end === 'first' ? line.runs.find((run) => run.to > line.start) : line.runs.at(-1))?.look;
  const out: Line[][] = [];
  for (const line of lines) {
    const last = out.at(-1)?.at(-1);
    const goesOn = last !== undefined && !line.first && !line.apart && !line.bullet && lookAt(last, 'last') === lookAt(line, 'first') && !/[.:]$/.test(lineText(last));
    if (goesOn) out.at(-1)?.push(line);
    else out.push([line]);
  }
  return out;
}

export function evidenceOf(frames: readonly (readonly Flow[])[]): Evidence {
  const lines = frames.map((flows) => flows.flatMap((flow) => (flow.kind === 'rows' ? linesOf(flow.rows, flow.right) : [])));
  const seen = new Map<string, Set<number>>();
  const add = (key: string, frame: number): void => {
    if (key) seen.set(key, (seen.get(key) ?? new Set()).add(frame));
  };
  const looks = new Map<string, { opens: number; all: number; keys: string[]; open: string[]; closed: number }>();
  const letters = new Map<string, number>();
  for (const line of lines.flat()) for (const run of line.runs) letters.set(run.look, (letters.get(run.look) ?? 0) + run.text.length);
  // Upright print, where there is a fair share of it: a sheet of short values can hold more letters in its bold labels.
  const total = [...letters.values()].reduce((sum, count) => sum + count, 0);
  const ranked = [...letters].sort((a, b) => b[1] - a[1]).map(([look]) => look);
  const body = ranked.find((look) => look.split('|')[1] === '' && (letters.get(look) ?? 0) >= 0.2 * total) ?? ranked[0] ?? '';
  const prose = proseLooks(lines.flat());
  prose.add(body);
  const over = new Map<string, number>();
  for (const own of lines) own.forEach((line, at) => {
    const next = own[at + 1];
    const look = line.runs.at(-1)?.look ?? '';
    if (next && !next.first && line.runs.filter((run) => run.to > line.start).length === 1 && line.row.words.length <= 6 && !prose.has(look) && prose.has(next.runs.find((run) => run.to > next.start)?.look ?? '')) over.set(look, (over.get(look) ?? 0) + 1);
  });
  const alone = new Map<string, Set<number>>();
  const aloneIn = new Map<string, string[]>();
  const gaps = { apart: 0, close: 0 };
  frames.forEach((flows, frame) => {
    for (const flow of flows) if (flow.kind === 'table') for (const cell of flow.cells) add(keyOf(textOf(cell.label)), frame);
    for (const line of lines[frame] ?? []) {
      for (const run of styledRuns(line, prose)) {
        const next = line.row.words[run.to];
        const sized = next !== undefined && next.size > 1.3 * (line.row.words[run.from]?.size ?? 0);
        // A plain word before a stressed one ("The" before a keyword) is no label; over a number or larger print it is.
        if (!run.weak && (run.look !== body || run.closed || sized || /^[+\-\u2212\u2013]?\d/.test(next?.text ?? ''))) add(run.key, frame);
        const look = looks.get(run.look) ?? { opens: 0, all: 0, keys: [], open: [], closed: 0 };
        look.all++;
        look.keys.push(run.key);
        if (!run.closed) look.open.push(run.key);
        else if (run.opens) look.closed++;
        if (run.opens && !line.wrapped) look.opens++;
        looks.set(run.look, look);
      }
      const colon = colonLead(line);
      if (colon) add(keyOf(colon.text), frame);
      const text = lineText(line);
      if (line.row.words.length <= 5 && !/[\d.,:;]/.test(text) && (/^\p{Lu}/u.test(text) || line.runs.every((run) => !prose.has(run.look)))) {
        alone.set(keyOf(text), (alone.get(keyOf(text)) ?? new Set()).add(frame));
        const look = `${line.runs.at(-1)?.look ?? ''}${Math.round(Math.max(...line.row.words.map((word) => word.size)))}`;
        aloneIn.set(look, [...(aloneIn.get(look) ?? []), keyOf(text)]);
      }
      if (styledRuns(line, prose)[0]?.closed && styledRuns(line, prose)[0]?.opens && !line.first) gaps[line.apart ? 'apart' : 'close']++;
    }
  });
  // Where labels have a look of their own, the words its sentences open with are no labels.
  const styledLabels = [...looks].flatMap(([look, { open }]) => (prose.has(look) ? [] : [...new Set(open)].filter((key) => (seen.get(key)?.size ?? 0) >= Math.max(2, 0.3 * frames.length)))).length + recurringHeads(lines, prose, Math.max(2, 0.6 * frames.length));
  for (const [key, count] of openings(lines)) if (!seen.has(key) && styledLabels < 3) seen.set(key, new Set(Array.from({ length: count }, (_, at) => at)));
  // The line under the name says another thing from one statblock to the next ("Medium Humanoid", "Large Dragon"): a value, however often one of them comes back.
  const under = lines.flatMap((own) => (own[0] ? [keyOf(lineText(own[0]))] : []));
  const most = Math.max(0, ...[...new Set(under)].map((key) => under.filter((each) => each === key).length));
  if (most < 0.8 * under.length) for (const key of under) alone.delete(key);
  const support = new Map([...seen].map(([key, own]) => [key, own.size]));
  const least = Math.max(2, 0.3 * frames.length);
  return {
    frames: frames.length,
    body,
    prose,
    overLooks: new Set([...over].filter(([, count]) => count >= Math.max(2, 0.3 * frames.length)).map(([look]) => look)),
    openers: pieceOpeners(lines.map((own) => stringsOf(own).map((string) => string.flatMap((line) => line.row.words.slice(line.start))))),
    phrases: phrasesOf(lines, prose),
    support,
    common: new Set([...support].filter(([, count]) => count >= least).map(([key]) => key)),
    // The text's own look sets labels only where most of what stands in it before another look comes back (plain labels over large numbers).
    leadLooks: new Set([...looks].filter(([look, { opens, all, keys }]) => opens >= 0.25 * all && (look !== body || keys.filter((key) => (support.get(key) ?? 0) >= least).length >= 0.6 * keys.length)).map(([look]) => look)),
    labelLooks: new Set([...looks].filter(([look, { open }]) => look !== body && open.length >= 3 && open.filter((key) => (support.get(key) ?? 0) >= least).length >= 0.7 * open.length).map(([look]) => look)),
    openLooks: new Set([...looks].filter(([look, { opens, all }]) => look !== body && opens >= 0.7 * all).map(([look]) => look)),
    entryLooks: new Set([...looks].filter(([look, { closed }]) => look !== body && closed >= Math.max(2, 0.3 * frames.length)).map(([look]) => look)),
    headingLooks: new Set([...aloneIn].filter(([, keys]) => keys.filter((key) => (alone.get(key)?.size ?? 0) >= 2).length >= 0.5 * keys.length).map(([look]) => look)),
    headings: new Set([...alone].filter(([, own]) => own.size >= 2).map(([key]) => key)),
    apart: gaps.apart > 0.4 * (gaps.apart + gaps.close),
  };
}
