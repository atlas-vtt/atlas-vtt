import type { Rect } from '../geometry/rect';
import type { PageAnalysis, SpanId } from '../pipeline/analysisTypes';

/** What detection reads and what it finds (§6.3, as replaced by spikes-reading §2). Plain data. */

/** One page as detection needs it: the analysis and the boxes of the illustrations on it. */
export interface BookPage {
  readonly analysis: PageAnalysis;
  /** Images that may carry captions: not backgrounds, not slivers. */
  readonly art: readonly Rect[];
}

/** A span of a line as detection sees it: small caps joined, symbol-font text marked. */
export interface LineSpan {
  readonly id: SpanId;
  /** The raw spans it was read from, in order: its own (`id`), then those the line joined to it (small capitals). */
  readonly raw: readonly SpanId[];
  readonly text: string;
  readonly bbox: Rect;
  /** Font, size bucket and colour, without bold/italic/caps flags (`lookOf`). */
  readonly look: string;
  /** The face (`family~advance`) alone. */
  readonly face: string;
  readonly size: number;
  readonly color: number;
  readonly bold: boolean;
  readonly italic: boolean;
  /** Text in a symbol or dingbat font: a bullet mark, never text. */
  readonly symbol: boolean;
}

/** A line of the book in reading order (pages, then regions, then lines). */
export interface BookLine {
  /** Index in the book's line stream. */
  readonly index: number;
  readonly id: string;
  readonly page: number;
  readonly region: number;
  readonly column: number;
  readonly container: number | null;
  readonly block: number;
  readonly bbox: Rect;
  /** The box of the region (column segment) the line lies in. */
  readonly regionBox: Rect;
  /** Text without symbol-font marks and control codes, whitespace collapsed. */
  readonly text: string;
  readonly spans: readonly LineSpan[];
  /** The look of the first visible, non-symbol span. */
  readonly look: string;
  /** Size of the longest span. */
  readonly size: number;
  /** Opens with a bullet mark (symbol font or a bullet character). */
  readonly bullet: boolean;
  /** Set on an illustration: a caption, never a value. */
  readonly onArt: boolean;
  /** Which of two text columns inside its region the line was cut into (cards set in two columns); unset elsewhere. */
  readonly cardColumn?: 'left' | 'right';
  /** Its hyphen joins the next line's first word (`join`), stays (`keep`) or is unknown. */
  readonly endHyphen: 'keep' | 'join' | 'unsure' | null;
}

export type RecordShape = 'block' | 'table-row';

/** One detected statblock (§5.4). */
export interface StatRecord {
  /** The first span of the name: stable for one sha256 + PIPELINE_VERSION. */
  readonly id: string;
  /** `${variant}:${normalised name}:${n}`, stable across versions. */
  readonly key: string;
  readonly name: string;
  readonly nameSpan: SpanId;
  readonly pages: readonly number[];
  readonly anchor: { readonly page: number; readonly bbox: Rect };
  readonly frame?: Rect;
  readonly group?: string;
  readonly variant: string;
  readonly shape: RecordShape;
  /** Line indices of the name (a wrapped name has several). */
  readonly nameLines: readonly number[];
  /** Line indices of the body, in reading order, the name excluded. */
  readonly lines: readonly number[];
  /** Table rows: the cells of the row and the header's labels, left to right. */
  readonly row?: TableRow;
  readonly detection: { readonly score: number; readonly reasons: readonly string[] };
}

export interface TableCell {
  readonly text: string;
  readonly x0: number;
  readonly x1: number;
  readonly spans: readonly SpanId[];
}

export interface TableRow {
  readonly title: string;
  readonly header: readonly TableCell[];
  readonly cells: readonly TableCell[];
}

/** A kind of record in the book: same start style and shared labels. */
export interface Variant {
  readonly id: string;
  readonly shape: RecordShape;
  /** The look of its name lines. */
  readonly start: string;
  /** Labels in at least half of its records, by normalised label. */
  readonly signature: readonly string[];
  readonly records: number;
  /** Offered as statblocks (else listed as other repeating blocks, unselected). */
  readonly statblock: boolean;
  readonly reasons: readonly string[];
}

export interface Detection {
  readonly records: readonly StatRecord[];
  /** Records of variants that are not statblocks, and look-alikes of statblock variants. */
  readonly others: readonly StatRecord[];
  readonly variants: readonly Variant[];
  /** Book-level label facts the alignment reads. */
  readonly labels: BookLabels;
  /** The start-style vote: every look that got votes, and those that start records. */
  readonly starts: { readonly votes: readonly { readonly look: string; readonly votes: number; readonly precision: number }[]; readonly ranked: readonly string[]; readonly promoted: readonly string[] };
}

/** Labels that recur in the book (spikes-reading §2, rule 4). */
export interface BookLabels {
  /** Styled or colon labels, by normalised text. */
  readonly lead: readonly string[];
  /** Words beside numbers that act as labels ("HP", "STR"). */
  readonly beside: readonly string[];
  /** Where a beside-number label's value sits: `before` (Cairn "6 HP"), `after` ("AC 13"). */
  readonly side: 'before' | 'after';
  /** The looks that hold ≥ 90 % of recurring label runs. */
  readonly styles: readonly string[];
}
