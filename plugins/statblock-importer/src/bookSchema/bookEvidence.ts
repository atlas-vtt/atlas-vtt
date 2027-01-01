import type { Flow } from './frameColumns';
import { colonLead, styledRuns } from './lineLabels';
import { openingWords } from './openingWords';
import { firstLook, keyOf, lineText, linesOf, stringsOf, textOf, type Line } from './printedLines';
import { pieceOpeners } from './statStrings';

/**
 * What the statblocks of one kind show together: which runs of words come back in the same place with
 * other words after them (labels), in which looks labels are set, and what stands alone as a heading.
 */

export interface Evidence {
  readonly frames: number;
  /** What the pieces of a string of values begin with, statblock after statblock. */
  readonly openers: ReadonlySet<string>;
  readonly common: ReadonlySet<string>;
  /** Looks whose runs open lines: labels and entry names, not a stressed word in a sentence. */
  readonly leadLooks: ReadonlySet<string>;
  /** Looks sentences are set in. */
  readonly prose: ReadonlySet<string>;
  /** Looks that stand alone over text in another look: the names of entries set as small headings. */
  readonly overLooks: ReadonlySet<string>;
  /** The look of the running text. */
  readonly body: string;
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

/** Upright print, where there is a fair share of it: a sheet of short values can hold more letters in its bold labels. */
function bodyLook(lines: readonly Line[]): string {
  const letters = new Map<string, number>();
  for (const line of lines) for (const run of line.runs) letters.set(run.look, (letters.get(run.look) ?? 0) + run.text.length);
  const total = [...letters.values()].reduce((sum, count) => sum + count, 0);
  const ranked = [...letters].sort((a, b) => b[1] - a[1]).map(([look]) => look);
  return ranked.find((look) => look.split('|')[1] === '' && (letters.get(look) ?? 0) >= 0.2 * total) ?? ranked[0] ?? '';
}

/** How often each look stands alone on a line over running text. */
function looksOverText(frames: readonly (readonly Line[])[], prose: ReadonlySet<string>): Map<string, number> {
  const over = new Map<string, number>();
  for (const lines of frames) lines.forEach((line, at) => {
    const next = lines[at + 1];
    const look = line.runs.at(-1)?.look ?? '';
    const single = line.runs.filter((run) => run.to > line.start).length === 1 && line.row.words.length <= 6;
    if (next && !next.first && single && !prose.has(look) && prose.has(firstLook(next) ?? '')) over.set(look, (over.get(look) ?? 0) + 1);
  });
  return over;
}

/** The statblocks each key was seen in. */
class Sightings {
  private readonly frames = new Map<string, Set<number>>();

  add(key: string, frame: number): void {
    if (key) this.frames.set(key, (this.frames.get(key) ?? new Set()).add(frame));
  }

  has(key: string): boolean {
    return this.frames.has(key);
  }

  in(key: string): number {
    return this.frames.get(key)?.size ?? 0;
  }

  /** The keys seen in at least so many statblocks. */
  often(least: number): Set<string> {
    return new Set([...this.frames.keys()].filter((key) => this.in(key) >= least));
  }
}

/** What stood in a look as a label or a name would. */
interface LookUse { opens: number; all: number; closed: number; readonly keys: string[]; readonly open: string[] }

/** What the runs that look like labels tell: the labels, and how each look is used. */
class LabelEvidence {
  readonly labels = new Sightings();
  readonly looks = new Map<string, LookUse>();

  constructor(private readonly body: string, private readonly prose: ReadonlySet<string>) {}

  add(line: Line, frame: number): void {
    for (const run of styledRuns(line, this.prose)) {
      const next = line.row.words[run.to];
      const larger = next !== undefined && next.size > 1.3 * (line.row.words[run.from]?.size ?? 0);
      // A plain word before a stressed one ("The" before a keyword) is no label; over a number or larger print it is.
      if (!run.weak && (run.look !== this.body || run.closed || larger || /^[+\-\u2212\u2013]?\d/.test(next?.text ?? ''))) this.labels.add(run.key, frame);
      const use = this.looks.get(run.look) ?? { opens: 0, all: 0, closed: 0, keys: [], open: [] };
      use.all++;
      use.keys.push(run.key);
      if (!run.closed) use.open.push(run.key);
      else if (run.opens) use.closed++;
      if (run.opens && !line.wrapped) use.opens++;
      this.looks.set(run.look, use);
    }
    const colon = colonLead(line);
    if (colon) this.labels.add(keyOf(colon.text), frame);
  }

