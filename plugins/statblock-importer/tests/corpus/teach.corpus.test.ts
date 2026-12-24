import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { lineStream } from '../../src/detect/bookPages';
import { detectRecords } from '../../src/detect/detectRecords';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { factsFromDetection } from '../../src/textReader/profile/bookFacts';
import { matchProfile, matchProfiles } from '../../src/textReader/profile/profileMatch';
import { rulesReading } from '../../src/textReader/readLayout';
import { corpusBooks, corpusDir, folderBooks, harnessBook, loadGolden } from './corpusBooks';
import { matchGolden } from './matchGolden';
import { readCorpusBook } from './readCorpusBook';
import { templateChoice } from './scoreFields';
import { EXAMPLES, ORDERS, teachRun, type BookRun, type Order } from './teachRun';
import { addScore, emptyTeachScore, median, pct, type TeachScore } from './teachScore';
import { folderTemplates } from './textReading';

/**
 * Whether one or two corrected statblocks teach the importer a Book no profile knows. Each text
 * Book of the corpus with a truth (the PDFs of `ATLAS_TEXT_PDFS`, matched to the listing by hash,
 * else the listing's books found on this machine) is read with every profile that recognises it hidden, by the rules
 * alone, and taught as `teachRun` does; the rest is scored against the truth. The pages are laid out
 * with the glyphs the harness confirms, as reading unknown private-use glyphs is no part of teaching
 * a layout. Each Book is held to what it reached (`text-lab/reached.teach.json`, by the start of its
 * hash), and the totals are printed against the bars the teach flow is built on.
 */

interface TeachReached {
  readonly fieldShare: number;
  readonly whole: number;
  readonly wrongNoDoubt: number;
  readonly actionsMedian: number;
}

const REACHED_FILE = path.join(corpusDir(), 'text-lab', 'reached.teach.json');
const reached = (existsSync(REACHED_FILE) ? JSON.parse(readFileSync(REACHED_FILE, 'utf8')) : {}) as Record<string, TeachReached>;
const listing = path.join(corpusDir(), 'corpus.json');
const hashes = new Map(((existsSync(listing) ? JSON.parse(readFileSync(listing, 'utf8')) : { books: [] }) as { books: { id: string; sha256?: string }[] }).books.map((book) => [book.id, book.sha256?.slice(0, 8) ?? book.id]));
const templates = folderTemplates(path.join(corpusDir(), 'templates')).map((template) => ({ json: template.raw }));
const only = (process.env.ASI_BOOKS ?? '').split(',').filter(Boolean);
const PDFS = process.env.ATLAS_TEXT_PDFS ?? '';

const books = (PDFS ? folderBooks(PDFS) : corpusBooks()).filter((book) => book.golden && Object.keys(harnessBook(book.id)?.templates ?? {}).length > 0 && (!only.length || only.includes(book.id)));

const totals = {
  rules: emptyTeachScore(),
  steps: Object.fromEntries(ORDERS.map((order) => [order, Array.from({ length: EXAMPLES }, emptyTeachScore)])) as Record<Order, TeachScore[]>,
  actions: Object.fromEntries(ORDERS.map((order) => [order, Array.from({ length: EXAMPLES }, (): number[] => [])])) as Record<Order, number[][]>,
  kinds: 0, readBack: 0,
  noise: { kinds: 0, harmful: 0, brokenAtOnce: 0, brokenNext: 0, doubted: 0, clean: emptyTeachScore(), noisy: emptyTeachScore(), noisyThenRight: emptyTeachScore() },
};
const rows: string[] = [];

function scoreCells(score: TeachScore): string {
  return `${pct(score.right, score.fields)} | ${pct(score.whole, score.statblocks, 1)} | ${pct(score.wrongNoDoubt, score.fields)}`;
}

function add(run: BookRun): void {
  addScore(totals.rules, run.rules);
  for (const order of ORDERS) {
    run.steps[order].forEach((score, at) => addScore(totals.steps[order][at] ?? emptyTeachScore(), score));
    run.actions[order].forEach((spent, at) => totals.actions[order][at]?.push(...spent));
  }
  totals.kinds += run.kinds;
  totals.readBack += run.readBack;
  const { noise } = totals;
  for (const key of ['kinds', 'harmful', 'brokenAtOnce', 'brokenNext', 'doubted'] as const) noise[key] += run.noise[key];
  addScore(noise.clean, run.noise.clean);
  addScore(noise.noisy, run.noise.noisy);
  addScore(noise.noisyThenRight, run.noise.noisyThenRight);
}

function verdict(name: string, pass: boolean, measured: string, bar: string): string {
  return `${pass ? 'MET   ' : 'MISSED'} ${name}: ${measured} (bar ${bar})`;
}

