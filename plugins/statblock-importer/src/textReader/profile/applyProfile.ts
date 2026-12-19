import type { FieldKey, FieldMeaning } from '../../atlasModel/statblocks/model/templateTypes';
import type { BookMapping, EntryRule, LabelRule, RareLabelRule, SlotRule, VariantMapping } from '../model/bookMapping';
import { descriptionField, type TemplateParts } from '../align/variantContext';
import { nameScore, SYNONYM } from '../align/fieldLexicon';
import { filledBy } from '../model/ruleFields';
import { decodePattern, resolveHint } from './resolveHints';
import { labelMatches, patternOfLabel } from '../../profiles/labelPattern';
import type { ProfileMatch, ProfileVariant, ReadingProfile } from '../../profiles/profileTypes';

/**
 * A matched profile applied to the mapping the rules derived for the GM's templates (plan §4.3
 * point 3, §6.5 "profile hint"): each detected variant takes the rules of the
 * profile variant it reads as, with every field hint resolved in the variant's own template. A
 * label the profile gives a meaning goes to the template's field of that meaning. What a hint
 * cannot place leaves the rule the reading found; the result says how many rules were set.
 */

export interface AppliedProfile {
  readonly profileId: string;
  readonly name: string;
  /** Per detected variant: the profile variant it read as and how many rules the profile set. */
  readonly variants: readonly { readonly variant: string; readonly profileVariant: string; readonly rules: number }[];
  /** Rules whose field the GM's template has nothing for, as sentences. */
  readonly unplaced: readonly string[];
}

type PartsOf = (templateId: string) => TemplateParts | undefined;

function reason(printed: string): string {
  return `"${printed}" goes here in this known layout.`;
}

/**
 * The label rule of `label` set to `field` (read with `reader`, else the template's reader of the
 * field), every other rule that held the field left without one (one to one). `null` when the rule
 * already says so: a rule the reading found alone keeps its own reason and score.
 */
function setLabel(labels: readonly LabelRule[], parts: TemplateParts, label: string, field: FieldKey | null, reader?: string, fieldOrder = false): LabelRule[] | null {
  const known = labels.find((rule) => rule.label === label);
  const read = reader ?? (field && known?.field === field ? known.reader : field ? parts.readers.get(field)?.pattern : undefined);
  if (known && known.field === field && known.reader === read) return null;
  const printed = known?.printed ?? label;
  const rule: LabelRule = { label, printed, field, score: 1, reason: field ? reason(printed) : `"${printed}" fills no field in this known layout.`, source: 'profile', ...(read ? { reader: read } : {}), ...(fieldOrder ? { fieldOrder } : {}) };
  return [...labels.filter((entry) => entry.label !== label).map((entry) => (field && entry.field === field ? { ...entry, field: null } : entry)), rule];
}

function meaningField(parts: TemplateParts, meaning: FieldMeaning): FieldKey | null {
  const keys = parts.model.order.filter((key) => parts.model.fields.get(key)?.meaning === meaning);
  return keys.length === 1 ? keys[0] ?? null : null;
}

interface Applied {
  readonly variant: VariantMapping;
  readonly rules: number;
  readonly unplaced: string[];
}

function applyLabels(variant: VariantMapping, profile: ReadingProfile, own: ProfileVariant, parts: TemplateParts, unplaced: string[], orderLabels: OrderLabels): { labels: LabelRule[]; rules: number } {
  let labels = [...variant.labels];
  let rules = 0;
  for (const hint of profile.meaningHints) {
    const field = meaningField(parts, hint.meaning);
    const rule = labels.find((entry) => labelMatches(hint.label, entry.label));
    const next = field && rule ? setLabel(labels, parts, rule.label, field) : null;
    if (!next) continue;
    labels = next;
    rules++;
  }
  for (const taught of own.labels) {
    const matching = labels.filter((entry) => labelMatches(taught.label, entry.label)).map((entry) => entry.label);
    const plain = patternOfLabel(taught.label);
    const targets = matching.length ? matching : plain ? [plain] : [];
    const reader = taught.reader ? decodePattern(taught.reader, parts) : null;
    const field = taught.target ? (reader?.fields[0] ?? resolveHint(taught.target, parts)) : null;
    if (taught.target && !field) {
      unplaced.push(`"${taught.label}" (${taught.target.label})`);
      continue;
    }
    for (const label of targets) {
      const next = setLabel(labels, parts, label, field, reader?.pattern);
      if (!next) continue;
      labels = next;
      rules++;
    }
  }
  // Words beside numbers are labels only where they stand beside a number: never ones a field order names.
  const order = !own.besideLabels && !variant.besideLabels ? fieldOrderLabels(profile, own, parts, labels).filter(orderLabels) : [];
  for (const label of order) {
    const field = namedField(label, parts, labels);
    const next = field ? setLabel(labels, parts, label, field, undefined, true) : null;
    if (!next) continue;
    labels = next;
    rules++;
  }
  return { labels, rules };
}

/**
 * The labels the layout prints in its field order that the reading found no rule for: where the book prints them too
 * seldom to learn them (a few armed creatures' Gear), read as labels where a stat line can stand (`segmentLine`), they end the value before them,
 * which would otherwise run on into theirs.
 */
