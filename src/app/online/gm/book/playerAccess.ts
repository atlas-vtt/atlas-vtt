import type { FieldRecord } from '../../../statblocks/values/fieldValues';
import { isExpressionError } from '../../../statblocks/expressions/errors';
import { parsePatternCached } from '../../../statblocks/expressions/patternParse';
import { patternRefs } from '../../../statblocks/expressions/patternRefs';
import { abilityFieldKeys } from '../../../statblocks/model/abilityParts';
import { fieldByKey } from '../../../statblocks/model/fieldKeys';
import { keysShownBy } from '../../../statblocks/model/fieldOps';
import { defaultPlayerAccess } from '../../../statblocks/model/playerSettings';
import type { ResolvedStatblock } from '../../../statblocks/model/resolvedTypes';
import { displayNameKey, headerKey, withHeaderFields } from '../../../statblocks/model/templateHeader';
import { boundField, flattenReadingOrder } from '../../../statblocks/model/treeQueries';
import {
  isContainerBlock, isPlayerAccess, type FieldKey, type LineBlock, type PlayerAccess, type StatBlock, type StatblockTemplate, type TemplateBlock, type TemplateField, type TitleBlock,
} from '../../../statblocks/model/templateTypes';
import { valueForPlayers } from './valueForPlayers.ts';

/** How much each setting lets a player do; the stricter of two wins where one block shows several fields. */
const RANK: Readonly<Record<PlayerAccess, number>> = { edit: 2, read: 1, hidden: 0 };

/** The stricter of two settings. */
export function stricter(a: PlayerAccess, b: PlayerAccess): PlayerAccess {
  return RANK[a] <= RANK[b] ? a : b;
}

/** The laxer of two settings. */
function laxer(a: PlayerAccess, b: PlayerAccess): PlayerAccess {
  return RANK[a] >= RANK[b] ? a : b;
}

/** The fields whose value a player only ever reads, whatever the template says: the name the header shows and the token art. */
function isFixedRead(template: StatblockTemplate, field: TemplateField): boolean {
  const fixed = [headerKey(template.fields, 'name'), headerKey(template.fields, 'token'), displayNameKey(template.fields)];
  return fixed.includes(field.key) || field.type === 'image';
}

/**
 * The setting the template stores for a field: under its key, else under one it had before a rename,
 * newest first. A setting this Atlas does not know (of a newer one) is read as `hidden`, so a
 * stricter setting it cannot read never shows a field.
 */
function storedAccess(template: StatblockTemplate, field: TemplateField): PlayerAccess | undefined {
  const players = template.players;
  if (!players) return undefined;
  for (const key of [field.key, ...(field.formerKeys ?? [])]) {
    if (!Object.hasOwn(players, key)) continue;
    const stored = players[key];
    return isPlayerAccess(stored) ? stored : 'hidden';
  }
  return undefined;
}

/**
 * What a player may do with one field of their own character's statblock. By default they change
 * every value, and every ability of a list; a spell list in Fantasy Statblocks' shape they only read
 * (or not at all); the name and the token art they always read. A template stores only where it
 * differs from that (`StatblockTemplate.players`). A key the template names nowhere is hidden: the
 * note may hold anything, and a player gets only what the template shows.
 */
export function playerAccess(template: StatblockTemplate, key: FieldKey): PlayerAccess {
  const field = fieldByKey(template.fields, key);
  if (!field) return 'hidden';
  if (isFixedRead(template, field)) return 'read';
  const stored = storedAccess(template, field);
  if (field.type === 'spells') return stored === 'hidden' ? 'hidden' : 'read';
  return stored ?? defaultPlayerAccess(field);
}

/** What the note holds for a field, under its key and those it had before a rename. */
const storedValues = (record: FieldRecord, { key, formerKeys = [] }: TemplateField): (readonly [string, unknown])[] =>
  [key, ...formerKeys].filter((each) => Object.hasOwn(record, each)).map((each) => [each, record[each]]);

