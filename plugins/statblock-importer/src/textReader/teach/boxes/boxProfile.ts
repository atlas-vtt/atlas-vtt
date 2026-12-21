import { patternOfLabel } from '../../../profiles/labelPattern';
import { isLabelSized, PROFILE_LIMITS } from '../../../profiles/profileLimits';
import { PROFILE_FORMAT, PROFILE_VERSION, type ProfileSlot, type ProfileVariant, type ReadingProfile } from '../../../profiles/profileTypes';
import type { BookFacts, VariantFacts } from '../../profile/bookFacts';

/**
 * A reading profile of the kinds of statblock the user boxed, from what detection knows of them:
 * their start look, signature, order of labels and the faces they are set in. The only rule it sets
 * is the look their descriptions are set in, where the kind's records tell it (`ledeLooks`), so the kinds
 * read as the rules read them; what it adds is which kinds are statblocks, and every kind of the
 * Book that reads as one of them is found with them (`matchProfile`). Layout facts only.
 */

export const TAUGHT_PROFILE_ID = 'taught-layout';
/** The built-in profiles' own threshold. */
const MIN_SCORE = 0.75;
/** A face sets at least this share of the boxed kinds' characters to recognise them by. */
const FONT_SHARE = 0.1;
const MAX_FONTS = 4;

function labelsOf(labels: readonly string[], max: number): string[] {
  return labels.filter((label) => patternOfLabel(label) !== null && isLabelSized(label)).slice(0, max);
}

function fontsOf(variants: readonly VariantFacts[]): string[] {
  const chars = new Map<string, number>();
  for (const variant of variants) for (const [face, count] of variant.faces) chars.set(face, (chars.get(face) ?? 0) + count);
  const total = [...chars.values()].reduce((sum, count) => sum + count, 0);
  return [...chars].filter(([, count]) => count >= FONT_SHARE * total).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_FONTS).map(([face]) => face);
}

function variantOf(facts: VariantFacts, descriptionLook: string | null, slot: ProfileSlot | undefined): ProfileVariant {
  return {
    id: facts.id, shape: facts.shape, start: facts.start, signature: labelsOf(facts.signature, PROFILE_LIMITS.variantLabels),
    labels: [], slots: slot ? [slot] : [], entries: [], rareLabels: [], descriptionLook, entryLook: null, rest: null, freeText: null, besideLabels: false, skipped: false,
  };
}

/**
 * The profile of the detected kinds `variants` names, in the Book's order, with the description look
 * of those `ledes` names and the line saying what a creature is of those `kindLines` names.
 */
export function profileOfVariants(facts: BookFacts, variants: ReadonlySet<string>, ledes: ReadonlyMap<string, string>, kindLines: ReadonlyMap<string, ProfileSlot>): ReadingProfile {
  const taught = facts.variants.filter((variant) => variants.has(variant.id)).slice(0, PROFILE_LIMITS.variants);
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    id: TAUGHT_PROFILE_ID,
    name: 'Taught layout',
    recognise: { fonts: fontsOf(taught), labels: labelsOf([...new Set(taught.flatMap((variant) => variant.signature))].sort(), PROFILE_LIMITS.labels), minScore: MIN_SCORE },
    glyphs: [],
    variants: taught.map((variant) => variantOf(variant, ledes.get(variant.id) ?? null, kindLines.get(variant.id))),
    fieldOrder: taught.map((variant) => ({ variant: variant.id, labels: labelsOf(variant.order, PROFILE_LIMITS.variantLabels) })),
    meaningHints: [],
    art: null,
  };
}
