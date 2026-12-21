import { renderPattern } from '../../atlasModel/statblocks/expressions/pattern';
import { parsePatternCached } from '../../atlasModel/statblocks/expressions/patternParse';
import type { PatternNode } from '../../atlasModel/statblocks/expressions/patternTypes';
import type { FieldKey, FieldValue, TemplateField } from '../../atlasModel/statblocks/model/templateTypes';
import { coerce } from '../../atlasModel/statblocks/values/valueCoercion';
import { norm } from '../../detect/textNorm';

/**
 * Pattern readers (§6.5): a template's display pattern run backwards. Literals anchor, `{field}`
 * is a capture typed by its field, `[…]` is optional, and every derived part (a formula, a lookup,
 * a field shown twice) is read only to be checked: the values read are written back through
 * Atlas's own `renderPattern`, and the reading counts as checked when that gives the printed text
 * again. Filters with an inverse (`signed`, `join`, `upper`, `lower`) are inverted; any other makes
 * the reader decline. A reader reads a whole value or nothing.
 */

/** Values longer than this are never read by a pattern (runaway backtracking, and no line is that long). */
const MAX_TEXT = 400;
/** A pattern with more free-text captures than this is no reader. */
const MAX_TEXT_CAPTURES = 6;

export const NUMBER = String.raw`[+\-\u2212\u2013]?\d[\d,]*(?:\.\d+)?`;
export const DICE = String.raw`\d*\s*d\s*\d+(?:\s*[+\-\u2212\u2013]\s*\d+)*`;
export const RATING = String.raw`[+\-\u2212]?\d+(?:\/\d+)?\*?(?:[+\-]\d+)?|[\u00bc\u00bd\u00be]`;
/** Nothing of a word goes on after a choice option. */
const WORD_END = String.raw`(?![\p{L}\p{N}])`;

type Capture =
  | { readonly kind: 'field'; readonly key: FieldKey }
  | { readonly kind: 'join'; readonly keys: readonly FieldKey[]; readonly separator: string }
  | { readonly kind: 'derived' };

export interface ReaderResult {
  /** Values by field, coerced to their field's type. */
  readonly values: Readonly<Record<FieldKey, FieldValue>>;
  /** The printed text each value came from. */
  readonly texts: Readonly<Record<FieldKey, string>>;
  /** Writing the values back through the pattern gives the printed text (derived parts agree). */
  readonly checked: boolean;
  /** The pattern holds derived parts that were checked. */
  readonly derived: boolean;
  /** A join read one part only: which field it belongs to is a guess. */
  readonly ambiguous: boolean;
}

export interface PatternReader {
  readonly pattern: string;
  readonly fields: readonly FieldKey[];
  /** The pattern has literal text to anchor on (a lone `{kind}` reads any line). */
  readonly anchored: boolean;
  read(text: string): ReaderResult | null;
}

function escapeLiteral(text: string): string {
  return text.split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join(String.raw`\s*`);
}

function captureFor(field: TemplateField | undefined, signed: boolean): string {
  if (!field) return '.+?';
  if (signed || field.type === 'number') return NUMBER;
  if (field.type === 'dice') return DICE;
  if (field.type === 'rating') return RATING;
  if (field.type === 'choice' && field.options?.length) {
    const options = [...field.options].sort((a, b) => b.length - a.length).map(escapeLiteral).join('|');
    // An option is a whole word: "Small" never reads the start of "Smaller". Literals between captures
    // allow a missing space (`escapeLiteral`), so without this the option ended inside a word.
    const one = `(?:${options})${WORD_END}`;
    return field.open ? `${one}(?:\\s+or\\s+${one})*|[^\\s,()]+` : `${one}(?:\\s+or\\s+${one})*`;
  }
  return '.+?';
}

interface Compiled {
  source: string;
  captures: Capture[];
  textCaptures: number;
  derived: boolean;
  anchored: boolean;
}

