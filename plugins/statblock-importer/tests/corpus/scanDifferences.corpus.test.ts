import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { ReadLine } from '../../src/scan/fiveE/lines';
import { textHunks, type Hunk } from '../../src/scan/fiveE/wordHunks';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { keyOf, monsterTruth, plain, scoreAgainstGolden, type FieldDifference } from '../scan/goldenScore';
import type { Golden } from './corpusBooks';
import { classTotals, differenceKey, errorsOfOurs, knownDifferences, type KnownDifference } from './knownDifferences';
import { GOLDEN, hasCaches, SCORED } from './scanCorpus';
import { boxOf, noteKnown, noteTruth, readCachedBook } from './scanReading';

/**
 * A listing of every value the scan reader gives the scored book that is not the truth's (in the
 * shapes notes hold), to be gone through by hand: our text, the truth's, and what the embedded
 * layer has on the same lines. It prints only,
 * and runs when asked for (`ATLAS_SCAN_DIFFS=1`); `ATLAS_SCAN_DIFFS_OUT=<file>` also writes the
 * listing as JSON (outside the repository: it quotes the book).
 */

const ASKED = process.env.ATLAS_SCAN_DIFFS === '1';
const OUT = process.env.ATLAS_SCAN_DIFFS_OUT ?? '';
/** `ATLAS_SCAN_DIFFS_ONLY=ours` leaves out the fields that read as the page is known to print. */
const ONLY_OURS = process.env.ATLAS_SCAN_DIFFS_ONLY === 'ours';
/** How many words are shown to either side of a stretch that differs. */
const AROUND = 4;

/** The lines a field is printed on, by the label they begin with; entries and the like are found by their words. */
const LINE_OF_FIELD: Readonly<Record<string, RegExp>> = {
  ac: /^A\s?C\b/i, initiative: /^A\s?C\b|^Init/i, hp: /^H\s?P\b/i, hit_dice: /^H\s?P\b/i, speed: /^Spe+d\b/i, cr: /^C\s?R\b|^Challenge/i,
  senses: /^Senses/i, languages: /^Languages/i, skillsaves: /^Skills/i, gear: /^Gear/i, damage_immunities: /^Immunities/i, condition_immunities: /^Immunities/i,
  damage_resistances: /^Resistances/i, damage_vulnerabilities: /^Vulnerabilities/i, stats: /^(?:STR|DEX|CON|INT|WIS|CHA)/i, saves: /^(?:STR|DEX|CON|INT|WIS|CHA)/i,
};

interface ListedLine {
  readonly ours: string;
  readonly layer: string;
}

interface ListedHunk extends Hunk {
  readonly lines: readonly ListedLine[];
  /** Whether the layer's text of those lines holds our words, and the truth's. */
  readonly layerHasOurs: boolean;
  readonly layerHasGolden: boolean;
}

interface Listed extends FieldDifference {
  readonly page: number;
  readonly flags: readonly string[];
  readonly known: KnownDifference | null;
  /** Whether it is an error of ours by the known differences. */
  readonly mine: boolean;
  readonly hunks: readonly ListedHunk[];
  readonly lines: readonly ListedLine[];
}

function text(value: unknown): string {
  return typeof value === 'string' ? String(plain(value)) : JSON.stringify(value) ?? '';
}

function listed(line: ReadLine): ListedLine {
  return { ours: line.text, layer: line.layerText };
}

function holds(haystack: string, words: readonly string[]): boolean {
  return words.length > 0 && String(plain(haystack)).includes(words.join(' '));
}

/** The lines our side of a stretch stands on: those that hold its words with the word before or after, else its first word alone. */
function linesOfHunk(hunk: Hunk, lines: readonly ReadLine[]): ReadLine[] {
  const clues = [
    [hunk.before, ...hunk.ours].filter(Boolean),
    [...hunk.ours, hunk.after].filter(Boolean),
    hunk.ours.slice(0, 1),
    [hunk.before, hunk.after].filter(Boolean),
    [hunk.before].filter(Boolean),
  ];
  for (const clue of clues) {
    const found = lines.filter((line) => holds(line.text, clue.slice(0, 2)) || holds(line.text, clue.slice(-2)));
    if (found.length && found.length <= 3) return found;
  }
  return [];
}

