import type { BookLine } from '../../detect/detectTypes';
import type { SpanId } from '../../pipeline/analysisTypes';
import type { ReadingRules, ScoreCells } from './readingTypes';

/**
 * Score cells (spikes-reading §3 rule 6): numbers on a score label's row attach to the nearest
 * label on the book's value side, left to right, so "Str 10 +0 +0" (5E 2024 table form, each cell
 * its own MuPDF line) and "STR 12, DEX 13" read alike. Column headers ("MOD", "SAVE") on the rows
 * above are kept in order.
 */

/** Tokens whose vertical centres lie this close (points) are on one row. */
const ROW_TOLERANCE = 4;
/** Words that head score columns in printed tables. */
export const COLUMN_WORDS: ReadonlySet<string> = new Set(['mod', 'save', 'saves', 'modifier', 'score']);

/**
 * A row of a score table: it opens with a score slot and its number ("Str 21 +5 +5 Dex 9 −1 +3").
 * "DEX, 8 WIL, spear (d8)" is the wrapped end of a stat line whose number stood on the line above.
 */
export function scoreRow(text: string, rules: ReadingRules): boolean {
  const opening = /^([A-Za-z]+)\s*[+\-\u2212\u2013]?\d/.exec(text.trim());
  const first = opening?.[1]?.toLowerCase() ?? '';
  const slots = (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((word) => rules.scoreLabels.has(word)).length;
  return rules.scoreLabels.has(first) && slots >= 2;
}

/** A score table's header row ("MOD SAVE MOD SAVE"): column words only, no numbers. */
export function scoreHeader(text: string, rules: ReadingRules): boolean {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return rules.scoreLabels.size > 0 && words.length > 0 && !/\d/.test(text) && words.every((word) => COLUMN_WORDS.has(word)) ;
}

interface Token {
  /** Whether its line is a row of a score table (`scoreRow`), asked only of a word that could be a misread slot. */
  readonly row: () => boolean;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly page: number;
  readonly span: SpanId;
}

function tokens(lines: readonly BookLine[], rules: ReadingRules): Token[] {
  const out: Token[] = [];
  for (const line of lines) {
    let isRow: boolean | undefined;
    const row = (): boolean => (isRow ??= scoreRow(line.text, rules));
    for (const span of line.spans) {
      if (span.symbol) continue;
      const width = span.bbox[2] - span.bbox[0];
      for (const match of span.text.matchAll(/[A-Za-z]+|[+\-\u2212\u2013]?\d+/g)) {
        const at = (match.index ?? 0) / Math.max(1, span.text.length);
        out.push({ row, text: match[0], x: span.bbox[0] + width * at, y: (span.bbox[1] + span.bbox[3]) / 2, page: line.page, span: span.id });
      }
    }
  }
  return out;
}

/** Letters a recogniser runs onto a score slot's tag at most ("ConN", "CHAl" for a small-capital CON, CHA). */
const STRAY_LETTERS = 2;
const MIN_SLOT_LETTERS = 3;

/**
 * The score slot a word names: the slot itself, or, in a row of a score table, a word of a few
 * letters more that begins with a slot of three letters or more, as a recogniser reads a tag set in
 * small capitals. A word spelt out ("Strength"), and a word elsewhere ("Cone", "Charm"), stays a word.
 */
export function scoreSlotOf(word: string, rules: Pick<ReadingRules, 'scoreLabels'>, inScoreRow: () => boolean = () => true): string | null {
  const lower = word.toLowerCase();
  if (rules.scoreLabels.has(lower)) return lower;
  for (const slot of rules.scoreLabels) {
    if (slot.length >= MIN_SLOT_LETTERS && lower.length - slot.length <= STRAY_LETTERS && lower.startsWith(slot)) return inScoreRow() ? slot : null;
  }
  return null;
}

function toNumber(text: string): number {
  return Number(text.replace(/[\u2212\u2013]/, '-'));
}

export function scoreCells(lines: readonly BookLine[], rules: ReadingRules): { cells: ScoreCells[]; columns: string[] } {
  if (!rules.scoreLabels.size) return { cells: [], columns: [] };
  const all = tokens(lines, rules);
  // Every label word anchors numbers; only numbers whose nearest label is a score slot are score cells ("4 HP, 8 STR").
  const labels = all.filter((token) => {
    const word = token.text.toLowerCase();
    return scoreSlotOf(word, rules, token.row) !== null || rules.beside.has(word) || rules.labels.has(word);
  });
  const found = new Map<string, { numbers: { x: number; value: number }[]; spans: Set<SpanId>; x: number; y: number }>();
  for (const token of all) {
    if (!/^[+\-\u2212\u2013]?\d+$/.test(token.text)) continue;
    const row = labels.filter((label) => label.page === token.page && Math.abs(label.y - token.y) < ROW_TOLERANCE);
    const side = rules.side === 'before' ? row.filter((label) => label.x > token.x) : row.filter((label) => label.x < token.x);
    const label = side.sort((a, b) => (rules.side === 'before' ? a.x - b.x : b.x - a.x))[0];
    const slot = label ? scoreSlotOf(label.text, rules, label.row) : null;
    if (!label || slot === null) continue;
    const key = `${slot}@${Math.round(label.x)}:${Math.round(label.y)}:${label.page}`;
    const entry = found.get(key) ?? { numbers: [], spans: new Set<SpanId>([label.span]), x: label.x, y: label.y + label.page * 10_000 };
    entry.numbers.push({ x: token.x, value: toNumber(token.text) });
    entry.spans.add(token.span);
    found.set(key, entry);
  }
  const cells: ScoreCells[] = [];
  const seen = new Set<string>();
  for (const [key, entry] of [...found].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x)) {
    const label = key.slice(0, key.indexOf('@'));
    if (seen.has(label)) continue;
    seen.add(label);
    cells.push({ label, numbers: entry.numbers.sort((a, b) => a.x - b.x).map((number) => number.value), spans: [...entry.spans] });
  }
  const columns = all.filter((token) => COLUMN_WORDS.has(token.text.toLowerCase())).sort((a, b) => a.y - b.y || a.x - b.x);
  const firstRow = columns.filter((token) => Math.abs(token.y - (columns[0]?.y ?? 0)) < ROW_TOLERANCE);
  return { cells, columns: firstRow.map((token) => token.text.toLowerCase()) };
}