  /** Looks that pass, by how they are used. */
  looksThat(passes: (use: LookUse, look: string) => boolean): Set<string> {
    return new Set([...this.looks].filter(([look, use]) => passes(use, look)).map(([look]) => look));
  }
}

/** Lines that stand alone, and the looks they stand in. */
class HeadingEvidence {
  private readonly alone = new Sightings();
  private readonly looks = new Map<string, string[]>();
  private readonly notHeadings = new Set<string>();

  constructor(private readonly prose: ReadonlySet<string>) {}

  add(line: Line, frame: number): void {
    const text = lineText(line);
    if (line.row.words.length > 5 || /[\d.,:;]/.test(text) || !(/^\p{Lu}/u.test(text) || line.runs.every((run) => !this.prose.has(run.look)))) return;
    this.alone.add(keyOf(text), frame);
    const look = `${line.runs.at(-1)?.look ?? ''}${Math.round(Math.max(...line.row.words.map((word) => word.size)))}`;
    this.looks.set(look, [...(this.looks.get(look) ?? []), keyOf(text)]);
  }

  /** The line under the name says another thing from one statblock to the next ("Medium Humanoid", "Large Dragon"): a value, however often one of them comes back. */
  leaveOutUnderNames(frames: readonly (readonly Line[])[]): void {
    const under = frames.flatMap((lines) => (lines[0] ? [keyOf(lineText(lines[0]))] : []));
    const most = Math.max(0, ...[...new Set(under)].map((key) => under.filter((each) => each === key).length));
    if (most < 0.8 * under.length) for (const key of under) this.notHeadings.add(key);
  }

  headings(): Set<string> {
    return new Set([...this.alone.often(2)].filter((key) => !this.notHeadings.has(key)));
  }

  lookSet(): Set<string> {
    const headings = this.headings();
    return new Set([...this.looks].filter(([, keys]) => keys.filter((key) => headings.has(key)).length >= 0.5 * keys.length).map(([look]) => look));
  }
}

/** Whether most entries stand apart from the line above them. */
function entriesApart(lines: readonly Line[], prose: ReadonlySet<string>): boolean {
  const entries = lines.filter((line) => {
    const [run] = styledRuns(line, prose);
    return run?.closed && run.opens && !line.first;
  });
  return entries.filter((line) => line.apart).length > 0.4 * entries.length;
}

export function evidenceOf(frames: readonly (readonly Flow[])[]): Evidence {
  const lines = frames.map((flows) => flows.flatMap((flow) => (flow.kind === 'rows' ? linesOf(flow.rows, flow.right) : [])));
  const least = Math.max(2, 0.3 * frames.length);
  const body = bodyLook(lines.flat());
  const prose = new Set([...proseLooks(lines.flat()), body]);
  const found = new LabelEvidence(body, prose);
  const alone = new HeadingEvidence(prose);
  frames.forEach((flows, frame) => {
    for (const flow of flows) if (flow.kind === 'table') for (const cell of flow.cells) found.labels.add(keyOf(textOf(cell.label)), frame);
    for (const line of lines[frame] ?? []) {
      found.add(line, frame);
      alone.add(line, frame);
    }
  });
  alone.leaveOutUnderNames(lines);
  // Where labels have a look of their own, the words its sentences open with are no labels.
  const styled = [...found.looks].flatMap(([look, { open }]) => (prose.has(look) ? [] : [...new Set(open)].filter((key) => found.labels.in(key) >= least))).length;
  const plain = styled < 3 ? [...openingWords(lines)].filter(([key]) => !found.labels.has(key)) : [];
  const support = (key: string): number => plain.find(([each]) => each === key)?.[1] ?? found.labels.in(key);
  return {
    frames: frames.length, body, prose,
    openers: pieceOpeners(lines.map((own) => stringsOf(own).map((string) => string.flatMap((line) => line.row.words.slice(line.start))))),
    common: new Set([...found.labels.often(least), ...plain.filter(([, count]) => count >= least).map(([key]) => key)]),
    // The text's own look sets labels only where most of what stands in it before another look comes back (plain labels over large numbers).
    // Labels run into one paragraph open few lines, and come back all the same.
    leadLooks: found.looksThat(({ opens, all, keys }, look) => (look !== body && !prose.has(look) && keys.length >= 3 * frames.length && keys.filter((key) => support(key) >= least).length >= 0.6 * keys.length) || opens >= 0.25 * all && (look !== body || keys.filter((key) => support(key) >= least).length >= 0.6 * keys.length)),
    openLooks: found.looksThat(({ opens, all }, look) => look !== body && opens >= 0.7 * all),
    entryLooks: found.looksThat(({ closed }, look) => look !== body && closed >= least),
    overLooks: new Set([...looksOverText(lines, prose)].filter(([, count]) => count >= least).map(([look]) => look)),
    headings: alone.headings(),
    headingLooks: alone.lookSet(),
    apart: entriesApart(lines.flat(), prose),
  };
}
