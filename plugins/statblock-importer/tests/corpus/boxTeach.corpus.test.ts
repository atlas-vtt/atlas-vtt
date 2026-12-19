import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { lineStream } from '../../src/detect/bookPages';
import { LEARNERS, learnerOf } from './boxLearners';
import { CURVE, runPolicy, type PolicyRun } from './boxRun';
import { fieldsAuc, report, separated, type BookBoxRun } from './boxReport';
import { emptyBoxScore, fieldShare } from './boxScore';
import { boxSetup } from './boxSetup';
import { truthCheck } from './boxTruth';
import { POLICIES, type Policy } from './boxUser';
import { corpusBooks, corpusDir, folderBooks, harnessBook, loadGolden } from './corpusBooks';
import { readCorpusBook } from './readCorpusBook';
import { folderTemplates } from './textReading';

/**
 * Whether boxing whole statblocks teaches the importer a Book no profile knows. Each text Book of
 * the corpus with a truth (the PDFs of `ATLAS_TEXT_PDFS`, matched to the listing by hash, else the
 * listing's books found on this machine) is taught with every profile that knows it hidden: the
 * user boxes statblocks of the truth (`goldenBoxes`) and answers suggestions (`boxUser`), the
 * learner learns again after each action, and what it found and read is scored (`boxScore`). The
 * learner under test runs beside an oracle and a null learner, which it must lie between. Each Book
 * is held to what the learner reached (`text-lab/reached.box.json`, by the start of its hash).
 * `ATLAS_BOX_REPORT=<file>` writes the printout to a file, `ATLAS_BOX_WRITE_BARS=1` writes this run's
 * numbers as the bars.
 */

/** The learner under test, policy suggest. */
interface BoxReached {
  /** The headline: fields right of all statblocks, junk charged, mean over the first `CURVE` actions. */
  readonly fieldsAuc: number;
  /**
   * After `CURVE` actions: statblocks found, fields right (junk charged), candidates that are statblocks, and at most this
   * share of the found statblocks' fields wrong without a doubt: a share, so finding more statblocks is not read as worse.
   */
  readonly recall8: number;
  readonly fields8: number;
  readonly precision8: number;
  readonly wrongNoDoubtShare8: number;
}

const REACHED_FILE = path.join(corpusDir(), 'text-lab', 'reached.box.json');
const reached = (existsSync(REACHED_FILE) ? JSON.parse(readFileSync(REACHED_FILE, 'utf8')) : {}) as Record<string, BoxReached>;
const listing = path.join(corpusDir(), 'corpus.json');
const hashes = new Map(((existsSync(listing) ? JSON.parse(readFileSync(listing, 'utf8')) : { books: [] }) as { books: { id: string; sha256?: string }[] }).books.map((book) => [book.id, book.sha256?.slice(0, 8) ?? book.id]));
const templates = folderTemplates(path.join(corpusDir(), 'templates')).map((template) => ({ json: template.raw }));
const only = (process.env.ASI_BOOKS ?? '').split(',').filter(Boolean);
const PDFS = process.env.ATLAS_TEXT_PDFS ?? '';
const books = (PDFS ? folderBooks(PDFS) : corpusBooks()).filter((book) => book.golden && Object.keys(harnessBook(book.id)?.templates ?? {}).length > 0 && (!only.length || only.includes(book.id)));

const results: BookBoxRun[] = [];
const bars: Record<string, BoxReached> = {};
const floor = (value: number): number => Math.floor(value * 10_000) / 10_000;

function reachedOf(run: PolicyRun): BoxReached {
  const last = run.steps[CURVE - 1] ?? emptyBoxScore();
  return {
    fieldsAuc: floor(fieldsAuc(run.steps)),
    recall8: floor(last.goldens ? last.found / last.goldens : 0),
    fields8: floor(fieldShare(last)),
    precision8: floor(last.candidates ? last.right / last.candidates : 0),
    wrongNoDoubtShare8: Math.ceil((last.foundFields ? last.wrongNoDoubt / last.foundFields : 0) * 10_000) / 10_000,
  };
}

describe.skipIf(books.length === 0)('teaching a Book by boxing whole statblocks', () => {
  afterAll(() => {
    if (!results.length) return;
    const text = report([...results].sort((a, b) => a.hash.localeCompare(b.hash)));
    console.log(text);
    if (process.env.ATLAS_BOX_REPORT) writeFileSync(process.env.ATLAS_BOX_REPORT, `${text}\n`);
    if (process.env.ATLAS_BOX_WRITE_BARS === '1') writeFileSync(REACHED_FILE, `${JSON.stringify(Object.fromEntries(Object.entries(bars).sort()), null, 2)}\n`);
  });

  it('keeps the learner from the shipped profiles, the truth and the disk', () => {
    const folder = path.join(__dirname, '../../src/textReader/teach/boxes');
    const leaking = readdirSync(folder).filter((file) => /profiles\/builtIn|tests\/|from 'node:/.test(readFileSync(path.join(folder, file), 'utf8')));
    expect(leaking).toEqual([]);
  });

  it.each(books.map((book) => [book.id, book] as const))('%s', async (id, book) => {
    const harness = harnessBook(id);
    const golden = loadGolden(book);
    if (!harness || !golden || harness.repeats) return;
    const pages = await readCorpusBook(book.path, harness);
    const setup = boxSetup(lineStream(pages), pages.length, golden.statblocks, harness, templates);
    const hash = hashes.get(id) ?? id;
    const runs: BookBoxRun['runs'] = {};
    for (const name of LEARNERS) {
      const learner = learnerOf(name, setup.known);
      if (learner) runs[name] = Object.fromEntries(POLICIES.map((policy) => [policy, runPolicy(setup, learner, policy, hash)])) as Record<Policy, PolicyRun>;
    }
    results.push({ hash, truth: truthCheck(setup), runs });
    const errors = LEARNERS.flatMap((name) => POLICIES.flatMap((policy) => runs[name]?.[policy].errors ?? []));
    expect(errors, `${hash}: the learners broke their contract`).toEqual([]);
    expect(setup.known, `${hash}: no hidden profile knows it, so the oracle cannot run`).not.toBeNull();
    const suggest = runs.learner?.suggest;
    if (!suggest) return;
    const mine = reachedOf(suggest);
    bars[hash] = mine;
    console.log(`${hash}: ${setup.hidden} profiles hidden; reached: ${JSON.stringify({ [hash]: mine })}`);
    if (process.env.ATLAS_BOX_WRITE_BARS === '1') return;
    const bar = reached[hash];
    expect(bar, `${hash}: text-lab/reached.box.json names no numbers for it`).toBeDefined();
    if (!bar) return;
    expect(mine.fieldsAuc).toBeGreaterThanOrEqual(bar.fieldsAuc);
    expect(mine.recall8).toBeGreaterThanOrEqual(bar.recall8);
    expect(mine.fields8).toBeGreaterThanOrEqual(bar.fields8);
    expect(mine.precision8).toBeGreaterThanOrEqual(bar.precision8);
    expect(mine.wrongNoDoubtShare8).toBeLessThanOrEqual(bar.wrongNoDoubtShare8);
  }, 3_600_000);

  it.skipIf(only.length > 0)('tells the oracle, the learner and the null learner apart', () => {
    expect(separated(results)).toBe(true);
  });
});
