import type { FieldValue } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { readSchema, type SchemaRead } from '../../../src/bookSchema/bookSchema';
import { bookTemplates } from '../../../src/bookSchema/bookTemplates';
import type { SchemaBlock, TokenValues } from '../../../src/bookSchema/schemaTypes';
import type { BoxPart } from '../../../src/textReader/teach/boxes/boxTypes';
import { BLOCK_CONTROLS, WRITTEN_CONTROLS } from './controls';
import { inventedIn, judge, type Judged } from './judge';
import { printedLines, targetsOf, type KeptBook, type KeptFrame, type ScoredBook, type Target } from './keptBooks';
import { lossOf, tight } from './measure';
import { CHECKED_ROLES, ROLE_KEYS, tokenVerdict, type TokenRead, type TokenVerdict } from './tokenTruth';
import { cellsOf, sheetWords, type WrittenStatblock } from './written';

/** What a reader writes for the statblocks of a book, and how much of it is right. */

export interface Written { readonly statblock: WrittenStatblock; readonly tokens: TokenRead }
export interface Frame { readonly parts: readonly BoxPart[] }

export interface BookScore {
  hash: string;
  /** Values of the truth (a list or a table of scores is one), and those right in every member. */
  keys: number;
  keysRight: number;
  /** Single values, and of them the right, the silently wrong and the right but doubted. */
  atoms: number;
  right: number;
  silent: number;
  falseDoubts: number;
  /** Cells the note holds, those doubted, and those that say what is not printed (undoubted ones are silent too). */
  cells: number;
  doubted: number;
  invented: number;
  /** Single values that hold a digit, or a sign, and those right. */
  digits: number;
  digitsRight: number;
  signs: number;
  signsRight: number;
  printed: number;
  lost: number;
  twice: number;
  neighbours: number;
  kept: number;
  /** Values whose key is the one most statblocks hold it under. */
  sameKey: number;
  tokens: Record<string, Record<TokenVerdict, number>>;
  ms: number;
  notes: string[];
}

function emptyScore(hash: string): BookScore {
  const tokens = Object.fromEntries(CHECKED_ROLES.map((role) => [role, { right: 0, empty: 0, silent: 0, doubted: 0, none: 0 }]));
  return { hash, keys: 0, keysRight: 0, atoms: 0, right: 0, silent: 0, falseDoubts: 0, cells: 0, doubted: 0, invented: 0, digits: 0, digitsRight: 0, signs: 0, signsRight: 0, printed: 0, lost: 0, twice: 0, neighbours: 0, kept: 0, sameKey: 0, tokens, ms: 0, notes: [] };
}

export function addScore(into: BookScore, from: BookScore): BookScore {
  for (const [key, value] of Object.entries(from)) if (typeof value === 'number') (into as unknown as Record<string, number>)[key] = ((into as unknown as Record<string, number>)[key] ?? 0) + value;
  for (const [role, verdicts] of Object.entries(from.tokens)) for (const [verdict, count] of Object.entries(verdicts)) {
    const own = into.tokens[role];
    if (own) own[verdict as TokenVerdict] += count;
  }
  return into;
}

export const totalOf = (scores: readonly BookScore[]): BookScore => scores.reduce(addScore, emptyScore('all'));

/** Values right, every invented cell charged as one more value wrong. */
export const shareRight = (score: BookScore): number => score.keysRight / Math.max(1, score.keys + score.invented);

/** The words a label says a role with, for readers that name no roles of their own. */
const ROLE_WORDS: Readonly<Record<(typeof CHECKED_ROLES)[number], RegExp>> = {
  'hit-points': /^(hp|hit points?|hits?( total)?|health|life|total hit points|sdp)$/,
  armour: /^(ac|armou?r( (class|points))?( head body)?|defen[cs]e( class)?|ap)$/,
  initiative: /^(init(iative)?( bonus)?)$/,
};

function tokensByWords(statblocks: readonly WrittenStatblock[]): TokenRead[] {
  const reads = statblocks.map((): TokenRead => ({}));
  const fields = [...new Map(statblocks.flatMap((each) => each.template.fields).map((field) => [field.key, field])).values()];
  for (const role of CHECKED_ROLES) {
    const holding = fields.filter((field) => ROLE_WORDS[role].test(field.label.toLowerCase().replace(/[^a-z]+/g, ' ').trim()));
    const count = (key: string): number => statblocks.filter((each) => each.fields[key] !== undefined).length;
    const [field] = holding.sort((a, b) => count(b.key) - count(a.key));
    if (field) statblocks.forEach(({ fields, doubts }, at) => {
      const value = fields[field.key];
      const read = reads[at];
      if (read && (typeof value === 'string' || typeof value === 'number')) read[role] = { value: String(value), doubted: doubts.includes(field.key) };
    });
  }
  return reads;
}

