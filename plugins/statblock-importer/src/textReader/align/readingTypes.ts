import type { SpanId } from '../../pipeline/analysisTypes';

/**
 * What a record says before any template is applied (§6.5–6.6): its slot lines, its label pairs,
 * its entries and its free text, each with the spans it came from. Book-agnostic and
 * template-agnostic; the book mapping turns it into field values.
 */

export interface LabelPair {
  /** The label in normalised form ("motives tactics"). */
  readonly label: string;
  /** The label as printed ("Motives & Tactics"). */
  readonly printed: string;
  readonly value: string;
  readonly spans: readonly SpanId[];
  /** Index of the pair among the record's pairs. */
  readonly ordinal: number;
  /** A styled label of the book's label ink seen in this record only (a weapon's name). */
  readonly rare: boolean;
  /** Read as a word beside a number ("12 HP"), not as a styled label. */
  readonly beside: boolean;
}

export interface SlotLine {
  /** Tone of the line's first span (`toneOf`: family, colour and weight, not size). */
  readonly look: string;
  /** How many slot lines of this look came before it in the record. */
  readonly nth: number;
  /** Index among all slot lines of the record. */
  readonly place: number;
  readonly text: string;
  readonly italic: boolean;
  readonly spans: readonly SpanId[];
  /** How the line's end hyphen joins the next line (`BookLine.endHyphen`). */
  readonly endHyphen: 'keep' | 'join' | 'unsure' | null;
  /** The line is a row of chips (PF2e traits): its items. */
  readonly chips?: readonly string[];
}

export interface EntryRead {
  /** The section head it sits under, normalised, or `null` before any head. */
  readonly head: string | null;
  readonly name: string;
  readonly desc: string;
  /** The ink of its name, as `entryLook`. */
  readonly nameLook: string;
  readonly spans: readonly SpanId[];
  /** The mark that ends its name in print ("." or ":"), where the reading saw one. */
  readonly stop?: '.' | ':';
}

export interface FreeText {
  readonly text: string;
  readonly bullet: boolean;
  readonly look: string;
  readonly italic: boolean;
  readonly spans: readonly SpanId[];
}

/** Numbers on a score label's row, left to right ("Str 10 +0 +0"), and the column headers above them. */
export interface ScoreCells {
  readonly label: string;
  readonly numbers: readonly number[];
  readonly spans: readonly SpanId[];
}

export interface RecordReading {
  readonly record: string;
  readonly name: string;
  readonly nameSpans: readonly SpanId[];
  /** Text on the name lines in another look ("CREATURE 3"). */
  readonly nameRest: string;
  /** The count printed before the name ("d4 hired blades"), where the kind prints one (`splitNamePrefixes`). */
  readonly nameCount?: string;
  readonly slots: readonly SlotLine[];
  readonly pairs: readonly LabelPair[];
  readonly entries: readonly EntryRead[];
  readonly free: readonly FreeText[];
  /** Section heads in order, normalised. */
  readonly heads: readonly string[];
  readonly cells: readonly ScoreCells[];
  /** Score column headers seen in the record ("mod", "save"), left to right. */
  readonly columns: readonly string[];
  /** A table row: its title as a slot and its cells as pairs. */
  readonly tableTitle?: string;
}

/** Book-level facts the reading of every record of a variant shares. */
export interface ReadingRules {
  /** Recurring labels of the variant, normalised. */
  readonly labels: ReadonlySet<string>;
  /** Words beside numbers that act as labels. */
  readonly beside: ReadonlySet<string>;
  readonly side: 'before' | 'after';
  /** Inks (font and colour) of the book's labels. */
  readonly labelInks: ReadonlySet<string>;
  /** Ink of the entry names, when the book has an entry style. */
  readonly entryLook: string | null;
  /** Words of score slots ("str", "dex"), which are labels in score rows. */
  readonly scoreLabels: ReadonlySet<string>;
  /**
   * Labels only a shipped layout's field order names (`LabelRule.fieldOrder`), not in `labels`: a run of one in label ink
   * ends the value before it, unless it ends in a full stop.
   */
  readonly orderLabels?: ReadonlySet<string>;
}
