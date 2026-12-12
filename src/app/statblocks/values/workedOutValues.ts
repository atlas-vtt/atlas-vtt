/**
 * What a Title, Line or Stat works out for the field it is bound to while the note holds no value
 * of it: its pattern's text (`+{level|lookup:proficiency}`), else its fallback's, as the card writes
 * it (`blockDisplay`), so an `@` reference to that field reads what the card shows
 * (`statblockLookup`). The first block of the field the card shows answers. Pure.
 */

import { blockVisibility, evaluateCondition } from '../expressions/conditions';
import { isExpressionError } from '../expressions/errors';
import { renderPattern, type PatternContext } from '../expressions/pattern';
import { parsePatternCached } from '../expressions/patternParse';
import { patternRefs } from '../expressions/patternRefs';
import { headerParts } from '../model/templateHeader';
import { isContainerBlock, type Condition, type FieldKey, type LineBlock, type StatBlock, type StatblockTemplate, type TemplateBlock, type TemplateField, type TitleBlock } from '../model/templateTypes';
import { fieldsShownBy } from '../model/treeQueries';
import { fieldLabels, type ValueReader } from './fieldValues';
import { fillReferences, numberValue } from './fillReferences';
import { namesReference, type FieldLookup } from './references';

type WorkingBlock = TitleBlock | LineBlock | StatBlock;

/** A block that works out its field's value, with the conditions of the sections it stands in. */
interface Working {
  readonly block: WorkingBlock;
  readonly within: readonly Condition[];
}

/** The values a statblock's blocks work out, for the fields the note holds none of. */
export interface WorkedOutValues {
  /** Whether a block works out the field's value. */
  readonly has: (key: FieldKey) => boolean;
  /** What the first block of `key` the card shows works out, reading the note with `reader` and its references with `lookup`. */
  readonly value: (key: FieldKey, reader: ValueReader, lookup: FieldLookup) => string | undefined;
}

/** The field a block works a value out for: a Title's or Stat's, a Line's where it shows one field alone. */
function workedField(block: TemplateBlock): FieldKey | undefined {
  if (block.type === 'title' || block.type === 'stat') return block.field || undefined;
  return block.type === 'line' && block.fields.length === 1 ? block.fields[0] || undefined : undefined;
}

const hasFallback = (block: WorkingBlock): boolean => block.whenEmpty === 'fallback' && Boolean(block.fallback?.trim());

const worksOut = (block: TemplateBlock): block is WorkingBlock =>
  (block.type === 'title' || block.type === 'line' || block.type === 'stat') && (Boolean(block.pattern?.trim()) || hasFallback(block));

/** The blocks that work out each field's value, by field, in reading order. */
function workingBlocks(template: StatblockTemplate): Map<FieldKey, Working[]> {
  const found = new Map<FieldKey, Working[]>();
  const visit = (blocks: readonly TemplateBlock[], within: readonly Condition[]): void => {
    for (const block of blocks) {
      if (isContainerBlock(block)) visit(block.blocks, block.showWhen ? [...within, block.showWhen] : within);
      const key = workedField(block);
      if (key === undefined || !worksOut(block)) continue;
      found.set(key, [...(found.get(key) ?? []), { block, within }]);
    }
  };
  visit(headerParts(template).map((part) => part.block), []);
  visit(template.layout.blocks, []);
  return found;
}

/** A pattern's text; nothing for a blank one, or one that cannot be read, where the card shows the empty field instead. */
function written(pattern: string, reader: ValueReader, context: PatternContext): string | undefined {
  const ast = parsePatternCached(pattern);
  if (isExpressionError(ast)) return undefined;
  const { text } = renderPattern(ast, reader, context);
  return text.trim() === '' ? undefined : text;
}

/** What one block writes while its field is empty, as `blockDisplay` decides it; nothing where the card hides it. */
function shownBy({ block, within }: Working, reader: ValueReader, context: PatternContext): string | undefined {
  if (!within.every((condition) => evaluateCondition(condition, reader))) return undefined;
  // As `visibilityFields`: the fallback's fields never show the block
  const visibility = blockVisibility(block, reader, fieldsShownBy(block, (pattern) => (pattern === block.fallback ? [] : patternRefs(pattern))));
  if (visibility === 'hide') return undefined;
  const own = visibility === 'show' && block.pattern ? written(block.pattern, reader, context) : undefined;
  return own ?? (hasFallback(block) ? written(block.fallback ?? '', reader, context) : undefined);
}

/**
 * `reader` as the card reads values (`withReferencesFilled`): a text that names `@` references with
 * them filled in by `lookup`, a Number field's (`numberKeys`) as its total where it comes to one.
 */
function referencesFilled(reader: ValueReader, numberKeys: ReadonlySet<FieldKey>, lookup: FieldLookup): ValueReader {
  return (ref) => {
    const value = reader(ref);
    if (typeof value !== 'string' || !namesReference(value)) return value;
    const text = fillReferences(value, lookup).text;
    const total = numberKeys.has(ref) ? numberValue(text) : text;
    return typeof total === 'number' ? total : text;
  };
}

export function workedOutValues(template: StatblockTemplate, fields: readonly TemplateField[]): WorkedOutValues {
  const blocks = workingBlocks(template);
  const numberKeys = new Set(fields.filter((field) => field.type === 'number').map((field) => field.key));
  const context: PatternContext = { lookups: template.lookups, labelOf: fieldLabels(fields) };
  return {
    has: (key) => blocks.has(key),
    value: (key, reader, lookup) => {
      const shown = referencesFilled(reader, numberKeys, lookup);
      for (const working of blocks.get(key) ?? []) {
        const text = shownBy(working, shown, context);
        if (text !== undefined) return text;
      }
      return undefined;
    },
  };
}
