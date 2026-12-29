import type { BookLine } from '../detect/detectTypes';
import type { BoxPart } from '../textReader/teach/boxes/boxTypes';
import { evidenceOf, textOf } from './bookEvidence';
import { withDoubts } from './doubts';
import { flowsOf } from './frameColumns';
import { wordsIn } from './frameFit';
import { namesOf, nameTails, withoutName, type NameAt } from './frameNames';
import { frameRows, type GlyphsOf, type Row, type Word } from './frameWords';
import { draftsOf, withoutTails } from './readItems';
import { itemOf, itemsOf, kindLabels } from './schemaItems';
import type { SchemaBlock, SchemaItem, TokenValues } from './schemaTypes';
import { tokensOf } from './tokenValues';
import { shapeOf, valueParts, type PropertyShape } from './valueParts';

/** The statblocks of one kind read by what they print: their name, and one schema of labels, entries and lines for all of them. */

export interface SchemaRead {
  readonly blocks: readonly SchemaBlock[];
  /** Per statblock what a token takes from it. */
  readonly tokens: readonly TokenValues[];
}

export interface SchemaFrame { readonly parts: readonly BoxPart[] }

/** A bullet drawn as a letter of a font that draws nothing else is a mark, not a word. */
function withoutLetterMarks(rows: readonly (readonly Row[])[]): Row[][] {
  const faces = new Map<string, Map<string, number>>();
  for (const word of rows.flat().flatMap((row) => row.words)) {
    const seen = faces.get(word.face) ?? new Map<string, number>();
    seen.set(word.text, (seen.get(word.text) ?? 0) + 1);
    faces.set(word.face, seen);
  }
  const marks = new Set([...faces].filter(([, seen]) => seen.size <= 2 && [...seen].every(([text]) => text.length === 1) && [...seen.values()].some((count) => count >= 3)).map(([face]) => face));
  if (marks.size === 0) return rows.map((own) => [...own]);
  return rows.map((own) => own.map((row) => ({ ...row, words: row.words.map((word) => (marks.has(word.face) ? { ...word, symbol: true } : word)) })));
}


function nameItems(name: NameAt | null, cut: (name: NameAt) => { name: Word[]; tails: Word[][] }): SchemaItem[] {
  if (!name) return [];
  const { name: words, tails } = cut(name);
  // A number in a list, or a mark, before the name is no part of it.
  const spelled = textOf(words).replace(/^(\d+\s*[.)]|[\u2022*])\s*(?=\p{L})/u, '');
  return [
    itemOf({ kind: 'name', property: 'name', value: spelled, words, doubt: words.length === 0 ? 'no name' : null }),
    ...tails.map((tail, index) => itemOf({ kind: 'text', property: `text:name:${index}`, value: textOf(tail), words: tail })),
  ];
}

export function readSchema(lines: readonly BookLine[], frames: readonly SchemaFrame[], glyphs: GlyphsOf): SchemaRead {
  const flows = withoutLetterMarks(wordsIn(lines, frames, glyphs).map(frameRows)).map((rows) => flowsOf(rows));
  const names = namesOf(flows);
  const bodies = flows.map((own, at) => withoutName(own, names[at] ?? null));
  const evidence = evidenceOf(bodies);
  const drafts = withoutTails(bodies.map((own) => draftsOf(own, evidence)));
  const labels = kindLabels(drafts);
  const cut = nameTails(names);
  const blocks = withDoubts(withParts(drafts.map((own, at) => [...nameItems(names[at] ?? null, cut), ...itemsOf(own, labels)])));
  return { blocks, tokens: tokensOf(blocks) };
}

function withParts(blocks: readonly (readonly SchemaItem[])[]): SchemaBlock[] {
  const values = new Map<string, string[]>();
  for (const own of blocks) for (const each of own) if (each.kind === 'value' || each.kind === 'text') values.set(each.property, [...(values.get(each.property) ?? []), each.value]);
  const shapes = new Map<string, PropertyShape>([...values].map(([property, own]) => [property, shapeOf(own)]));
  return blocks.map((own) => ({ items: own.map((each) => {
    if (each.parts.length > 0) return each;
    const shape = shapes.get(each.property);
    if (!shape && each.kind === 'entry' && each.value.length <= 60) return { ...each, parts: valueParts(each.value, shapeOf([each.value])) };
    // "d4 guards": how many, then who.
    const counted = each.kind === 'name' ? /^(\d*d?\d+)\s+(\p{L}.*)$/u.exec(each.value) : null;
    if (counted?.[1] && counted[2]) return { ...each, parts: [{ label: null, value: counted[1] }, { label: null, value: counted[2] }] };
    return shape ? { ...each, parts: valueParts(each.value, shape), doubt: each.doubt ?? (shape.odd(each.value) ? 'unlike its siblings' : null) } : each;
  }) }));
}

