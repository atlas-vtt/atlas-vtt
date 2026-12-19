import type { FieldKey } from '../../atlasModel/statblocks/model/templateTypes';
import type { RecordShape } from '../../detect/detectTypes';
import type { ValueCut } from '../fill/valueCut';

/**
 * The book mapping (§5.4): the book-level rules that turn each kind's records into values, from
 * rules alone and the reading profile that knows the layout; every record is derived from it. Where
 * a rule came from is kept, so a value's reasons can say so.
 */

/** `profile`: from a reading profile that matched the book (a shipped "known layout" or one the GM saved). */
export type RuleSource = 'rules' | 'example' | 'fix' | 'profile';

/** A label of the book and the field it fills (`null`: the template has no field for it; shown as unmapped). */
export interface LabelRule {
  readonly label: string;
  readonly printed: string;
  readonly field: FieldKey | null;
  /** How strongly the label names the field, 0–1, and why. */
  readonly score: number;
  readonly reason: string;
  readonly source: RuleSource;
  /** The value is read with this pattern (a block's display pattern, or one confirmed from an example). */
  readonly reader?: string;
  /** Only this window of the label's value is the field's (a fix showed it inside a longer value). */
  readonly cut?: ValueCut;
  /** Fields the reader captures that it fills no more (a fix said what it reads there is not theirs). */
  readonly drop?: readonly FieldKey[];
  /**
   * Taken from a shipped layout's field order in a book too short to learn it (`applyProfile`): a run in label ink of
   * it ends the value before it, but one ending in a full stop is a trait's name, and it makes no other value doubtful.
   */
  readonly fieldOrder?: true;
}

/** A label-free line at a fixed place after the name, read by look and position (§3 "Slot"). */
export interface SlotRule {
  readonly look: string;
  readonly nth: number;
  /** A pattern reading the line ("Tier {tier} {type}"), or a whole field. */
  readonly reader?: string;
  readonly field?: FieldKey;
  /** The shape (`lineShape`) of the line the rule was taken from: a second reading for a whole-field slot. */
  readonly shape?: string;
  /** Only this window of the line is the field's (a fix showed it inside a longer line). */
  readonly cut?: ValueCut;
  /** Fields the reader captures that it fills no more (a fix said what it reads there is not theirs). */
  readonly drop?: readonly FieldKey[];
  /** The line's text after the last `after` is `field`'s, and only the rest is the slot's own field's (`ProfileTail`). */
  readonly tail?: { readonly after: string; readonly field: FieldKey };
  readonly source: RuleSource;
}

/** Entries under a section head, or with a name style, go to an entries field. */
export interface EntryRule {
  /** The section head, normalised; `null` for entries before any head. */
  readonly head: string | null;
  readonly field: FieldKey | null;
  readonly source: RuleSource;
}

/** A label seen in a few records whose own text is a value (a weapon's name before ": range | damage"). */
export interface RareLabelRule {
  /** The label that comes before it ("atk"). */
  readonly after: string | null;
  /** Read as `<label>: <value>` with this pattern. */
  readonly reader: string;
  readonly source: RuleSource;
}

export interface VariantMapping {
  readonly id: string;
  readonly shape: RecordShape;
  readonly templateId: string;
  /** The look of the variant's names. */
  readonly start: string;
  readonly labels: readonly LabelRule[];
  readonly slots: readonly SlotRule[];
  readonly entries: readonly EntryRule[];
  readonly rareLabels: readonly RareLabelRule[];
  /** The look of a description set apart from other slot lines (an italic lede), when known. */
  readonly descriptionLook: string | null;
  /** The entry-name style (ink and size), when the book has one. */
  readonly entryLook: string | null;
  /** Where the text left over by value-before stat lines goes ("bite (d10)" → attacks). */
  readonly restField: FieldKey | null;
  /** Where free text after the stat lines goes (Cairn's plain bullets → description), as the GM showed. */
  readonly freeText: { readonly field: FieldKey; readonly bullet: boolean; readonly source: RuleSource } | null;
  /** Words beside numbers are labels here (Cairn's "12 HP"); off where the stat lines are styled (SRD). */
  readonly besideLabels: boolean;
  /** The variant is not imported ("Not a statblock"). */
  readonly skipped: boolean;
}

export interface BookMapping {
  readonly variants: readonly VariantMapping[];
}
