// Copies of blocks (Duplicate, a paste) bind fields of their own: a field holds
// the label, type and options, so a copy sharing the original's field would
// change the original with every edit of it.

import { fieldByKey, fieldKeysOf, freeKey } from './fieldKeys';
import { blocksReadingField, keysShownBy, renamedBlock } from './fieldOps';
import { fieldsShownBy, flattenReadingOrder } from './treeQueries';
import type { FieldKey, StatblockTemplate, TemplateBlock, TemplateField } from './templateTypes';

type PlayerSettings = NonNullable<StatblockTemplate['players']>;

/** Where copied blocks' fields are defined: the template they were copied from, or a clip of it. */
export interface FieldSource {
  fields: readonly TemplateField[];
  players?: PlayerSettings;
}

/** The fields copies bring under fresh keys, with the player settings of the fields they copy. */
export interface CopiedFields {
  fields: TemplateField[];
  players: PlayerSettings;
}

export interface OwnFields {
  /** The copy, naming a fresh key wherever it binds a field a block of the template already reads. */
  adopt: (copy: TemplateBlock) => TemplateBlock;
  /** The fields the adopted copies name, to add to the template with them. */
  added: () => CopiedFields;
}

/** The keys a block binds and edits. A Stat's `rollFrom` and a Table's column fields read other blocks' fields. */
function ownKeys(block: TemplateBlock): FieldKey[] {
  if (block.type === 'stat' || block.type === 'scores') return [block.field];
  return fieldsShownBy(block).filter((key) => key !== '');
}

/**
 * Fresh fields for the copies one operation puts into `template`, defined as `source` defines the originals' fields
 * (`hp` → `hp_2`). Copies of one operation share a fresh field where their originals shared the field. A key no block
 * of `template` reads stays, so a paste after its original was removed binds the field, and the notes' values, again.
 */
export function fieldsOfTheirOwn(template: StatblockTemplate, source: FieldSource): OwnFields {
  const fresh = new Map<FieldKey, { key: FieldKey; field: TemplateField }>();
  const taken = new Set([...fieldKeysOf(template.fields), ...fieldKeysOf(source.fields)]);
  const freshKey = (key: FieldKey): FieldKey | null => {
    const known = fresh.get(key);
    if (known) return known.key;
    const field = fieldByKey(source.fields, key);
    if (!field || blocksReadingField(template, key).length === 0) return null;
    const next = freeKey(key.replace(/_\d+$/, ''), taken);
    taken.add(next);
    fresh.set(key, { key: next, field });
    return next;
  };
  const adopt = (copy: TemplateBlock): TemplateBlock => {
    const inside = flattenReadingOrder([copy]);
    for (const key of inside.flatMap(keysShownBy)) taken.add(key);
    return [...new Set(inside.flatMap(ownKeys))].reduce((block, key) => {
      const next = freshKey(key);
      return next ? renamedBlock(block, key, next) : block;
    }, copy);
  };
  const added = (): CopiedFields => {
    const players: PlayerSettings = {};
    const fields = [...fresh.values()].map(({ key, field }): TemplateField => {
      // A meaning names the one field Atlas reads for it (the header's hit points), and a former key reads the
      // original's values in the notes: neither is the copy's.
      const copy: TemplateField = { ...field, key };
      delete copy.formerKeys;
      delete copy.meaning;
      const max = field.tracks?.max === undefined ? undefined : fresh.get(field.tracks.max)?.key;
      if (field.tracks && max) copy.tracks = { ...field.tracks, max };
      const access = source.players?.[field.key];
      if (access !== undefined) players[key] = access;
      return copy;
    });
    return { fields, players };
  };
  return { adopt, added };
}