/** A control reads no tokens of its own (`own` null): they come from its fields' labels. */
function fromBlocks(blocks: readonly SchemaBlock[], own: readonly TokenValues[] | null, spoil = (written: WrittenStatblock): WrittenStatblock => written): Written[] {
  const { templates, statblocks } = bookTemplates('Book', blocks, {}, () => Math.random());
  const written = statblocks.flatMap(({ fields, doubts, template }): WrittenStatblock[] => {
    const own = templates[template];
    return own ? [spoil({ template: own, fields, doubts: doubts.map((doubt) => doubt.path) })] : [];
  });
  const tokens = own?.map((each): TokenRead => Object.fromEntries(Object.entries(each).map(([role, token]) => [role, { value: token.value, doubted: token.doubt !== null }]))) ?? tokensByWords(written);
  return written.map((statblock, at) => ({ statblock, tokens: tokens[at] ?? {} }));
}

export const fromRead = ({ blocks, tokens }: SchemaRead): Written[] => fromBlocks(blocks, tokens);

function fromToday(book: KeptBook, frames: readonly KeptFrame[]): Written[] {
  if (!book.template) return [];
  const template = { ...book.template, fields: book.template.fields.map((field) => ({ ...field, label: field.key })) };
  return frames.map((frame): Written => {
    const tokens = Object.fromEntries(CHECKED_ROLES.flatMap((role) => {
      const key = ROLE_KEYS[role].find((each) => frame.fields[each] !== undefined && frame.fields[each] !== null);
      return key === undefined ? [] : [[role, { value: String(frame.fields[key]), doubted: frame.doubts.includes(key) }]];
    }));
    return { statblock: { template, fields: frame.fields as Record<string, FieldValue>, doubts: frame.doubts }, tokens };
  });
}

/** What a reader writes into the frames given: `schema`, `single` (each statblock alone), `today`, or a control. */
export function writtenBy(reader: string, book: ScoredBook, frames: readonly Frame[]): Written[] {
  if (reader === 'today') return fromToday(book as KeptBook, frames as readonly KeptFrame[]);
  const control = BLOCK_CONTROLS[reader];
  if (control) return fromBlocks(frames.map((frame) => control(printedLines(book.raw, frame.parts))), null);
  if (reader === 'single') return frames.flatMap((frame) => fromRead(readSchema(book.lines, [frame], book.glyphs)));
  const read = readSchema(book.lines, frames, book.glyphs);
  const spoil = WRITTEN_CONTROLS[reader];
  return spoil ? fromBlocks(read.blocks, null, spoil) : fromRead(read);
}

function countAtoms(score: BookScore, results: readonly Judged[]): void {
  for (const { atom, verdict, silent, falseDoubt } of results) {
    const right = verdict === 'right';
    const digits = atom.values.length > 0 && atom.values.every((value) => /\d/.test(value));
    const signs = atom.values.length > 0 && atom.values.every((value) => /[+\u2212\u2013-]\s?\d/.test(value));
    score.atoms++;
    if (right) score.right++;
    if (silent) score.silent++;
    if (falseDoubt) score.falseDoubts++;
    if (digits) score.digits++;
    if (digits && right) score.digitsRight++;
    if (signs) score.signs++;
    if (signs && right) score.signsRight++;
  }
}

function noteWrong(score: BookScore, truth: Target, results: readonly Judged[]): void {
  for (const { atom, verdict, silent, shown, falseDoubt } of results) {
    if (verdict === 'right' && !falseDoubt) continue;
    const want = `${atom.own ? `${atom.own}: ` : ''}${atom.values[0] ?? atom.brief?.first ?? ''}`.slice(0, 100);
    score.notes.push([score.hash, truth.id, atom.key, falseDoubt ? 'DOUBTED' : silent ? 'SILENT' : verdict, want, shown.slice(0, 140)].join('\t'));
  }
}

/** Today's reader names a value by its template's key, so its label is right by definition where the key is. */
export const todaysTargets = (book: KeptBook): ReturnType<typeof targetsOf> => targetsOf(book.truths, book.template, Object.fromEntries(Object.keys(book.labels).map((key) => [key, [key]])));