/**
 * A character's statblock as its player may change it: a value that holds a comment of the GM's is
 * theirs to read alone, whatever the template says. An edit sends the value back as they were shown
 * it and would write the comment away. Whoever draws, offers or checks an edit reads the template
 * from here.
 */
export function withCommentsKept(resolved: ResolvedStatblock): ResolvedStatblock {
  const { template, fields: record } = resolved;
  if (template === null) return resolved;
  const kept = withHeaderFields(template).fields.filter((field) => playerAccess(template, field.key) === 'edit'
    && storedValues(record, field).some(([, value]) => valueForPlayers(value, field.label) !== value));
  if (kept.length === 0) return resolved;
  return { ...resolved, template: { ...template, players: { ...template.players, ...Object.fromEntries(kept.map(({ key }) => [key, 'read'])) } } };
}

/** The hidden fields among some keys: those the player may not see, and keys the template names nowhere. */
const hiddenAmong = (template: StatblockTemplate, keys: readonly FieldKey[]): boolean => keys.some((key) => playerAccess(template, key) === 'hidden');

/**
 * A block as a player is shown it: without the parts that read a field hidden from them and that it
 * reads whole without, which are the text standing in for an empty value, a Table's worked-out rows,
 * what a Value rolls from and a list's intro. They are left out, never worked out: a number made from
 * a hidden one tells of it. What its own text reads is not touched (`readsHiddenField`).
 */
export function playersBlock<T extends TemplateBlock>(template: StatblockTemplate, block: T): T {
  const shown: TemplateBlock = { ...block };
  if (shown.fallback !== undefined && hiddenAmong(template, patternRefs(shown.fallback))) {
    delete shown.fallback;
    if (shown.whenEmpty === 'fallback') delete shown.whenEmpty;
  }
  if (shown.type === 'scores' && shown.columns !== undefined) {
    const { type, field, orientation, columns } = shown;
    shown.columns = columns.filter((column) => !hiddenAmong(template, keysShownBy({ id: shown.id, type, field, orientation, columns: [column] }).filter((key) => key !== field)));
  } else if (shown.type === 'stat' && shown.rollFrom !== undefined && hiddenAmong(template, [shown.rollFrom])) delete shown.rollFrom;
  else if (shown.type === 'entries' && shown.introField !== undefined && hiddenAmong(template, [shown.introField])) delete shown.introField;
  else if (shown.type === 'tabs' && abilityFieldKeys(shown).length > 0) {
    shown.blocks = shown.blocks.map((tab) => (tab.type === 'section' ? { ...tab, blocks: tab.blocks.map((list) => playersBlock(template, list)) } : tab));
  }
  return shown as T;
}

/**
 * Whether a block's own text reads a field the player may not see: its fields, the fields its
 * pattern refers to, a Section's heading field. The parts it reads whole without are not among them
 * (`playersBlock`). Its condition (`showWhen`) is not among them:
 * the GM works it out, and only whether the block shows reaches the player.
 */
export function readsHiddenField(template: StatblockTemplate, block: TemplateBlock): boolean {
  return hiddenAmong(template, keysShownBy(playersBlock(template, block)));
}

/** The fields a tile itself shows, whose setting is the tile's own. */
function boundKeys(block: TemplateBlock): readonly FieldKey[] {
  if (block.type === 'line' || block.type === 'metric') return block.fields.filter((key) => key !== '');
  const key = boundField(block);
  return key === undefined || key === '' ? [] : [key];
}

/**
 * The hidden values a tile players see is worked out from, and whether they miss the whole of it or
 * only the parts that read them (`playersBlock`). None for a tile hidden by its own setting, or that
 * reads nothing hidden: what the GM hid on purpose needs no word.
 */
export function hiddenReads(template: StatblockTemplate, block: TemplateBlock): { readonly keys: readonly FieldKey[]; readonly whole: boolean } {
  if (isContainerBlock(block) && abilityFieldKeys(block).length === 0) return { keys: [], whole: false };
  const lists = block.type === 'tabs' ? flattenReadingOrder(block.blocks) : [block];
  const own = new Set([...abilityFieldKeys(block), ...boundKeys(block)]);
  if (own.size > 0 && [...own].every((key) => playerAccess(template, key) === 'hidden')) return { keys: [], whole: false };
  const keys = [...new Set(lists.flatMap(keysShownBy))].filter((key) => key !== '' && playerAccess(template, key) === 'hidden' && !(block.type === 'metric' && own.has(key)));
  return { keys, whole: keys.length > 0 && blockAccess(template, block) === 'hidden' };
}

