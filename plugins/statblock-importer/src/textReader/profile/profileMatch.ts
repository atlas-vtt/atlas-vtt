import { MAJORITY, NEARLY_ALWAYS } from '../../rules/thresholds';
import { familyOf, type BookFacts, type VariantFacts } from './bookFacts';
import { labelMatches } from '../../profiles/labelPattern';
import { isBuiltInProfileId } from '../../profiles/profileValidation';
import type { MatchReason, ProfileMatch, ProfileMatchResult, ProfileVariant, ReadingProfile } from '../../profiles/profileTypes';

/**
 * Recognising a book's layout (plan §6.1): a profile fits a book whose text is set in the profile's
 * fonts (family and advance fingerprint: the same font, not a font of the same name), whose labels
 * the profile's label patterns name, and whose labels come in the profile's order. Each of the
 * three counts equally and is said as a sentence. No hash, file name or watermark is looked at, so
 * another printing or a buyer's copy of a book is recognised alike. Detected variants are paired
 * with the profile's variants by their start look and signature.
 */

function fontPresent(font: string, facts: BookFacts): boolean {
  return font.includes('~') ? facts.faces.has(font) : facts.faces.has(familyOf(font));
}

function share(part: number, whole: number): number {
  return whole ? part / whole : 0;
}

function percent(value: number): string {
  return `${Math.round(value * 100)} %`;
}

/** Share of the profile variant's signature found in the detected variant's signature. */
function containment(profile: ProfileVariant, variant: VariantFacts): number {
  if (!profile.signature.length) return 0;
  const found = profile.signature.filter((pattern) => variant.signature.some((label) => labelMatches(pattern, label))).length;
  return found / profile.signature.length;
}

/**
 * Each detected variant reads as the profile variant whose signature it holds: at least half of
 * it with the same start look, nearly all of it with another (one book sets a few statblocks larger).
 */
export function matchVariants(profile: ReadingProfile, facts: BookFacts): ProfileMatch['variants'] {
  const out: { variant: string; profileVariant: string; score: number }[] = [];
  for (const variant of facts.variants) {
    let best: { id: string; score: number; same: boolean } | null = null;
    for (const candidate of profile.variants) {
      if (candidate.shape !== variant.shape) continue;
      const score = containment(candidate, variant);
      const same = candidate.start === variant.start;
      if (score < MAJORITY || (!same && score < NEARLY_ALWAYS)) continue;
      if (!best || (same && !best.same) || (same === best.same && score > best.score)) best = { id: candidate.id, score, same };
    }
    if (best) out.push({ variant: variant.id, profileVariant: best.id, score: best.score });
  }
  return out;
}

/** Share of label pairs of the profile's order that the book prints in the same order. */
function orderAgreement(profile: ReadingProfile, facts: BookFacts, pairs: ProfileMatch['variants']): { agree: number; total: number } {
  let agree = 0;
  let total = 0;
  for (const pair of pairs) {
    const wanted = profile.fieldOrder.find((entry) => entry.variant === pair.profileVariant)?.labels ?? [];
    const book = facts.variants.find((entry) => entry.id === pair.variant)?.order ?? [];
    const places = wanted.map((pattern) => book.findIndex((label) => labelMatches(pattern, label))).filter((place) => place >= 0);
    for (let a = 0; a < places.length; a++) {
      for (let b = a + 1; b < places.length; b++) {
        total++;
        if ((places[a] ?? 0) < (places[b] ?? 0)) agree++;
      }
    }
  }
  return { agree, total };
}

export function matchProfile(profile: ReadingProfile, facts: BookFacts): ProfileMatch {
  const fonts = profile.recognise.fonts.filter((font) => fontPresent(font, facts)).length;
  const fontShare = share(fonts, profile.recognise.fonts.length);
  const parts: { value: number; sentence: string }[] = [
    { value: fontShare, sentence: `${fonts} of ${profile.recognise.fonts.length} fonts of this layout are in the book.` },
  ];
  let variants: ProfileMatch['variants'] = [];
  if (facts.stage === 'full') {
    const labels = profile.recognise.labels.filter((pattern) => [...facts.labels].some((label) => labelMatches(pattern, label))).length;
    parts.push({ value: share(labels, profile.recognise.labels.length), sentence: `${labels} of ${profile.recognise.labels.length} labels of this layout are in the book.` });
    variants = matchVariants(profile, facts);
    const order = orderAgreement(profile, facts, variants);
    if (order.total) parts.push({ value: order.agree / order.total, sentence: `The book prints ${percent(order.agree / order.total)} of the layout's labels in its order.` });
  }
  const score = parts.reduce((sum, part) => sum + part.value, 0) / parts.length;
  const reasons: MatchReason[] = parts.map((part) => ({ sentence: part.sentence, effect: part.value / parts.length }));
  if (facts.stage === 'full') {
    const kinds = new Set(variants.map((pair) => pair.profileVariant)).size;
    const read = variants.length === 1 ? '1 kind of statblock in the book reads' : `${variants.length} kinds of statblock in the book read`;
    reasons.push({ sentence: kinds ? `${read} as this layout's.` : 'No kind of statblock in the book reads as this layout\'s.', effect: 0 });
  }
  const matched = score >= profile.recognise.minScore && (facts.stage === 'fonts' || variants.length > 0);
  return { profileId: profile.id, name: profile.name, builtIn: isBuiltInProfileId(profile.id), stage: facts.stage, score, matched, reasons, variants };
}

/** Every profile scored against the book, best first; `best` is the first that reached its minimum. */
export function matchProfiles(profiles: readonly ReadingProfile[], facts: BookFacts): ProfileMatchResult {
  const all = profiles.map((profile) => matchProfile(profile, facts)).sort((a, b) => b.score - a.score || Number(a.builtIn) - Number(b.builtIn) || a.profileId.localeCompare(b.profileId));
  return { best: all.find((match) => match.matched) ?? null, all };
}