/** `written[at]` answers `targets[at]`; one with none has every value wrong. */
export function scoreBook(book: ScoredBook, frames: readonly (Frame | undefined)[], written: readonly (Written | undefined)[], targets = book.targets): BookScore {
  const score = emptyScore(book.hash);
  const keysOfTruth = new Map<string, Map<string, number>>();
  targets.forEach((truth, at) => {
    const own = written[at];
    const cells = own ? cellsOf(own.statblock) : [];
    const results = judge(truth.atoms, cells);
    countAtoms(score, results);
    noteWrong(score, truth, results);
    const byKey = Map.groupBy(results, (result) => result.atom.key.split('.')[0] ?? '');
    for (const [key, all] of byKey) {
      score.keys++;
      if (!all.every((result) => result.verdict === 'right')) continue;
      score.keysRight++;
      const seen = keysOfTruth.get(key) ?? new Map<string, number>();
      const held = all[0]?.key ?? '';
      keysOfTruth.set(key, seen.set(held, (seen.get(held) ?? 0) + 1));
    }
    for (const role of CHECKED_ROLES) {
      const verdict = tokenVerdict(role, truth.tokens, own?.tokens ?? {});
      const counts = score.tokens[role];
      if (counts) counts[verdict]++;
      if (verdict !== 'right' && verdict !== 'none') score.notes.push([book.hash, truth.id, `TOKEN ${role}`, verdict, truth.tokens[role]?.[0] ?? '', own?.tokens[role]?.value ?? ''].join('\t'));
    }
    score.cells += cells.length;
    score.doubted += cells.filter((cell) => cell.doubted).length;
    const frame = frames[at];
    const lines = frame && own ? printedLines(book.raw, frame.parts) : [];
    if (lines.length === 0) return;
    const invented = inventedIn(cells, printedLines(book.raw, [...(frame?.parts ?? []), ...truth.extras]));
    score.invented += invented.length;
    score.silent += invented.filter((cell) => !cell.doubted).length;
    score.notes.push(...invented.map((cell) => [book.hash, truth.id, cell.key, 'INVENTED', '', `${cell.own ?? ''} ${cell.value}`.slice(0, 140)].join('\t')));
    const squashed = tight(lines.flat().join(''));
    const around = own ? sheetWords(own.statblock).filter((word) => squashed.includes(tight(word))) : [];
    const loss = lossOf(lines, { items: [...cells, ...around.map((label) => ({ key: '', label, own: null, value: '', column: false }))].map((cell, index) => ({ kind: 'value', property: cell.key, label: `${cells[index - 1]?.key === cell.key ? '' : cell.label} ${cell.column ? '' : cell.own ?? ''}`, value: cell.value, parts: [], heading: null, doubt: null, places: [], numbers: [] })) });
    for (const key of ['printed', 'lost', 'twice', 'neighbours', 'kept'] as const) score[key] += loss[key];
  });
  score.sameKey = [...keysOfTruth.values()].reduce((sum, seen) => sum + Math.max(...seen.values()), 0);
  return score;
}

const percent = (part: number, whole: number, width = 6): string => (whole === 0 ? '-' : ((100 * part) / whole).toFixed(1)).padStart(width);

/** One line of the printed table. */
export function scoreRow(label: string, score: BookScore): string {
  const token = Object.values(score.tokens).map((each) => `${String(each.right).padStart(4)}/${each.empty}/${each.doubted}/${each.silent}`).join(' ');
  return `${label.padEnd(12)}${percent(100 * shareRight(score), 100)} ${percent(score.right, score.atoms)} |${percent(score.silent, score.atoms)} ${String(score.silent).padStart(4)} |${percent(score.falseDoubts, score.right)}${percent(score.doubted, score.cells)} | ${token.padEnd(44)} |${percent(score.lost, score.printed)}${percent(score.kept, score.neighbours)} ${String(score.invented).padStart(5)} |${percent(score.sameKey, score.keys)} |${percent(score.digitsRight, score.digits)}${percent(score.signsRight, score.signs)} ${score.ms.toFixed(0).padStart(5)}`;
}

export const SCORE_HEAD = `${''.padEnd(12)} right  atoms | silent     n | false  items | hit points   armour   initiative (ok/empty/doubt/silent) | lost%  order  inv. | same key | digits signs    ms`;
