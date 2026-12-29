import { blockIdSource, newTemplateId, type RandomSource } from '../atlasModel/statblocks/model/templateIds';
import { TEMPLATE_FORMAT, TEMPLATE_VERSION, type EntryShape, type FieldValue, type StatblockTemplate, type TemplateBlock, type TemplateField } from '../atlasModel/statblocks/model/templateTypes';
import { headerRow, nameField, portraitField } from '../atlasModel/statblocks/presets/presetParts';
import { blockFor, fieldTypeOf } from '../scanJob/templateDraft';
import { isHeading, isList, type PropertyPlan, type ScoreTable } from './propertyPlan';
import type { SchemaBlock } from './schemaTypes';
import { tableProperty } from './templateKeys';
import { cellKey, slotKeyOf } from './writeStatblock';

/** The template of one kind of statblock: the labels the book prints, in its order, under its headings. */

interface Made { readonly fields: readonly TemplateField[]; readonly blocks: readonly TemplateBlock[] }

/** The columns of a printed table of entries ("Weapon  %  Damage"), as the parts each entry shows before its text. */
function entryShape(property: string, blocks: readonly SchemaBlock[], plan: PropertyPlan): EntryShape | undefined {
  const parts = blocks.flatMap((block) => block.items).filter((item) => item.kind === 'entry' && item.table !== undefined && plan.homeOf(item) === property).flatMap((item) => item.parts);
  const extras = [...new Map(parts.map((part) => [cellKey(part.label ?? ''), { key: cellKey(part.label ?? ''), label: part.label ?? '', type: 'text' as const }])).values()];
  return extras.length > 0 ? { extras } : undefined;
}

export function kindTemplate(name: string, blocks: readonly SchemaBlock[], values: readonly Readonly<Record<string, FieldValue>>[], plan: PropertyPlan, keys: ReadonlyMap<string, string>, random: RandomSource): StatblockTemplate {
  const nextId = blockIdSource([], random);
  const keyFor = (property: string): string => keys.get(property) ?? 'field';
  const drawn = new Set<string>();

  const scoresOf = (table: ScoreTable): Made => {
    const labels = table.slots.map((slot) => slot.label.replace(/[.:]$/, ''));
    const field: TemplateField = { key: keyFor(tableProperty(table)), label: '', type: 'scores', slots: labels, slotKeys: table.slots.map((_, slot) => slotKeyOf(table, slot)) };
    const beside = Array.from({ length: table.columns - 1 }, (_, at) => ({ key: keyFor(tableProperty(table, at + 1)), signed: table.signed[at + 1] === true }));
    return {
      fields: [field, ...beside.map(({ key }): TemplateField => ({ key, label: '', type: 'pairs' }))],
      blocks: [{
        id: nextId(), type: 'scores', field: field.key, ...(table.signed[0] ? { display: 'signed' as const } : {}),
        ...(beside.length > 0 ? { orientation: 'table' as const, perLine: 3, columns: beside.map(({ key, signed }) => ({ label: '', field: key, display: signed ? 'signed' as const : 'plain' as const })) } : { orientation: 'row' as const }),
      }],
    };
  };

  /** The heading that stands over a list on the page is the list's own. */
  const listOver = (heading: string): boolean => plan.order.includes(heading.replace(/^heading:/, 'entries:'));

  const madeOf = (property: string): Made => {
    if (isHeading(property)) return { fields: [], blocks: listOver(property) ? [] : [{ id: nextId(), type: 'heading', text: plan.labels.get(property) ?? '', level: 'minor' }] };
    const table = plan.scores.get(property);
    if (table) {
      if (drawn.has(table.id)) return { fields: [], blocks: [] };
      drawn.add(table.id);
      return scoresOf(table);
    }
    const key = keyFor(property);
    const label = plan.labels.get(property) ?? '';
    const shape = isList(property) ? entryShape(property, blocks, plan) : undefined;
    const field: TemplateField = { key, label, type: isList(property) ? 'entries' : fieldTypeOf(values.flatMap((each) => each[key] ?? [])), ...(shape ? { entry: shape } : {}) };
    const id = nextId();
    if (isList(property)) return { fields: [field], blocks: [{ id, type: 'entries', field: key, ...(label ? { heading: label } : {}) }] };
    const pairs = plan.pairs.get(property);
    if (pairs) return { fields: [{ key, label, type: 'pairs' }], blocks: [{ id, type: 'pairs', field: key, label, display: pairs.signed ? 'signed' : 'plain' }] };
    // A line the book gives no label shows as the line it is.
    return { fields: [field], blocks: [label ? blockFor(field, id) : { id, type: 'text', field: key }] };
  };

  const header = headerRow({ row: nextId(), section: nextId(), image: nextId() }, [{ id: nextId(), type: 'title', field: 'name', level: 1 }]);
  const divider: TemplateBlock = { id: nextId(), type: 'divider' };
  const made = plan.order.map(madeOf);
  return {
    format: TEMPLATE_FORMAT, version: TEMPLATE_VERSION, id: newTemplateId(name, random),
    fields: [nameField(), portraitField(), ...made.flatMap((each) => each.fields)],
    layout: { maxColumns: 2, blocks: [header, divider, ...made.flatMap((each) => each.blocks)] },
  };
}

