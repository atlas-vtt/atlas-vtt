/**
 * Parsing the YAML of notes.
 *
 * A note is not Atlas' own text: it may come in a bundle or a shared vault. What the parser
 * costs depends on the text, and a text of anchors and aliases can cost it far more than its
 * length, before any value comes back that could be read within limits. So the text is checked
 * first, in one pass, and only a text within `NOTE_YAML_LIMITS` reaches the parser.
 */

import { parseYaml } from 'obsidian';
import { LineCounter, Parser, YAMLParseError, isScalar, parseDocument, visit, type CST, type Document, type DocumentOptions, type ParseOptions } from 'yaml';

/**
 * The `yaml` library's node guards, node classes and types, for code that edits a note's
 * frontmatter by its source (the statblock patcher). They parse nothing; text reaches the library's
 * parser only through the functions of this file.
 */
export { Document, Scalar, isAlias, isCollection, isMap, isPair, isScalar, isSeq, visit } from 'yaml';
export type { CST, Node, Pair, ToStringOptions, YAMLMap, YAMLSeq } from 'yaml';

export const NOTE_YAML_LIMITS = {
  /**
   * Characters of one text. A creature has a few thousand; a spellcaster's sheet with the text of
   * every spell and feature passes 32 thousand.
   */
  characters: 128 * 1024,
  /** Up to this length a text costs little whatever it holds; a longer one is read by `readLong`. */
  short: 32 * 1024,
  /** Keys of a longer text's one map; of several, as many as cost the same to compare. A sheet's largest has some hundred. */
  keys: 4 * 1024,
  /** Aliases of the anchors of one short text; a longer one may have none. Statblocks use neither. */
  aliases: 16,
} as const;

/** The characters that end the name of an anchor or alias, as the parser reads it. */
const NAME_ENDS = new Set([' ', '\t', '\n', '\r', ',', '[', ']', '{', '}']);
const VERBATIM_TAG_ENDS = new Set(['>', ' ', '\t', '\n', '\r']);
const LINE_BREAKS = new Set(['\n', '\r', '\u0085', '\u2028', '\u2029']);
const BLANKS = new Set([' ', '\t', '\uFEFF']);
/** After one of these a node may start: an entry, a key, a value, or an item of a flow list or map. */
const NODE_OPENERS = new Set(['-', '?', ':', ',', '[', '{']);

/** Where the name that starts at `from` ends. */
function nameEnd(text: string, from: number): number {
  let end = from;
  while (end < text.length && !NAME_ENDS.has(text.charAt(end))) end += 1;
  return end;
}

/**
 * Where the tag that starts at `index` ends, as the parser reads it. A tag written out in full
 * (`!<…>`) runs to its `>` and may hold the characters that end a name; a short one ends no later
 * than a name does.
 */
function tagEnd(text: string, index: number): number {
  if (text.charAt(index + 1) !== '<') return nameEnd(text, index + 1);
  let end = index + 2;
  while (end < text.length && !VERBATIM_TAG_ENDS.has(text.charAt(end))) end += 1;
  return text.charAt(end) === '>' ? end + 1 : end;
}

/**
 * How many aliases (`*name`) of its own anchors (`&name`) a YAML text may hold. The parser takes
 * `&` and `*` for one only where a node may start: at the start of a line, after an indicator
 * (`- `, `? `, `: `, `[`, `{`, `,`) and after a tag or an anchor. Every such place is read here,
 * so the parser never finds an anchor or an alias this does not. It may find fewer: inside a
 * quoted or a block text the same characters are text, and telling those apart would take the
 * parser itself. An alias counts only where an anchor of its name is in the text, since no other
 * can be followed. So emphasis and ampersands count for nothing: in running text they follow a
 * word (`a *word*`, `D&D`, `1d4 & more`), and where they open a line or follow a comma they
 * would have to name each other (`&c.` and `*Hit:*` do not).
 */
