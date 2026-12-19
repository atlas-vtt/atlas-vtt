/**
 * The reading's calibrated weights (plan §4.3): numbers that weigh evidence into a score. With the
 * calibrated thresholds in `thresholds.ts` they are the numbers a person picked from printed tables
 * of the corpus runs, never fitted; at most 25 together (23 since templates are ranked by reading). Geometric tolerances (em
 * fractions, point gaps, line counts) are ordinary constants beside the code that uses them.
 */

/**
 * A reason for doubt multiplies a field's confidence by this (§6.7): one doubt leaves it in Check
 * (`CHECK_CONFIDENCE`), two send it to Needs you. Round 2 folded the earlier 0.5–0.9 effects into it:
 * on the corpus no value moved between right and wrong or between flagged and not, and 0.7 % of the
 * Ready fields (DH Core, SRD) moved to Check.
 */
export const DOUBT = 0.6;

/** A value that does not fit its field's type: Needs you, whatever else is true of it. */
export const MISFIT = 0.3;

/** A value one reading gave, or a record with text no field took, stays below Ready (0.9) and above Check (0.6). */
export const BELOW_READY = 0.85;

/** A label's name weighs this much against its values' type fit when aligning: the name decides, the values break ties. */
export const NAME_WEIGHT = 0.75;

/** Free text fits any value equally, and less than a value of the field's own type does (1). */
export const TEXT_FIT = 0.8;

/** A field named by the words of its meaning or the abbreviation table, against 1 for its key or label. */
export const SYNONYM = 0.95;

/** Word overlap counts at most this much: "Bonus Actions" shares a word with "Actions", and never reaches a synonym. */
export const OVERLAP = 0.8;

/** A value shape this rare among a label's values is unusual ("near, Self. DC 14. Fly" among MV values "near (climb)"). */
export const RARE_SHAPE = 0.05;

/** A second label ink holds at least this share of the main ink's labels: black write-up fields 0.15 in the corpus, body type under 0.05. */
export const SECOND_INK_SHARE = 0.1;

/** A start look within this share of another's votes may be dropped as its co-occurring partner (a tier line under the name). */
export const PARTNER_VOTES = 1.15;