function compileNodes(nodes: readonly PatternNode[], fields: ReadonlyMap<FieldKey, TemplateField>, seen: Set<FieldKey>, out: Compiled): boolean {
  for (const node of nodes) {
    if (node.kind === 'text') {
      if (node.text.trim()) out.anchored = true;
      out.source += escapeLiteral(node.text);
    } else if (node.kind === 'optional') {
      out.source += '(?:';
      if (!compileNodes(node.nodes, fields, seen, out)) return false;
      out.source += ')?';
    } else if (node.kind === 'formula') {
      out.source += `(${NUMBER})`;
      out.captures.push({ kind: 'derived' });
      out.derived = true;
    } else {
      const names = node.filters.map((filter) => filter.name);
      if (node.refs.some((ref) => ref.includes('.')) || names.some((name) => name === 'count' || name === 'avg')) return false;
      const join = node.filters.find((filter) => filter.name === 'join');
      if (node.refs.length > 1) {
        if (!join || join.name !== 'join' || node.refs.some((ref) => seen.has(ref))) return false;
        const separator = join.text.trim();
        out.source += `(.+?)(?:\\s*${escapeLiteral(separator)}\\s*(.+?))?`;
        out.captures.push({ kind: 'join', keys: node.refs, separator });
        out.textCaptures += 2;
        node.refs.forEach((ref) => seen.add(ref));
        continue;
      }
      const key = node.refs[0] ?? '';
      if (seen.has(key) || names.includes('lookup')) {
        out.source += '(.+?)';
        out.captures.push({ kind: 'derived' });
        out.derived = true;
        continue;
      }
      seen.add(key);
      const capture = captureFor(fields.get(key), names.includes('signed'));
      if (capture === '.+?') out.textCaptures++;
      out.source += `(${capture})`;
      out.captures.push({ kind: 'field', key });
    }
  }
  return true;
}

function compareKey(text: string): string {
  return norm(text).toLowerCase().replace(/\s+/g, '');
}

/** Turns a signed reading back into the number it shows: "+3" → 3, "\u22122" → -2. */
function unsign(text: string): string {
  return text.replace(/^[\u2212\u2013]/, '-').replace(/^\+/, '').replace(/,/g, '');
}

export function compileReader(pattern: string, fields: ReadonlyMap<FieldKey, TemplateField>, lookups?: Readonly<Record<string, Readonly<Record<string, string>>>>): PatternReader | null {
  const ast = parsePatternCached(pattern);
  if (!('nodes' in ast)) return null;
  const compiled: Compiled = { source: '', captures: [], textCaptures: 0, derived: false, anchored: false };
  if (!compileNodes(ast.nodes, fields, new Set(), compiled) || compiled.textCaptures > MAX_TEXT_CAPTURES) return null;
  const regex = new RegExp(`^\\s*${compiled.source}\\s*$`, 'iu');
  const keys = compiled.captures.flatMap((capture) => (capture.kind === 'field' ? [capture.key] : capture.kind === 'join' ? [...capture.keys] : []));
  return {
    pattern,
    fields: keys,
    anchored: compiled.anchored,
    read(text: string): ReaderResult | null {
      if (text.length > MAX_TEXT) return null;
      const match = regex.exec(text);
      if (!match) return null;
      const values: Record<FieldKey, FieldValue> = {};
      const texts: Record<FieldKey, string> = {};
      let ambiguous = false;
      const put = (key: FieldKey, raw: string): boolean => {
        const field = fields.get(key);
        const cleaned = field?.type === 'number' || field?.type === 'rating' ? unsign(raw.trim()) : raw.trim();
        const result = coerce(field?.type ?? 'text', cleaned, field);
        if (!result.ok || result.value === undefined) return false;
        values[key] = result.value;
        texts[key] = raw.trim();
        return true;
      };
      for (let index = 0; index < compiled.captures.length; index++) {
        const capture = compiled.captures[index];
        const raw = match[index + 1];
        if (!capture || raw === undefined || capture.kind === 'derived') continue;
        if (capture.kind === 'field') {
          if (!put(capture.key, raw)) return null;
        } else {
          const second = match[index + 2];
          const [a, b] = capture.keys;
          if (a === undefined) return null;
          if (!put(a, raw)) return null;
          if (second !== undefined && b !== undefined) {
            if (!put(b, second)) return null;
          } else ambiguous = true;
          index++;
        }
      }
      if (!Object.keys(values).length) return null;
      const rendered = renderPattern(ast, (ref) => values[ref], { lookups });
      return { values, texts, checked: compareKey(rendered.text) === compareKey(text), derived: compiled.derived, ambiguous };
    },
  };
}
