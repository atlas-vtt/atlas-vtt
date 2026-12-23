import { createHash } from 'node:crypto';
import { templatesFrom } from '../../../src/atlas/vaultTemplates';
import { parseTemplate } from '../../../src/atlasModel/statblocks/format/parseTemplate';
import type { ReadStatblock } from '../../../src/scanJob/scanJobTypes';
import { loadMupdf } from '../../../src/source/mupdfLoader';
import { openMupdf } from '../../../src/source/mupdfSource';
import { NO_TEACHING } from '../../../src/teach/bookTeaching';
import { overScanned } from '../../../src/teach/overScanned';
import { readLayout, type LayoutRead, type TemplateInput } from '../../../src/textReader/readLayout';
import { layOutTextBook, type LaidOutBook } from '../../../src/textReader/readTextBook';
import { inventedGlyphs } from '../../support/inventedGlyphs';
import { teachBook } from '../../../src/textReader/teach/teachBook';
import { TeachingBook } from '../../../src/textReader/teach/teachingBook';
import { describeSpec, inventedBook, printedBook, profilesOf, type BookSpec, type InventedBook, type KindsOf, type LayoutOf, type PagesOf, type PrintedBook } from './inventedBooks';
import type { ReadingProfile } from '../../../src/profiles/profileTypes';
import { aboutOf, foundIn, freshWrong, readTwice, ruleBroken, type Reading } from './ruleCheck';
import { fixedOn, nextSteps, pick, seeded, takeBacks, taughtAbout, type Session, type Step } from './userSteps';

/**
 * One seed of the rule's test: a book drawn from the seed, read fresh as the worker reads it, then taught step by step
 * as the worker's `teach-text` teaches it, by what the seed's user does, and at last everything taken back in an order
 * the seed draws. A layout that comes with the importer must read its own kind of statblock as printed (`freshWrong`);
 * after every step the rule is checked (`ruleBroken`); after a step that takes something back, what the worker answers
 * is byte for byte what a worker that never saw the steps taken back answers to what remains; once all is taken back
 * the reading must be the fresh one. A report names the seed, the book and every step up to the first that broke the
 * rule.
 */

const TEMPLATE = 'builtin:5e-2024-monster';
/** How many breaks of the rule a report shows. */
const SHOWN = 6;
export const TEMPLATES: readonly TemplateInput[] = templatesFrom([]).filter((template) => template.id === TEMPLATE).map((template) => ({ json: template.raw }));
const FIELDS = TEMPLATES.flatMap((input) => parseTemplate(input.json, { allowBuiltIn: true }).template?.fields ?? []);
const KEYS: readonly string[] = FIELDS.map((field) => field.key);
const LABELS: Readonly<Record<string, string>> = Object.fromEntries(FIELDS.map((field) => [field.key, field.label]));

interface Prepared {
  readonly book: InventedBook;
  readonly laidOut: LaidOutBook;
  readonly fresh: LayoutRead;
}

const laidOutBooks = new Map<string, Promise<{ readonly printed: PrintedBook; readonly laidOut: LaidOutBook }>>();
const prepared = new Map<string, Promise<Prepared>>();

/** The book laid out as the worker lays it out; no layout here remaps a glyph, so its pages lay out alike whichever reads them. */
async function layOutBook(spec: BookSpec, profiles: readonly ReadingProfile[]): Promise<{ readonly printed: PrintedBook; readonly laidOut: LaidOutBook }> {
  const printed = await printedBook(spec);
  const { mupdf } = await loadMupdf();
  const opened = openMupdf(mupdf, { bytes: printed.bytes, sha256: createHash('sha256').update(printed.bytes).digest('hex') });
  if (opened.kind !== 'opened') throw new Error(`The book did not open: ${opened.kind}`);
  const { source } = opened;
  try {
    const laidOut = await layOutTextBook({ count: source.info().pageCount, read: (page, use) => use(source.page(page)) }, { profiles, skip: [] }, () => Promise.resolve());
    // Its users see each letter of a span as an equal share of its box (`lineWords`), and so does its learner.
    return { printed, laidOut: { ...laidOut, glyphs: inventedGlyphs(laidOut.lines) } };
  } finally {
    source.close();
  }
}

