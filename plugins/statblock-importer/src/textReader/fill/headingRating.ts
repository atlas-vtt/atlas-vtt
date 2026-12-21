import type { FieldKey } from '../../atlasModel/statblocks/model/templateTypes';
import type { RecordReading } from '../align/readingTypes';
import type { TemplateParts } from '../align/variantContext';
import { nameScore, SYNONYM } from '../align/fieldLexicon';
import type { Drafts, FillContext } from './drafts';
import { openingBracket, typedLead } from './typedValues';
import { DOUBT } from '../../rules/weights';

/**
 * A rating set beside a statblock's name ("CREATURE 3", "CR 2", "4 (12)" set off past a gap, or
 * "(CR 1/8)" at the name's end) fills the template's tier field: its rating field, or a number field
 * the template means as the rating. A label word of that field before the value names it; without
 * one, the place beside the name decides only where the template has a single tier field, and the
 * value is doubted. A bracket leaves the name only when it reads as the field with its label.
 */

/** Words a kind may print before the value ("Challenge Rating", "Creature"). */
const LEAD_WORDS = 2;

export interface HeadingRating {
  readonly key: FieldKey;
  readonly value: string | number;
  readonly text: string;
  /** A label word of the field stands before the value. */
  readonly labelled: boolean;
}

/** Fields that hold the statblock's tier: rating fields, and number fields meant as the rating. */
export function tierFields(parts: TemplateParts): FieldKey[] {
  return parts.model.order.filter((key) => {
    const field = parts.model.fields.get(key);
    return field?.type === 'rating' || (field?.type === 'number' && field.meaning === 'rating');
  });
}

/**
 * `text` read whole as a rating beside the name: up to two words, the value, and nothing after it
 * but one bracket ("4 (12)", "CR 1/8 (25 XP)"). Null where it is no such text or no field takes it.
 */
export function headingRating(parts: TemplateParts, text: string): HeadingRating | null {
  const tiers = tierFields(parts);
  const match = new RegExp(String.raw`^((?:\p{L}[\p{L}'’.]*\s+){0,${LEAD_WORDS}})(.+)$`, 'u').exec(text.trim());
  if (!match || !tiers.length) return null;
  const words = (match[1] ?? '').trim();
  const named = words ? tiers.find((key) => nameScore(words, parts.lexicon.get(key) ?? new Map()) >= SYNONYM) : undefined;
  const key = named ?? (tiers.length === 1 ? tiers[0] : undefined);
  const field = key ? parts.model.fields.get(key) : undefined;
  if (!key || !field) return null;
  // Headings set a negative level with a typographic dash ("CREATURE –1").
  const lead = typedLead(field, (match[2] ?? '').replace(/^[\u2013\u2212](?=\d)/u, '-'));
  if (!lead || (lead.rest && openingBracket(lead.rest) !== lead.rest)) return null;
  if (typeof lead.value !== 'string' && typeof lead.value !== 'number') return null;
  return { key, value: lead.value, text: lead.text, labelled: named !== undefined };
}

/** The name without a bracket at its end that reads as a labelled rating, and that rating. */
export function nameBracket(parts: TemplateParts, name: string): { name: string; rating: HeadingRating } | null {
  const bracket = /\s*\(([^()]+)\)$/.exec(name);
  const rating = bracket ? headingRating(parts, bracket[1] ?? '') : null;
  if (!bracket || !rating?.labelled) return null;
  const rest = name.slice(0, bracket.index).trim();
  return rest ? { name: rest, rating } : null;
}

/** The record's name without a rating bracket at its end, and the ratings set with the name. */
export function readHeading(parts: TemplateParts, reading: RecordReading): { name: string; ratings: HeadingRating[] } {
  const inName = nameBracket(parts, reading.name);
  const beside = reading.nameRest ? headingRating(parts, reading.nameRest) : null;
  return { name: inName?.name ?? reading.name, ratings: [inName?.rating, beside].filter((rating): rating is HeadingRating => rating !== undefined && rating !== null) };
}

/** Puts the ratings set with the name into their fields, after the record's labels had their say. */
export function putHeadingRatings(context: FillContext, reading: RecordReading, ratings: readonly HeadingRating[], drafts: Drafts): void {
  for (const rating of ratings) {
    const label = context.parts.model.fields.get(rating.key)?.label ?? rating.key;
    drafts.put({
      key: rating.key, value: rating.value, text: rating.text, sources: reading.nameSpans, origin: 'slot', agreed: rating.labelled,
      factors: rating.labelled
        ? [{ sentence: `It stands with the name, after a word that names ${label}.`, effect: 1 }]
        : [{ sentence: `It stands beside the name with no label: read as ${label}, the template's only rating, by its place.`, effect: DOUBT }],
    });
  }
}
