import type { FieldKey, FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { compileReader } from '../align/patternReader';
import type { LabelPair, RecordReading } from '../align/readingTypes';
import { norm, normKey } from '../../detect/textNorm';
import { coerced } from '../fill/drafts';
import { joinSlots } from '../fill/fillSlots';
import { lineShape } from '../fill/lineShape';
import type { EntryRule, LabelRule, RareLabelRule, SlotRule, VariantMapping } from '../model/bookMapping';
import type { TemplateParts } from '../align/variantContext';
import { patternFromExample } from '../template/examplePatterns';
import { sameText, scalarValues, textOf } from './exampleValues';

/**
 * Book-mapping rules from one record the user confirmed. A label is moved to a field only when its
 * value equals exactly one confirmed field and the rules do not already agree; a slot line becomes a pattern by replacing its values with typed captures; the
 * rare label's own text becomes a capture; section heads are bound to the entries fields their
 * entries were confirmed in; a description's look and free text are recorded. Pure: the mapping
 * in, the edited mapping out.
 */

function matchingFields(pair: LabelPair, values: Readonly<Record<FieldKey, FieldValue>>, parts: TemplateParts): FieldKey[] {
  return Object.entries(values).filter(([key, value]) => sameText(coerced(parts.model.fields.get(key), pair.value).value, value)).map(([key]) => key);
}

/** The rule already reads the pair into what the user confirmed: the example teaches nothing here. */
function agrees(rule: LabelRule, pair: LabelPair, values: Readonly<Record<FieldKey, FieldValue>>, parts: TemplateParts): boolean {
  if (!rule.field) return false;
  if (rule.reader) {
    const read = compileReader(rule.reader, parts.model.fields, parts.model.template.lookups)?.read(pair.value);
    if (read && Object.entries(read.values).every(([key, value]) => sameText(values[key], value))) return true;
  }
  return sameText(values[rule.field], coerced(parts.model.fields.get(rule.field), pair.value).value);
}

function labelRules(variant: VariantMapping, reading: RecordReading, values: Readonly<Record<FieldKey, FieldValue>>, parts: TemplateParts): { labels: LabelRule[]; rare: RareLabelRule[] } {
  const labels = [...variant.labels];
  const rare = [...variant.rareLabels];
  reading.pairs.forEach((pair, index) => {
    const known = labels.findIndex((rule) => rule.label === pair.label);
    const current = known >= 0 ? labels[known] : undefined;
    if (!current?.field) {
      // The label's own text is a value ("Daggers: Melee | 1d8+1 phy" → attack, range, damage).
      const pattern = patternFromExample(`${pair.printed}: ${pair.value}`, values, parts.model.fields);
      if (pattern?.startsWith('{')) {
        if (!rare.some((rule) => rule.reader === pattern)) rare.push({ after: reading.pairs[index - 1]?.label ?? null, reader: pattern, source: 'example' });
        return;
      }
      if (variant.rareLabels.some((rule) => compileReader(rule.reader, parts.model.fields)?.read(`${pair.printed}: ${pair.value}`))) return;
    }
    if (current?.field && agrees(current, pair, values, parts)) return;
    // The example says nothing about the field the label fills now: no reason to move it.
    if (current?.field && values[current.field] === undefined) return;
    const hits = matchingFields(pair, values, parts);
    let rule: LabelRule | null = null;
    if (hits.length === 1 && hits[0]) {
      rule = { label: pair.label, printed: pair.printed, field: hits[0], score: 1, reason: `You showed that "${pair.printed}" fills this field.`, source: 'example' };
    } else if (!hits.length) {
      const pattern = patternFromExample(pair.value, values, parts.model.fields);
      const first = pattern ? /\{([^}|,]+)/.exec(pattern)?.[1] : undefined;
      if (pattern && first) rule = { label: pair.label, printed: pair.printed, field: first, score: 1, reason: `You showed how "${pair.printed}" splits into fields.`, source: 'example', reader: pattern };
    }
    if (!rule) return;
    if (known >= 0) labels[known] = rule;
    else labels.push(rule);
  });
  return { labels, rare };
}

function slotRules(variant: VariantMapping, reading: RecordReading, values: Readonly<Record<FieldKey, FieldValue>>, parts: TemplateParts, taken: ReadonlySet<FieldKey>): SlotRule[] {
  const rules = [...variant.slots];
  for (const slot of reading.slots) {
    if (rules.some((rule) => rule.look === slot.look && rule.nth === slot.nth)) continue;
    // A lede goes by its look (`descriptionLook`), which joins all its lines; never one line of it.
    const whole = Object.entries(values).find(([key, value]) => !taken.has(key) && key !== 'name' && parts.model.fields.get(key)?.type !== 'markdown' && sameText(value, slot.text));
    if (whole) {
      rules.push({ look: slot.look, nth: slot.nth, field: whole[0], shape: lineShape(slot.text), source: 'example' });
      continue;
    }
    const open = Object.fromEntries(Object.entries(values).filter(([key]) => !taken.has(key) && key !== 'name' && parts.model.fields.get(key)?.type !== 'markdown'));
    const pattern = patternFromExample(slot.text, open, parts.model.fields);
    if (pattern) rules.push({ look: slot.look, nth: slot.nth, reader: pattern, source: 'example' });
  }
  return rules;
}

function entryRules(variant: VariantMapping, reading: RecordReading, confirmed: Readonly<Record<FieldKey, FieldValue>>): EntryRule[] {
  const rules = [...variant.entries];
  for (const [key, value] of Object.entries(confirmed)) {
    if (!Array.isArray(value)) continue;
    const names = new Set(value.flatMap((item) => (item && typeof item === 'object' && !Array.isArray(item) ? [normKey(textOf(item.name))] : [])));
    const heads = new Set(reading.entries.filter((entry) => names.has(normKey(entry.name))).map((entry) => entry.head));
    for (const head of heads) {
      const at = rules.findIndex((rule) => rule.head === head);
      const rule: EntryRule = { head, field: key, source: 'example' };
      if (at >= 0) rules[at] = rule;
      else rules.push(rule);
    }
  }
  return rules;
}

export interface Example {
  readonly reading: RecordReading;
  /** The record's values as the user confirmed them: what they picked on the page and what they left alone, never what they typed. */
  readonly values: Readonly<Record<FieldKey, FieldValue>>;
}

export function ruleFromExample(variant: VariantMapping, example: Example, parts: TemplateParts): VariantMapping {
  const scalars = scalarValues(example.values);
  const { labels, rare } = labelRules(variant, example.reading, scalars, parts);
  const taken = new Set(labels.flatMap((rule) => (rule.field && example.reading.pairs.some((pair) => pair.label === rule.label) ? [rule.field] : [])));
  const slots = slotRules(variant, example.reading, scalars, parts, taken);
  const descriptionKey = Object.keys(example.values).find((key) => parts.model.fields.get(key)?.type === 'markdown');
  const description = descriptionKey ? example.values[descriptionKey] : undefined;
  const looks = [...new Set(example.reading.slots.map((slot) => slot.look))];
  const lede = typeof description === 'string' ? looks.find((look) => sameText(description, joinSlots(example.reading.slots.filter((slot) => slot.look === look)))) : undefined;
  const freeText = typeof description === 'string' && descriptionKey && example.reading.free.length
    && sameText(description, example.reading.free.map((part) => part.text).join(' '))
    ? { field: descriptionKey, bullet: example.reading.free.every((part) => part.bullet), source: 'example' as const }
    : variant.freeText;
  const rest = example.reading.pairs.find((pair) => pair.label === '_rest');
  const restField = rest ? Object.entries(scalars).find(([, value]) => sameText(value, norm(rest.value)))?.[0] ?? variant.restField : variant.restField;
  return {
    ...variant,
    labels,
    rareLabels: rare,
    slots,
    entries: entryRules(variant, example.reading, example.values),
    descriptionLook: variant.descriptionLook ?? lede ?? null,
    freeText,
    restField,
  };
}