function listDifference(difference: FieldDifference, statblock: ReadStatblock, lines: readonly ReadLine[], known: KnownDifference | null, mine: boolean): Listed {
  const base = { ...difference, page: statblock.page, flags: statblock.doubts.map((doubt) => doubt.flag), known, mine };
  const labelled = LINE_OF_FIELD[difference.field.replace(/\+extra$/, '')];
  if (typeof difference.ours !== 'string' || typeof difference.golden !== 'string') {
    return { ...base, hunks: [], lines: labelled ? lines.filter((line) => labelled.test(line.text)).map(listed) : [] };
  }
  const hunks = textHunks(text(difference.ours), text(difference.golden)).map((hunk): ListedHunk => {
    const on = linesOfHunk(hunk, lines);
    const layer = on.map((line) => line.layerText).join(' ');
    return { ...hunk, lines: on.map(listed), layerHasOurs: holds(layer, hunk.ours), layerHasGolden: holds(layer, hunk.theirs) };
  });
  return { ...base, hunks, lines: [] };
}

function printed(item: Listed, index: number): string {
  const head = `#${index + 1}${item.mine ? '' : ' (reads as printed)'} ${item.statblock} (page ${item.page})${item.flags.length ? ` flags ${item.flags.join(',')}` : ''}: ${item.field}${item.entry ? ` «${item.entry}»` : ''} — ${item.known ? `${item.known.class}${item.known.kind ? `:${item.known.kind}` : ''}` : 'unclassified'}`;
  const out = [head];
  if (!item.hunks.length) {
    out.push(`   ours:   ${text(item.ours).slice(0, 400)}`, `   golden: ${text(item.golden).slice(0, 400)}`);
    for (const line of item.lines) out.push(`   line:   ${line.ours}`, `   layer:  ${line.layer}`);
    return out.join('\n');
  }
  const ours = text(item.ours).split(/\s+/);
  for (const hunk of item.hunks) {
    const lead = ours.slice(Math.max(0, hunk.at - AROUND), hunk.at).join(' ');
    const tail = ours.slice(hunk.at + hunk.ours.length, hunk.at + hunk.ours.length + AROUND).join(' ');
    out.push(`   ours:   …${lead} [${hunk.ours.join(' ')}] ${tail}…`, `   golden: …${lead} [${hunk.theirs.join(' ')}] ${tail}…`);
    for (const line of hunk.lines) out.push(`   line:   ${line.ours}`, `   layer:  ${line.layer}`);
    out.push(`   the layer has ${hunk.layerHasOurs ? 'our words' : hunk.layerHasGolden ? "the truth's words" : 'neither'}`);
  }
  return out.join('\n');
}

describe.skipIf(!hasCaches || !existsSync(GOLDEN) || !ASKED || SCORED === '')('the scored book against its truth, field by field', () => {
  it('lists every field that differs', async () => {
    const { statblocks } = await readCachedBook(SCORED);
    const truth = monsterTruth(JSON.parse(readFileSync(GOLDEN, 'utf8')) as Golden);
    const score = scoreAgainstGolden(statblocks, noteTruth(truth));
    const known = noteKnown(knownDifferences(SCORED), truth);
    const knownByKey = new Map((known?.differences ?? []).map((difference) => [differenceKey(difference), difference]));
    const ours = new Set(errorsOfOurs(score.differences, known, statblocks).map(differenceKey));
    const firstByName = new Map<string, ReadStatblock>();
    for (const statblock of statblocks) {
      const key = keyOf(statblock.fields.name);
      if (!firstByName.has(key)) firstByName.set(key, statblock);
    }
    const list = score.differences.flatMap((difference): Listed[] => {
      const statblock = firstByName.get(keyOf(difference.statblock));
      const key = differenceKey(difference);
      const parts = statblock ? boxOf(SCORED, statblock)?.parts : undefined;
      return statblock ? [listDifference(difference, statblock, parts ? readStatblock(parts).lines : [], knownByKey.get(key) ?? null, ours.has(key))] : [];
    });
    console.log(list.filter((item) => item.mine || !ONLY_OURS).map(printed).join('\n\n'));
    const wrong = new Set(list.filter((item) => item.mine).map((item) => item.statblock));
    console.log(`\n${list.length} fields differ in ${new Set(list.map((item) => item.statblock)).size} statblocks; ${ours.size} of them, in ${wrong.size} statblocks, are errors of ours by the known differences; by class ${JSON.stringify(classTotals(score.differences, known))}`);
    if (OUT) writeFileSync(OUT, JSON.stringify(list.map((item) => ({ ...item, key: differenceKey(item), fields: firstByName.get(keyOf(item.statblock))?.fields })), null, 1));
    expect(list.length).toBe(score.differences.length);
  });
});