describe.skipIf(books.length === 0)('teaching a Book no profile knows', () => {
  afterAll(() => {
    if (!totals.kinds) return;
    const one = totals.steps.doubt[0] ?? emptyTeachScore();
    const second = (order: Order): TeachScore => totals.steps[order][1] ?? emptyTeachScore();
    const share = (score: TeachScore): number => score.right / Math.max(1, score.fields);
    const firstMedian = median(totals.actions.doubt[0] ?? []);
    console.log([
      '| Book | kinds | statblocks | rules alone: fields / whole / wrong, no doubt | one example per kind | actions per kind (median, max) |',
      '|---|---|---|---|---|---|',
      ...rows,
      `| total | ${totals.kinds} | ${one.statblocks} | ${scoreCells(totals.rules)} | ${scoreCells(one)} | ${firstMedian}, ${Math.max(...(totals.actions.doubt[0] ?? [0]))} |`,
      '',
      '| Order | examples | fields | whole | wrong, no doubt | actions per kind (median, total) |',
      '|---|---|---|---|---|---|',
      ...ORDERS.flatMap((order) => totals.steps[order].map((score, at) => `| ${order} | ${at + 1} | ${scoreCells(score)} | ${median(totals.actions[order][at] ?? [])}, ${(totals.actions[order][at] ?? []).reduce((sum, each) => sum + each, 0)} |`)),
      '',
      `First examples that read back as confirmed once taught: ${totals.readBack}/${totals.kinds} kinds`,
      `One wrong pick in the first example of ${totals.noise.kinds} kinds: fields ${pct(totals.noise.clean.right, totals.noise.clean.fields)} clean → ${pct(totals.noise.noisy.right, totals.noise.noisy.fields)} with it → ${pct(totals.noise.noisyThenRight.right, totals.noise.noisyThenRight.fields)} after a right second example; wrong without a doubt ${pct(totals.noise.clean.wrongNoDoubt, totals.noise.clean.fields)} → ${pct(totals.noise.noisy.wrongNoDoubt, totals.noise.noisy.fields)}`,
      `  it changed the rest in ${totals.noise.harmful} kinds: the example stopped reading as confirmed at once in ${totals.noise.brokenAtOnce}, after the next example in ${totals.noise.brokenNext}, its changed values carried a doubt in ${totals.noise.doubted}, unnoticed in ${totals.noise.harmful - totals.noise.brokenAtOnce - totals.noise.brokenNext - totals.noise.doubted}`,
      '',
      verdict('fields right after one example per kind', share(one) >= 0.97, pct(one.right, one.fields), '≥ 97 %'),
      verdict('wrong without a doubt', one.wrongNoDoubt / Math.max(1, one.fields) <= 0.005, pct(one.wrongNoDoubt, one.fields), '≤ 0.5 %'),
      verdict('median actions per kind', firstMedian <= 8, String(firstMedian), '≤ 8'),
      verdict('doubt order beats book order on the second example', share(second('doubt')) > share(second('book')), `${pct(second('doubt').right, second('doubt').fields)} vs ${pct(second('book').right, second('book').fields)} (random ${pct(second('random').right, second('random').fields)})`, 'more fields right'),
    ].join('\n'));
  });

  it.each(books.map((book) => [book.id, book] as const))('%s', async (id, book) => {
    const harness = harnessBook(id);
    const golden = loadGolden(book);
    if (!harness || !golden) return;
    const lines = lineStream(await readCorpusBook(book.path, harness));
    const detection = detectRecords(lines);
    const facts = factsFromDetection(lines, detection);
    const left = BUILT_IN_PROFILES.filter((profile) => !matchProfile(profile, facts).matched);
    expect(matchProfiles(left, facts).best, `${id}: a profile still knows it`).toBeNull();
    const reading = rulesReading(lines, templates, detection);
    const matched = matchGolden(golden.statblocks, detection.records);
    const choice = templateChoice(matched, harness, reading.reader);
    const run = teachRun({ lines, reading, matched, choice, seed: id });
    const one = run.steps.doubt[0] ?? emptyTeachScore();
    const firstActions = run.actions.doubt[0] ?? [];
    const hash = hashes.get(id) ?? id;
    const misses = [...run.misses].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([key, count]) => `${key} ${count}`).join(', ');
    if (!harness.repeats) {
      add(run);
      rows.push(`| ${hash} | ${run.kinds} | ${one.statblocks} | ${scoreCells(run.rules)} | ${scoreCells(one)} | ${median(firstActions)}, ${Math.max(0, ...firstActions)} |`);
    }
    console.log(`${hash}${harness.repeats ? ' (repeats another book, not in the totals)' : ''}: ${BUILT_IN_PROFILES.length - left.length} profiles hidden, ${run.kinds} kinds, rules alone ${scoreCells(run.rules)}; after 1/2/3 examples ${ORDERS.map((order) => `${order} ${run.steps[order].map((score) => pct(score.right, score.fields)).join(' / ')}`).join('; ')}; first actions ${JSON.stringify(firstActions)}; wrong most: ${misses}`);
    console.log(`  reached: ${JSON.stringify({ [hash]: { fieldShare: Math.floor((10_000 * one.right) / Math.max(1, one.fields)) / 10_000, whole: one.whole, wrongNoDoubt: one.wrongNoDoubt, actionsMedian: median(firstActions) } })}`);
    const bar = reached[hash];
    expect(bar, `${hash}: text-lab/reached.teach.json names no numbers for it`).toBeDefined();
    if (!bar) return;
    expect(one.right / Math.max(1, one.fields)).toBeGreaterThanOrEqual(bar.fieldShare);
    expect(one.whole).toBeGreaterThanOrEqual(bar.whole);
    expect(one.wrongNoDoubt).toBeLessThanOrEqual(bar.wrongNoDoubt);
    expect(median(firstActions)).toBeLessThanOrEqual(bar.actionsMedian);
  }, 3_600_000);
});