export function aliasesOfAnchors(text: string): number {
  const anchors = new Set<string>();
  const aliases: string[] = [];
  let nodeMayStart = true;

  for (let index = 0; index < text.length; index++) {
    const character = text.charAt(index);
    if (LINE_BREAKS.has(character)) {
      nodeMayStart = true;
    } else if (BLANKS.has(character)) {
      // Keeps what came before it.
    } else if (nodeMayStart && character === '!') {
      // A tag is passed over: the node still starts after it.
      index = tagEnd(text, index) - 1;
    } else if (nodeMayStart && (character === '&' || character === '*')) {
      const end = nameEnd(text, index + 1);
      const name = text.slice(index + 1, end);
      if (name !== '' && character === '&') anchors.add(name);
      if (name !== '' && character === '*') aliases.push(name);
      index = end - 1;
    } else {
      nodeMayStart = NODE_OPENERS.has(character);
    }
  }
  return aliases.filter((name) => anchors.has(name)).length;
}

/** Whether a text's length and aliases are within `NOTE_YAML_LIMITS`; `readLong` tells the rest. */
function withinNoteYamlLimits(text: string): boolean {
  const aliases = text.length > NOTE_YAML_LIMITS.short ? 0 : NOTE_YAML_LIMITS.aliases;
  return text.length <= NOTE_YAML_LIMITS.characters && aliasesOfAnchors(text) <= aliases;
}

/**
 * The document of a long text, at a cost that grows with its length; null for one that is more than
 * plain YAML: another version of it, a tag beyond its own core, a list or map as a key, or more keys
 * than `NOTE_YAML_LIMITS.keys` allows. Those are what a parser spends seconds on, and no statblock has them. By itself it also
 * compares every key of a map with the ones before it and reads the line of every error again. Both
 * are switched off here: a key held twice is found in one pass, and only the first error, the one
 * that is told, gets its line.
 */
function readLong(text: string, options?: ParseOptions & DocumentOptions): Document.Parsed | null {
  // The parser takes a line for a directive also behind a byte order mark.
  if (/^\uFEFF*%YAML/m.test(text) || options?.version === '1.1') return null;
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { ...options, resolveKnownTags: false, uniqueKeys: false, prettyErrors: false, lineCounter });
  // A text with errors is refused for them: its tags and maps need no look.
  if (doc.errors.length === 0) {
    if (doc.warnings.length > 0) return null;
    let compared = 0;
    let plainKeys = true;
    visit(doc, {
      Map(_key, map) {
        compared += map.items.length ** 2;
        plainKeys &&= map.items.every(({ key }) => isScalar(key));
        const seen = new Set<unknown>();
        const twice = map.items.find(({ key }) => isScalar(key) && (seen.has(key.value) || !seen.add(key.value)))?.key;
        if (isScalar(twice)) doc.errors.push(new YAMLParseError([twice.range?.[0] ?? 0, twice.range?.[1] ?? 0], 'DUPLICATE_KEY', 'Map keys must be unique'));
        return twice ? visit.BREAK : undefined;
      },
    });
    if (!plainKeys || compared > NOTE_YAML_LIMITS.keys ** 2) return null;
  }
  const [first] = doc.errors;
  if (first) first.linePos = [lineCounter.linePos(first.pos[0])];
  return doc;
}

/**
 * Parses YAML that a note, a base or a bundle holds: the one way such text reaches the parser.
 * A text beyond `NOTE_YAML_LIMITS` is refused as a text that is no YAML is: this throws, and the
 * caller does what it does for any text it cannot parse. Obsidian's parser takes no options, so a
 * long text reaches it only once it is known to be plain YAML without errors.
 */
export function parseNoteYaml(text: string): unknown {
  const checked = text.length > NOTE_YAML_LIMITS.short ? parseNoteYamlDocument(text) : undefined;
  if (checked === null || !withinNoteYamlLimits(text)) throw new Error('The text is beyond what Atlas reads as YAML.');
  if (checked?.errors[0]) throw checked.errors[0];
  return parseYaml(text);
}

/** The document a text parses to, its nodes, source tokens and errors; null for a text beyond what Atlas reads as YAML, or nested too deep to read. */
export function parseNoteYamlDocument(text: string, options?: ParseOptions & DocumentOptions): Document.Parsed | null {
  if (!withinNoteYamlLimits(text)) return null;
  try {
    return text.length > NOTE_YAML_LIMITS.short ? readLong(text, options) : parseDocument(text, options);
  } catch {
    // Lists in lists in lists, thousands deep: the parser ran out of stack.
    return null;
  }
}

/** The text's top-level source tokens. Reading tokens follows no alias, so it needs no limits. */
export function noteYamlTokens(text: string): CST.Token[] {
  return [...new Parser().parse(text)];
}
