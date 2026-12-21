import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { templatesFrom, type TemplateFile } from '../../src/atlas/vaultTemplates';
import type { FitTemplate } from '../../src/scanJob/templateFit';
import { keyOf } from '../scan/goldenScore';
import { FIVE_E_TEMPLATE_ID } from '../../src/scanJob/fiveEValues';
import { corpusDir, type Golden, type HarnessBook } from './corpusBooks';
import { asNote } from './scanReading';
import { sameValue } from './sameValue';
import { loadTemplate } from './scoreFields';

/**
 * The books with a text layer the text reader is held to: what each reached
 * (`text-lab/reached.json` in the corpus folder, by the start of the book's hash) and how its
 * statblocks score against the book's truth, where the corpus has one. Nothing of a book is
 * committed: names and values a book prints stay in the corpus folder.
 */

/** A value the reading of a book must keep giving a statblock: its name as read, the key, the value. */
export interface Anchor {
  readonly statblock: string;
  readonly key: string;
  readonly value: unknown;
}

/** What the text reader's outcome for a book reached. */
export interface TextReached {
  /** Which reader read the book: the text reader, or the scan reader it hands a book no layout fits. */
  readonly reader: 'text' | 'scan';
  readonly read: number;
  /** Statblocks without a doubt. */
  readonly unflagged: number;
  /** The share of the statblocks' values with a place on their page. */
  readonly placed?: number;
  /** How many statblocks name each template (`ReadStatblock.templateId`); `book` counts those keyed for the book's. */
  readonly templates: Readonly<Record<string, number>>;
  /** Against the book's truth, where the corpus has one; `unseen` is the most values read wrong in statblocks without a doubt. */
  readonly truth?: { readonly matched: number; readonly fieldShare: number; readonly unseen: number };
  readonly anchors: readonly Anchor[];
}

const REACHED_FILE = path.join(corpusDir(), 'text-lab', 'reached.json');

export function textReached(book: string): TextReached | undefined {
  const all = existsSync(REACHED_FILE) ? JSON.parse(readFileSync(REACHED_FILE, 'utf8')) as Record<string, TextReached> : {};
  return all[book];
}

/** The built-in templates and the `.atlastemplate` files of the folders, as a vault holding them offers them. */
export function folderTemplates(...folders: readonly string[]): FitTemplate[] {
  const files = folders.flatMap((folder): TemplateFile[] => (existsSync(folder)
    ? readdirSync(folder).filter((file) => file.endsWith('.atlastemplate')).map((file) => ({ path: file, name: path.basename(file, '.atlastemplate'), text: readFileSync(path.join(folder, file), 'utf8') }))
    : []));
  return templatesFrom(files);
}

export interface TextScore {
  readonly truths: number;
  readonly matched: number;
  readonly fields: number;
  readonly right: number;
  /** Per key: how many were wrong, of how many. */
  readonly wrong: Readonly<Record<string, string>>;
  /** The values read wrong in statblocks without a doubt, which reach a note unchecked: `name key`. */
  readonly unseen: readonly string[];
}

/**
 * The statblocks against the truth: each truth's statblock matched to one read on its page under its
 * name, and every value the truth gives it compared as the corpus compares values (`sameValue`), by
 * the type the template of its kind gives the key (`harness.json`). A truth of the 5E template is
 * shaped as that template's notes hold it, from the template's rules (`asNote`), as the reader is.
 */
export function scoreText(statblocks: readonly ReadStatblock[], golden: Golden, harness: HarnessBook): TextScore {
  const used = new Set<ReadStatblock>();
  const tally = new Map<string, { right: number; all: number }>();
  const unseen: string[] = [];
  let matched = 0;
  for (const truth of golden.statblocks) {
    const read = statblocks.find((statblock) => !used.has(statblock) && statblock.page === truth.page && keyOf(statblock.fields.name) === keyOf(truth.name));
    if (!read) continue;
    used.add(read);
    matched++;
    const templateId = harness.templates[truth.variant];
    const fields = templateId ? loadTemplate(templateId)?.fields : undefined;
    for (const [key, value] of Object.entries(templateId === FIVE_E_TEMPLATE_ID ? asNote(truth.fields) : truth.fields)) {
      const field = fields?.find((each) => each.key === key);
      if (!field || key === 'image' || value === null || value === '' || (Array.isArray(value) && value.length === 0)) continue;
      const right = sameValue(value, read.fields[key], field.type, key);
      const entry = tally.get(key) ?? { right: 0, all: 0 };
      tally.set(key, { right: entry.right + (right ? 1 : 0), all: entry.all + 1 });
      if (!right && read.doubts.length === 0) unseen.push(`${truth.name} ${key}`);
    }
  }
  const counts = [...tally.values()];
  const wrong = Object.fromEntries([...tally].filter(([, { right, all }]) => right < all).map(([key, { right, all }]) => [key, `${all - right}/${all}`]));
  return { truths: golden.statblocks.length, matched, fields: counts.reduce((sum, each) => sum + each.all, 0), right: counts.reduce((sum, each) => sum + each.right, 0), wrong, unseen };
}

/** How many statblocks name each template; `book` counts those keyed for the book's. */
export function templateCounts(statblocks: readonly ReadStatblock[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const statblock of statblocks) counts[statblock.templateId ?? 'book'] = (counts[statblock.templateId ?? 'book'] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

/** The anchors a reading no longer gives as they were: each with what it gives now. */
export function movedAnchors(statblocks: readonly ReadStatblock[], anchors: readonly Anchor[]): string[] {
  return anchors.flatMap((anchor) => {
    const read = statblocks.find((statblock) => statblock.fields.name === anchor.statblock);
    const now = read?.fields[anchor.key];
    return JSON.stringify(now) === JSON.stringify(anchor.value) ? [] : [`${anchor.statblock} ${anchor.key}: ${JSON.stringify(now)}`];
  });
}