async function prepare(spec: BookSpec): Promise<Prepared> {
  const { layout: _layout, ...print } = spec;
  const key = JSON.stringify(print);
  const known = laidOutBooks.get(key) ?? layOutBook(spec, profilesOf(spec));
  laidOutBooks.set(key, known);
  const { printed, laidOut } = await known;
  const book = inventedBook(spec, printed);
  const first = new TeachingBook(laidOut);
  const read = readLayout(laidOut.lines, book.profiles, TEMPLATES, { detection: laidOut.detection, facts: first.facts, reading: first.reading(TEMPLATES) });
  return { book, laidOut, fresh: read ?? { template: null, statblocks: [] } };
}

export function preparedBook(spec: BookSpec): Promise<Prepared> {
  const key = JSON.stringify(spec);
  const known = prepared.get(key) ?? prepare(spec);
  prepared.set(key, known);
  return known;
}

const LAYOUTS: readonly LayoutOf[] = ['shipped', 'none', 'vault'];
const KINDS: readonly KindsOf[] = ['one', 'reads-one', 'skips-one'];
const PAGES: readonly PagesOf[] = ['one', 'two', 'many', 'cover'];

/**
 * The book of a seed: every 72 seeds go through each layout, the reviews' traps or none, kinds and pages once, the three
 * layouts of one printed book one after the other; where the Gear lines stand and whether a value names a later field's
 * word turn over within them and from one 72 to the next.
 */
export function specOf(seed: number): BookSpec {
  const round = Math.floor(seed / 72);
  return {
    layout: LAYOUTS[seed % 3] ?? 'shipped',
    traps: Math.floor(seed / 3) % 2 === 1,
    kinds: KINDS[Math.floor(seed / 6) % 3] ?? 'one',
    pages: PAGES[Math.floor(seed / 18) % 4] ?? 'two',
    armed: 3,
    split: (Math.floor(seed / 6) + round) % 2 === 1,
    laterWord: (Math.floor(seed / 9) + round) % 2 === 1,
  };
}

/** A reading as it is compared: in page order, without the ids a step numbers its statblocks by and the kind it tags them with. */
export function canonical(statblocks: readonly ReadStatblock[]): string {
  const plain = statblocks.map(({ id: _id, kind: _kind, ...rest }) => rest);
  return JSON.stringify([...plain].sort((a, b) => a.page - b.page || a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0]));
}

/** The fresh reading as the scan reader's of the same book, every value of it doubted: a fix may then carry to any statblock (`overScanned`). */
function doubtedThroughout(statblocks: readonly ReadStatblock[]): ReadStatblock[] {
  return statblocks.map((statblock) => ({ ...statblock, doubts: [...statblock.doubts, ...Object.keys(statblock.fields).map((key) => ({ kind: 'field-check' as const, detail: key, flag: `field-check:${key}`, paths: [key] }))] }));
}

/**
 * The same step on a book the scan reader read first (`overScanned`, its reading here the fresh one with every value
 * doubted): the statblock a fix is about shows the value fixed as the step on the book's text shows it, and "right" and
 * "All right" confirm, so they bring the step's reading into no statblock, the one confirmed included.
 */
function scanPathBroken(book: InventedBook, step: Step, taught: readonly ReadStatblock[], scanned: readonly ReadStatblock[]): string[] {
  const fixes = step.teaching.fixes ?? [];
  const over = overScanned(taught, scanned, fixes);
  const unconfirmed = overScanned(taught, scanned, fixes.filter((fix) => fix.value.kind !== 'right'));
  const confirming = over.flatMap((statblock, at) => {
    const without = unconfirmed[at];
    const changed = Object.keys({ ...statblock.fields, ...without?.fields }).filter((key) => JSON.stringify(statblock.fields[key] ?? null) !== JSON.stringify(without?.fields[key] ?? null));
    return changed.map((key) => `on a book the scan reader read, what was confirmed set ${key} of ${JSON.stringify(statblock.fields.name ?? statblock.id)} to ${JSON.stringify(statblock.fields[key])}, where without it the reading holds ${JSON.stringify(without?.fields[key])}`);
  });
  const key = step.fixed && 'key' in step.fixed ? step.fixed.key : null;
  const last = [...fixes].reverse().find((fix) => fix.key === key && step.about !== null && aboutOf(book, fix.statblock) === step.about);
  if (key === null || step.about === null || last?.value.kind === 'right') return confirming;
  const [text, scan] = [foundIn(book, taught).get(step.about), foundIn(book, over).get(step.about)];
  return [...confirming, ...(text && scan && JSON.stringify(scan.fields[key] ?? null) !== JSON.stringify(text.fields[key] ?? null) ? [`on a book the scan reader read the fix sets ${key} of ${book.truth[step.about]?.name ?? step.about} to ${JSON.stringify(scan.fields[key])}, where on its text it sets ${JSON.stringify(text.fields[key])}`] : [])];
}