/** Whether a pattern writes one field as it holds it and nothing else (`{hp}`): no text, filter, lookup, formula or other field. */
function writesOnly(pattern: string, key: FieldKey): boolean {
  const ast = parsePatternCached(pattern);
  if (isExpressionError(ast) || ast.nodes.length !== 1) return false;
  const [node] = ast.nodes;
  return node?.kind === 'refs' && node.filters.length === 0 && node.refs.length === 1 && node.refs[0] === key;
}

/**
 * Whether a Title, Line or Stat shows one field's own value, which the player may then change: a
 * Line of several fields, or a pattern that works its text out (a lookup, a formula, text around
 * the value), shows something else, and offering the field would put its raw value in its place.
 */
function showsOwnValue(block: TitleBlock | LineBlock | StatBlock): boolean {
  const key = block.type === 'line' ? (block.fields.length === 1 ? block.fields[0] : undefined) : block.field;
  return key !== undefined && (block.pattern === undefined || writesOnly(block.pattern, key));
}

/**
 * What a player may do with what a block shows. A block whose text reads a hidden field
 * (`readsHiddenField`) is hidden whole. An Abilities component (a list, or a list split into tabs)
 * is set for all its lists at once, so the strictest of them decides; a Track bound to a token
 * resource is only read here, since the player changes it as that resource; a Title, Line or Stat
 * that shows anything but one field's own value (`showsOwnValue`) is read as worked out. A Metric shows wherever one of its numbers
 * does, each number set on its own (and a hidden one left out). A container is read: what it holds is decided block by block, and a Section's heading
 * field is left out where it is hidden. Values a block works out by itself (a fallback, a Table's
 * worked-out row) have no field and are never changed.
 */
export function blockAccess(template: StatblockTemplate, block: TemplateBlock): PlayerAccess {
  if (block.type === 'script' || block.type === 'opaque') return 'hidden';
  const lists = abilityFieldKeys(block);
  if (lists.length > 0) {
    const shown = block.type === 'tabs' ? flattenReadingOrder(block.blocks) : [block];
    return shown.some((each) => readsHiddenField(template, each)) ? 'hidden' : lists.map((key) => playerAccess(template, key)).reduce(stricter);
  }
  if (isContainerBlock(block) || block.type === 'heading' || block.type === 'divider') return 'read';
  if (block.type === 'metric') {
    return block.fields.filter((key) => key !== '').map((key) => playerAccess(template, key)).reduce(laxer, 'hidden');
  }
  if (readsHiddenField(template, block)) return 'hidden';
  switch (block.type) {
    case 'title': case 'line': case 'stat': {
      const keys = block.type === 'line' ? block.fields : [block.field];
      const access = keys.map((key) => playerAccess(template, key)).reduce(stricter, 'edit');
      return showsOwnValue(block) ? access : stricter(access, 'read');
    }
    case 'track': return block.resource === undefined ? playerAccess(template, block.field) : stricter(playerAccess(template, block.field), 'read');
    case 'text': return block.field === undefined ? 'read' : playerAccess(template, block.field);
    default: return playerAccess(template, block.field);
  }
}

/**
 * The note's values a player may see: those of the template's fields (by their key or one they had
 * before a rename) that are not hidden from players, without the GM's comments in them. Everything
 * else the note holds (its other keys, tags, aliases, the template it names) is never read for them.
 */
export function shownRecord(record: FieldRecord, template: StatblockTemplate, fields: readonly TemplateField[]): FieldRecord {
  const shown = fields.filter((field) => playerAccess(template, field.key) !== 'hidden');
  return Object.fromEntries(shown.flatMap((field) => storedValues(record, field).map(([key, value]) => [key, valueForPlayers(value, field.label)])));
}
