import type { FieldKey } from '../../atlasModel/statblocks/model/templateTypes';
import type { RecordReading, SlotLine } from '../align/readingTypes';
import { descriptionField } from '../align/variantContext';
import type { SpanId } from '../../pipeline/analysisTypes';
import { coerced, type Drafts, type FillContext } from './drafts';
import type { ConfidenceFactor } from './fillTypes';
import { cutText } from './valueCut';
import { lineShape } from './lineShape';
import { BELOW_READY, DOUBT } from '../../rules/weights';

/**
 * Slot lines to fields (§6.5 "Slots"). Reading one is the slot's place (its look and how many lines
 * of that look came before it); reading two is the template's pattern reading the whole line, or,
 * for a line that goes whole to a field, the line having the shape of the line the GM confirmed, and
 * for the end a layout sets after a separator (`SlotRule.tail`), that separator in the line.
 * An italic lede is the description when the book sets one apart.
 */

/** A whole-field slot's value: `text`, read from the slot line `slot` where the book puts the field; `second` is its second reading, which `agreed` says it passed. */
function putSlot(context: FillContext, drafts: Drafts, key: FieldKey, text: string, slot: SlotLine, agreed: boolean, second: ConfidenceFactor): void {
  const { value, misfit } = coerced(context.parts.model.fields.get(key), text);
  drafts.put({
    key, value, text, sources: slot.spans, origin: 'slot', agreed: agreed && !misfit,
    factors: [{ sentence: 'The line is where this book puts this field.', effect: 1 }, second],
    ...(misfit ? { misfit } : {}),
  });
}

export function fillSlots(context: FillContext, reading: RecordReading, drafts: Drafts, unmapped: (spans: readonly SpanId[], text: string) => void): void {
  const used = new Set<SlotLine>();
  for (const rule of context.variant.slots) {
    const slot = reading.slots.find((line) => line.look === rule.look && line.nth === rule.nth && !used.has(line));
    if (rule.reader) {
      const reader = context.reader(rule.reader);
      let line = slot && reader?.read(slot.text) ? slot : undefined;
      const placed = line !== undefined;
      line ??= reading.slots.find((other) => !used.has(other) && reader?.read(other.text));
      const read = line ? reader?.read(line.text) ?? null : null;
      if (!line || !read) continue;
      used.add(line);
      for (const [key, value] of Object.entries(read.values)) {
        if (rule.drop?.includes(key)) continue;
        drafts.put({
          key, value, text: read.texts[key] ?? line.text, sources: line.spans, origin: 'slot', agreed: placed && read.checked,
          factors: [
            { sentence: `The line "${line.text}" reads as the template's pattern "${rule.reader}".`, effect: 1 },
            placed ? { sentence: 'The line is where this book puts it.', effect: 1 } : { sentence: 'The line is not where this book usually puts it.', effect: DOUBT },
          ],
        });
      }
    } else if (slot && (rule.field || rule.tail)) {
      const at = rule.tail ? slot.text.lastIndexOf(rule.tail.after) : -1;
      const own = !rule.field ? null : rule.cut ? cutText(slot.text, rule.cut, context.parts.model.fields.get(rule.field)?.type) : at < 0 ? slot.text : slot.text.slice(0, at).trim() || null;
      const end = rule.tail && at >= 0 ? slot.text.slice(at + rule.tail.after.length).trim() : '';
      if (own === null && !end) continue;
      used.add(slot);
      const shaped = rule.cut !== undefined || rule.shape === undefined || rule.shape === lineShape(slot.text);
      if (rule.field && own !== null) putSlot(context, drafts, rule.field, own, slot, shaped, shaped ? { sentence: 'It is set like the line you confirmed.', effect: 1 } : { sentence: 'It is set unlike the line you confirmed.', effect: DOUBT });
      if (rule.tail && end) putSlot(context, drafts, rule.tail.field, end, slot, true, { sentence: `It follows the line's last "${rule.tail.after}", where this book puts this field.`, effect: 1 });
    }
  }
  const description = descriptionField(context.parts);
  const look = context.variant.descriptionLook;
  if (description && look && !drafts.has(description)) {
    let lines = reading.slots.filter((slot) => slot.look === look && !used.has(slot));
    // A book now and then sets a lede in another face of the same style (a slab italic among its
    // sans italics): no line in the description's look, but one styled and coloured like it.
    const [, colour, style] = look.split('|');
    const sameFace = lines.length > 0 || !style;
    if (!sameFace) lines = reading.slots.filter((slot) => !used.has(slot) && slot.look.split('|').slice(1).join('|') === `${colour}|${style}`);
    const contiguous = lines.every((slot, index) => index === 0 || slot.place === (lines[index - 1]?.place ?? -2) + 1);
    if (lines.length) {
      for (const slot of lines) used.add(slot);
      const text = joinSlots(lines);
      drafts.put({
        key: description, value: text, text,
        sources: lines.flatMap((slot) => slot.spans), origin: 'slot', agreed: contiguous && sameFace,
        factors: [
          sameFace ? { sentence: 'It is set in the style of this book\u2019s descriptions, after the name.', effect: 1 } : { sentence: 'It is styled like this book\u2019s descriptions, in another typeface.', effect: DOUBT },
          ...(contiguous ? [] : [{ sentence: 'Its lines are not together.', effect: DOUBT }]),
        ],
      });
    }
  }
  const chipField = context.parts.model.order.find((key) => {
    const field = context.parts.model.fields.get(key);
    return field?.type === 'list' && (field.meaning === 'traits' || /trait|tag/i.test(`${key} ${field.label}`));
  });
  for (const slot of reading.slots) {
    if (used.has(slot)) continue;
    if (slot.chips && chipField && !drafts.has(chipField)) {
      used.add(slot);
      drafts.put({
        key: chipField, value: [...slot.chips], text: slot.text, sources: slot.spans, origin: 'slot', agreed: false,
        factors: [{ sentence: 'The line is a row of separate words in capitals: read as a list.', effect: BELOW_READY }],
      });
      continue;
    }
    unmapped(slot.spans, slot.text);
  }
}

/** Slot lines as one text: a line-end hyphen the book closes up goes, one it keeps stays, else a space. */
export function joinSlots(lines: readonly SlotLine[]): string {
  let out = '';
  lines.forEach((line, index) => {
    const before = lines[index - 1]?.endHyphen ?? null;
    if (!out) out = line.text;
    else if (before === 'join') out = out.replace(/-$/, '') + line.text;
    else if (before !== null && /-$/.test(out)) out += line.text;
    else out += ` ${line.text}`;
  });
  return out;
}
