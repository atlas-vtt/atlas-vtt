import type { FieldMeaning, FieldType } from '../atlasModel/statblocks/model/templateTypes';
import type { RecordShape } from '../detect/detectTypes';

/**
 * A reading profile (plan §5.6): a book mapping saved without its template and without the book's
 * text, so it can be shipped with the importer or shared. It holds layout facts only: font faces
 * (family plus advance fingerprint), looks (face, size bucket, colour), the label and heading
 * words, their order, glyph remaps and the rules a GM confirmed or fixed. Where a rule names a
 * field, it names it by a hint (the field's label words, its meaning and type), which is matched
 * against whatever template the GM picks, never by a template id. Plain JSON: it crosses the
 * worker and is written to `.atlasprofile` files.
 */

export const PROFILE_FORMAT = 'atlas-reading-profile';
export const PROFILE_VERSION = 1;
/** Shipped profiles carry ids `builtin:<slug>`; a file claiming one is refused. */
export const BUILT_IN_PROFILE_PREFIX = 'builtin:';

/** Where a profile's rule goes in the GM's template: the field it went to when the profile was saved. */
export interface FieldHint {
  /** The field's label in lower-case words ("motives tactics"), matched against the template's field lexicon. */
  readonly label: string;
  readonly type: FieldType;
  readonly meaning?: FieldMeaning;
}

/**
 * A pattern that reads a line or a value into several fields ("Tier {0} {1}"): the captures are
 * numbered and `fields` says which field each number goes to.
 */
export interface ProfilePattern {
  readonly pattern: string;
  readonly fields: readonly FieldHint[];
}

export interface ProfileLabel {
  /** A label pattern (`labelPattern.ts`) matched against the book's labels in normalised form. */
  readonly label: string;
  /** The field the GM showed or set; `null`: the GM said the label fills no field. */
  readonly target: FieldHint | null;
  readonly reader?: ProfilePattern;
}

export interface ProfileSlot {
  /** The tone of the line (family, colour, weight). */
  readonly look: string;
  readonly nth: number;
  readonly target?: FieldHint;
  readonly reader?: ProfilePattern;
  /** The line's shape (`lineShape`): case, digits, separators. */
  readonly shape?: string;
  readonly tail?: ProfileTail;
}

/** A slot line's text after the last `after` in it ("Small marsh spirit—wily—neutral") is `target`'s, and only the rest the slot's own field's. */
export interface ProfileTail {
  /** A separator: no letters, digits or spaces. */
  readonly after: string;
  readonly target: FieldHint;
}

export interface ProfileEntries {
  /** The section head in normalised words; `null` for entries before any head. */
  readonly head: string | null;
  readonly target: FieldHint | null;
}

export interface ProfileRareLabel {
  readonly after: string | null;
  readonly reader: ProfilePattern;
}

/** One kind of statblock of the layout (a variant of the book mapping), without its template. */
export interface ProfileVariant {
  /** Short and local to the profile ("a", "b"). */
  readonly id: string;
  readonly shape: RecordShape;
  /** The look of its names. */
  readonly start: string;
  /** Label patterns most of its records hold: how a detected variant is told to be this one. */
  readonly signature: readonly string[];
  /** Rules the GM confirmed or fixed; rules the reading finds alone are found again and not stored. */
  readonly labels: readonly ProfileLabel[];
  readonly slots: readonly ProfileSlot[];
  readonly entries: readonly ProfileEntries[];
  readonly rareLabels: readonly ProfileRareLabel[];
  readonly descriptionLook: string | null;
  readonly entryLook: string | null;
  readonly rest: FieldHint | null;
  readonly freeText: { readonly target: FieldHint; readonly bullet: boolean } | null;
  readonly besideLabels: boolean;
  readonly skipped: boolean;
}

export interface ProfileGlyph {
  /** The font's name without a subset prefix. */
  readonly font: string;
  readonly code: number;
  readonly text: string;
  /** `gid` for a glyph without Unicode, identified by its glyph id; unset is `unicode`. */
  readonly space?: 'unicode' | 'gid';
}

/** Where art lies relative to a statblock. */
export type Placement =
  | 'inside' | 'above' | 'below' | 'left' | 'right' | 'overlap'
  | 'previous-page' | 'next-page' | 'far';

/** Where the book puts a statblock's art (§7.3): the placements it uses and how far art may sit from the frame. */
export interface ProfileArt {
  readonly placements: readonly Placement[];
  readonly tolerance: number;
}

export interface ReadingProfile {
  readonly format: typeof PROFILE_FORMAT;
  readonly version: number;
  readonly id: string;
  readonly name: string;
  readonly recognise: {
    /** Faces (`family~advance`, or a family alone) the statblocks are set in. */
    readonly fonts: readonly string[];
    /** Label patterns of the layout. */
    readonly labels: readonly string[];
    /** The match score from which the profile is applied, 0.5–1. */
    readonly minScore: number;
  };
  readonly glyphs: readonly ProfileGlyph[];
  readonly variants: readonly ProfileVariant[];
  /** Label patterns of each variant in book order. */
  readonly fieldOrder: readonly { readonly variant: string; readonly labels: readonly string[] }[];
  /** What a label means wherever the template has a field of that meaning. */
  readonly meaningHints: readonly { readonly label: string; readonly meaning: FieldMeaning }[];
  readonly art: ProfileArt | null;
  readonly page?: { readonly printedPageOffset?: number };
}

/** One factor of a match score, as the Found step shows it. */
export interface MatchReason {
  readonly sentence: string;
  /** Its share of the score. */
  readonly effect: number;
}

/**
 * How well a profile fits a book (§6.1 "Recognised"). `stage` is `fonts` when only the pages'
 * fonts were compared (before detection) and `full` once labels and field order were too.
 */
export interface ProfileMatch {
  readonly profileId: string;
  readonly name: string;
  readonly builtIn: boolean;
  readonly stage: 'fonts' | 'full';
  readonly score: number;
  /** The score reached the profile's `minScore`: the Found step says "Known layout". */
  readonly matched: boolean;
  readonly reasons: readonly MatchReason[];
  /** Detected variants and the profile variant each reads as. */
  readonly variants: readonly { readonly variant: string; readonly profileVariant: string; readonly score: number }[];
}

/** A Book recognised against the reading profiles: the best match that reached its minimum, and all scores. */
export interface ProfileMatchResult {
  readonly best: ProfileMatch | null;
  readonly all: readonly ProfileMatch[];
}
