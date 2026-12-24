/**
 * The reading's thresholds (plan §4.3). The first part holds the calibrated ones: with the weights
 * in `weights.ts` they are the numbers a person picked from printed tables of the corpus runs, never
 * fitted, each with what the corpus showed; at most 25 together (24 in round 2). The second part holds geometric tolerances and
 * limits (line counts, point and em gaps), ordinary constants kept here because detection shares them.
 */

/** A majority: more than half. A rule, not a fitted number, so it is not counted (variants, mapping rules, the rest of a stat line). */
export const MAJORITY = 0.5;

/** A variant is statblocks when a majority of its records name hit points (or armour and a rating): spells 0, monsters 0.98. */
export const STATBLOCK_SHARE = MAJORITY;

// Calibrated (counted).

/** A styled label must recur this often (on two pages or more): a book's labels recur hundreds of times, prose bold runs once or twice. */
export const LABEL_MIN_COUNT = 3;

/** A word beside numbers is a label only this often: "greatsword +10" occurs 2–5 times in the SRD, "HP" in every record. */
export const BESIDE_MIN_COUNT = 8;

/** …and when this share of its occurrences sits beside a number: Cairn's "STR" 0.97, "damage" 0.31. */
export const BESIDE_SHARE = 0.6;

/** A start style needs votes from this share of clusters (and at least 3): the SRD's group headings get 3 %. */
export const START_VOTE_SHARE = 0.05;

/** …and this share of its name-like lines on cluster pages must vote: body headings in Cairn's adventures 0.2, names 0.9. */
export const START_PRECISION = 0.5;

/** "Nearly always": co-occurring start styles, the tier line under the name, an entry style that opens lines, a field filled in the variant's records (0.8 in every book). */
export const NEARLY_ALWAYS = 0.8;

/** Records of one start style whose label sets overlap this much are one variant: adversaries vs environments 0.2, two adversaries 0.7. */
export const SIGNATURE_JACCARD = 0.5;

/** A label the template's lexicon names exactly needs only this many records (SRD Vulnerabilities: 15 of 336). */
export const RARE_LABEL_MIN = 3;

/** A label must appear in this share of a variant's records to be aligned (else it is the rare label of a few records). */
export const LABEL_RECORD_SHARE = 0.1;

/** Below this score a label is better left without a field: abbreviation hits score 0.95, unrelated words under 0.3. */
export const NO_FIELD_SCORE = 0.55;

/** A variant of one record needs a line with this many labels (nothing else vouches for it): the corpus's lone statblocks have 4–5, lone look-alikes (SRD magic items, rule boxes) 1–2. */
export const LONE_STAT_LINE_LABELS = 3;

/** Confidence buckets (§6.7): Ready from 0.90, Check from 0.60, else Needs you. */
export const READY_CONFIDENCE = 0.9;
export const CHECK_CONFIDENCE = 0.6;

// Geometric tolerances and limits (not counted).

/** Lines without labels a stat cluster may hold before it ends: wrapped attack lines need 2. */
export const CLUSTER_GAP = 2;

/** How far above a stat cluster its name may sit: a name, tier line and lede span 4–7 lines. */
export const LOOKBACK = 10;

/** How far below a name its labels must start (pass 2): the SRD's type line plus a wrapped lede reach 9. */
export const LOOKAHEAD = 14;

/** A name has at most this many words and characters: the longest corpus name, "Level 1 Bard (Rhymer)", has 4. */
export const NAME_MAX_WORDS = 9;
export const NAME_MAX_CHARS = 70;

/** A line larger by this many points above a start style takes the start (a tier line 2 pt smaller than the name). */
export const LARGER_LINE_PT = 0.9;

/** A sibling variant (a second kind of statblock) lies within this many pages of a statblock variant of its style: 1–4 in the corpus. */
export const SIBLING_PAGES = 6;

/** A gap larger than this share of the font size starts a paragraph: line gaps are 0.1–0.3 em, paragraph gaps 0.8–1.4 em. */
export const PARAGRAPH_GAP_EM = 0.6;

/** A gap of this many line heights in one column ends a record: a statblock's own gaps stay under 2, a page's caption or table sits 8–11 below. */
export const RECORD_GAP_LINES = 4;