function fieldOrderLabels(profile: ReadingProfile, own: ProfileVariant, parts: TemplateParts, labels: readonly LabelRule[]): string[] {
  const order = profile.fieldOrder.find((entry) => entry.variant === own.id)?.labels ?? [];
  return order.flatMap((pattern) => {
    const plain = patternOfLabel(pattern);
    return plain && !parts.scoreLabels.has(plain) && !labels.some((rule) => labelMatches(pattern, rule.label)) ? [plain] : [];
  });
}

/** The field no rule holds yet whose label words name `label`, as labels are aligned; `null` for none. */
function namedField(label: string, parts: TemplateParts, labels: readonly LabelRule[]): FieldKey | null {
  const held = new Set(labels.flatMap((rule) => rule.field ?? []));
  let best: FieldKey | null = null;
  let bestScore = 0;
  for (const key of parts.model.order) {
    if (key === 'name' || held.has(key)) continue;
    const score = nameScore(label, parts.lexicon.get(key) ?? new Map<string, number>());
    if (score > bestScore) [best, bestScore] = [key, score];
  }
  return bestScore >= SYNONYM ? best : null;
}

function applyVariant(variant: VariantMapping, profile: ReadingProfile, own: ProfileVariant, parts: TemplateParts, orderLabels: OrderLabels): Applied {
  const unplaced: string[] = [];
  const { labels, rules: labelRules } = applyLabels(variant, profile, own, parts, unplaced, orderLabels);
  let rules = labelRules;
  let slots: readonly SlotRule[] = variant.slots;
  for (const slot of own.slots) {
    const reader = slot.reader ? decodePattern(slot.reader, parts) : null;
    const field = slot.target ? resolveHint(slot.target, parts) : null;
    const tailField = slot.tail ? resolveHint(slot.tail.target, parts) : null;
    const tail = slot.tail && tailField && tailField !== field ? { after: slot.tail.after, field: tailField } : null;
    if (!reader && !field && !tail) {
      unplaced.push(`a line after the name (${slot.target?.label ?? slot.reader?.pattern ?? ''})`);
      continue;
    }
    // A hint that names only the field a pattern already reads from this line, with others beside it, leaves the pattern.
    if (!reader && field && slots.some((known) => known.look === slot.look && known.nth === slot.nth && known.reader !== undefined && filledBy(known).has(field))) continue;
    const rule: SlotRule = {
      look: slot.look, nth: slot.nth, source: 'profile', ...(field ? { field } : {}), ...(reader ? { reader: reader.pattern } : {}), ...(slot.shape ? { shape: slot.shape } : {}), ...(tail ? { tail } : {}),
    };
    slots = [...slots.filter((entry) => entry.look !== slot.look || entry.nth !== slot.nth), rule];
    rules++;
  }
  let entries: readonly EntryRule[] = variant.entries;
  for (const entry of own.entries) {
    const field = entry.target ? resolveHint(entry.target, parts) : null;
    if (entry.target && !field) {
      unplaced.push(`entries ${entry.head === null ? 'after the stat lines' : `under "${entry.head}"`} (${entry.target.label})`);
      continue;
    }
    entries = [...entries.filter((known) => known.head !== entry.head), { head: entry.head, field, source: 'profile' }];
    rules++;
  }
  const rareLabels: RareLabelRule[] = [...variant.rareLabels];
  for (const rare of own.rareLabels) {
    const reader = decodePattern(rare.reader, parts);
    if (!reader || rareLabels.some((known) => known.reader === reader.pattern)) continue;
    rareLabels.push({ after: rare.after, reader: reader.pattern, source: 'profile' });
    rules++;
  }
  const restField = own.rest ? resolveHint(own.rest, parts) ?? variant.restField : variant.restField;
  const freeField = own.freeText ? resolveHint(own.freeText.target, parts) : null;
  const descriptionLook = own.descriptionLook && descriptionField(parts) ? own.descriptionLook : variant.descriptionLook;
  return {
    variant: {
      ...variant,
      labels,
      slots,
      entries,
      rareLabels,
      restField,
      descriptionLook,
      entryLook: variant.entryLook ?? own.entryLook,
      freeText: own.freeText && freeField ? { field: freeField, bullet: own.freeText.bullet, source: 'profile' } : variant.freeText,
      skipped: own.skipped,
    },
    rules: rules + (restField !== variant.restField ? 1 : 0) + (freeField ? 1 : 0) + (descriptionLook !== variant.descriptionLook ? 1 : 0),
    unplaced,
  };
}

/** Whether the labels of the profile's field order the book prints too seldom to learn come in (`profiledMapping`). */
export type OrderLabels = (label: string) => boolean;

export function applyProfile(mapping: BookMapping, profile: ReadingProfile, match: ProfileMatch, partsOf: PartsOf, orderLabels: OrderLabels = () => false): { mapping: BookMapping; applied: AppliedProfile } {
  const variants: AppliedProfile['variants'][number][] = [];
  const unplaced: string[] = [];
  const next = mapping.variants.map((variant) => {
    const pair = match.variants.find((entry) => entry.variant === variant.id);
    const own = pair ? profile.variants.find((entry) => entry.id === pair.profileVariant) : undefined;
    const parts = partsOf(variant.templateId);
    if (!pair || !own || !parts) return variant;
    const applied = applyVariant(variant, profile, own, parts, orderLabels);
    variants.push({ variant: variant.id, profileVariant: own.id, rules: applied.rules });
    unplaced.push(...applied.unplaced);
    return applied.variant;
  });
  return { mapping: { ...mapping, variants: next }, applied: { profileId: profile.id, name: profile.name, variants, unplaced: [...new Set(unplaced)] } };
}