export interface SeedRun {
  readonly report: string;
  readonly broken: readonly string[];
  readonly steps: number;
}

/** `actions`: how many things the user does before taking everything back. */
export async function runSeed(seed: number, actions: number): Promise<SeedRun> {
  const random = seeded(seed);
  const spec = specOf(seed);
  const { book, laidOut, fresh } = await preparedBook(spec);
  const taught = new TeachingBook(laidOut);
  const reading = (statblocks: readonly ReadStatblock[]): Reading => ({ found: foundIn(book, statblocks), twice: readTwice(book, statblocks) });
  const first = teachBook(taught, NO_TEACHING, book.profiles, TEMPLATES);
  const freshReading = reading(fresh.statblocks);
  const scannedFirst = doubtedThroughout(fresh.statblocks);
  let session: Session = { book, teaching: NO_TEACHING, growing: null, reply: first, shown: fresh.statblocks, keys: KEYS, labels: LABELS, lines: laidOut.lines };
  const log: string[] = [];
  const report = (broken: readonly string[]): SeedRun => ({
    broken,
    steps: log.length,
    report: [`seed ${seed}: ${describeSpec(spec)}`, ...log.map((line, at) => `  ${at + 1}. ${line}`), ...broken.slice(0, SHOWN).map((line) => `  BROKEN: ${line}`), ...(broken.length > SHOWN ? [`  and ${broken.length - SHOWN} more`] : [])].join('\n'),
  });
  const apply = (step: Step): readonly string[] => {
    log.push(step.label);
    const reply = teachBook(taught, step.teaching, book.profiles, TEMPLATES);
    const facts = { book, fresh: freshReading, before: reading(session.shown), after: reading(reply.read.statblocks), about: step.about, takenBack: step.takenBack, taught: taughtAbout(book, step.teaching), fixedOn: fixedOn(book, step.teaching) };
    const broken = ruleBroken(step.fixed ? { ...facts, fixed: step.fixed } : facts);
    const anew = step.takenBack ? JSON.stringify(teachBook(new TeachingBook(laidOut), step.teaching, book.profiles, TEMPLATES)) : null;
    session = { ...session, teaching: step.teaching, growing: step.growing, reply, shown: reply.read.statblocks };
    const scanned = step.fixed ? scanPathBroken(book, step, reply.read.statblocks, scannedFirst) : [];
    return [...broken, ...scanned, ...(anew === null || anew === JSON.stringify(reply) ? [] : ['what was taken back still shows: the step reads otherwise than teaching only what remains'])];
  };
  const wrong = freshWrong(book, freshReading);
  if (wrong.length > 0) return report(wrong);
  for (let done = 0; done < actions; done++) {
    for (const step of nextSteps(session, random)) {
      const broken = apply(step);
      if (broken.length > 0) return report(broken);
    }
  }
  for (let drawn = pick(random, takeBacks(session)); drawn; drawn = pick(random, takeBacks(session))) {
    const broken = apply({ ...drawn, growing: null, takenBack: true });
    if (broken.length > 0) return report(broken);
  }
  const last = session.reply;
  const broken = [
    ...(canonical(last.read.statblocks) === canonical(fresh.statblocks) ? [] : ['everything taken back, the reading is not the fresh one']),
    ...(JSON.stringify(last) === JSON.stringify(first) ? [] : ['everything taken back, the step reads otherwise than the first step with nothing taught']),
  ];
  return report(broken);
}
