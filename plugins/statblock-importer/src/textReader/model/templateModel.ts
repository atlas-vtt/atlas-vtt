import { parsePattern } from '../../atlasModel/statblocks/expressions/patternParse';
import type { PatternNode } from '../../atlasModel/statblocks/expressions/patternTypes';
import type { FieldKey, StatblockTemplate, TemplateBlock, TemplateField } from '../../atlasModel/statblocks/model/templateTypes';

/**
 * What the reading needs to know about a template: its fields in form order, the blocks that show
 * each field with their labels and headings, and the display patterns that write several fields
 * on one line (the pattern readers run them backwards, §6.5).
 */

export interface ShownIn {
  readonly block: string;
  readonly type: TemplateBlock['type'];
  /** A stat's, tag list's, pair list's or track's label; an entry list's, text's or section's heading. */
  readonly words: readonly string[];
  readonly pattern?: string;
  /** Every field the block shows (a line or a pattern may show several). */
  readonly fields: readonly FieldKey[];
}

export interface ScoreTable {
  readonly field: FieldKey;
  readonly slots: readonly string[];
  readonly slotKeys: readonly string[];
  /** Extra columns in order, with the pairs field a column reads (`Save` → `saves`). */
  readonly columns: readonly { readonly label: string; readonly field?: FieldKey; readonly formula?: string }[];
}

export interface TemplateModel {
  readonly template: StatblockTemplate;
  readonly fields: ReadonlyMap<FieldKey, TemplateField>;
  /** Field keys in form order. */
  readonly order: readonly FieldKey[];
  readonly shownIn: ReadonlyMap<FieldKey, readonly ShownIn[]>;
  /** Patterns of blocks that show more than one field or derive parts: what slot lines are read with. */
  readonly linePatterns: readonly ShownIn[];
  readonly scores: readonly ScoreTable[];
  /** Entries fields with the headings that introduce them. */
  readonly entries: readonly FieldKey[];
}

function fieldsOf(block: TemplateBlock): FieldKey[] {
  switch (block.type) {
    case 'line': return block.fields;
    case 'title': case 'stat': case 'tags': case 'pairs': case 'track': case 'image': case 'spells': return [block.field];
    case 'scores': return [block.field, ...(block.columns ?? []).flatMap((column) => (column.field ? [column.field] : []))];
    case 'entries': return block.introField ? [block.field, block.introField] : [block.field];
    case 'text': return block.field ? [block.field] : [];
    case 'section': return block.headingField ? [block.headingField] : [];
    default: return [];
  }
}

function wordsOf(block: TemplateBlock): string[] {
  switch (block.type) {
    case 'stat': case 'tags': case 'pairs': case 'track': return block.label ? [block.label] : [];
    case 'entries': case 'text': case 'spells': return block.heading ? [block.heading] : [];
    default: return [];
  }
}

function patternOf(block: TemplateBlock): string | undefined {
  return block.type === 'line' || block.type === 'stat' || block.type === 'title' ? block.pattern : undefined;
}

function walk(blocks: readonly TemplateBlock[], heading: string | null, visit: (block: TemplateBlock, heading: string | null) => void): void {
  for (const block of blocks) {
    visit(block, heading);
    if (block.type === 'section') walk(block.blocks, block.heading ?? heading, visit);
    else if (block.type === 'row' || block.type === 'tabs') walk(block.blocks, heading, visit);
  }
}

function patternRefs(pattern: string | undefined): string[] {
  if (!pattern) return [];
  const parsed = parsePattern(pattern);
  if (parsed.kind !== 'pattern') return [];
  const refs = (nodes: readonly PatternNode[]): string[] => nodes.flatMap((node) => node.kind === 'refs' ? node.refs : node.kind === 'optional' ? refs(node.nodes) : []);
  return refs(parsed.nodes);
}

export function templateModel(template: StatblockTemplate): TemplateModel {
  const fields = new Map(template.fields.map((field) => [field.key, field]));
  const shownIn = new Map<FieldKey, ShownIn[]>();
  const linePatterns: ShownIn[] = [];
  const scores: ScoreTable[] = [];
  walk(template.layout.blocks, null, (block, heading) => {
    const pattern = patternOf(block);
    const keys = [...new Set([...fieldsOf(block), ...patternRefs(pattern)])].filter((key) => fields.has(key));
    if (!keys.length) return;
    const words = [...wordsOf(block), ...(block.type === 'entries' && heading && !block.heading ? [heading] : [])];
    const shown: ShownIn = { block: block.id, type: block.type, words, ...(pattern ? { pattern } : {}), fields: keys };
    for (const key of keys) shownIn.set(key, [...(shownIn.get(key) ?? []), shown]);
    if (pattern && (keys.length > 1 || /\{=|\|lookup:|\|join:/.test(pattern) || /[^{}\s]/.test(pattern.replace(/\{[^}]*\}/g, '')))) linePatterns.push(shown);
    if (block.type === 'scores') {
      const field = fields.get(block.field);
      const slots = field?.slots ?? [];
      scores.push({
        field: block.field,
        slots,
        slotKeys: slots.map((slot, index) => field?.slotKeys?.[index] ?? slot.toLowerCase()),
        columns: (block.columns ?? []).map((column) => ({ label: column.label ?? '', ...(column.field ? { field: column.field } : {}), ...(column.formula ? { formula: column.formula } : {}) })),
      });
    }
  });
  return {
    template,
    fields,
    order: template.fields.map((field) => field.key),
    shownIn,
    linePatterns,
    scores,
    entries: template.fields.filter((field) => field.type === 'entries').map((field) => field.key),
  };
}
