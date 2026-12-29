import type { BookLine } from '../detect/detectTypes';
import type { BoxPart } from '../textReader/teach/boxes/boxTypes';
import { evidenceOf } from './bookEvidence';
import { corrected } from './corrections/applyCorrections';
import { chosenRoles, withTyped } from './corrections/saidValues';
import { withDoubts } from './doubts';
import { flowsOf, recurringIn } from './frameColumns';
import { wordsIn } from './frameFit';
import { nameDrafts, namesOf, withoutName } from './frameNames';
import { frameRows, type GlyphsOf, type Row } from './frameWords';
import { draftsOf, withoutTails } from './readItems';
import { legendFlows, legendParts } from './sharedLegend';
import { itemsOf, kindLabels } from './schemaItems';
import type { FrameCorrection, SchemaBlock, SchemaItem, TokenValues } from './schemaTypes';
import { tokensOf } from './tokenValues';
import { shapeOf, valueParts, type PropertyShape } from './valueParts';

/** The statblocks of one kind read by what they print: their name, and one schema of labels, entries and lines for all of them. */

export interface SchemaRead {
  readonly blocks: readonly SchemaBlock[];
  /** Per statblock what a token takes from it. */
  readonly tokens: readonly TokenValues[];
  /** Per correction, the statblocks it changed: the one it was made on and those set alike. */
  readonly changed: readonly (readonly number[])[];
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


/**
 * Reads the statblocks of a book in their frames. The corrections are what the user said on the page; the whole book is
 * read again with them, so taking one back is leaving it out.
 */
export function readSchema(lines: readonly BookLine[], frames: readonly SchemaFrame[], glyphs: GlyphsOf, corrections: readonly FrameCorrection[] = []): SchemaRead {
  const rows = withoutLetterMarks(wordsIn(lines, frames, glyphs).map(frameRows));
  const known = recurringIn(rows);
  const legends = legendParts(frames);
  const flows = rows.map((own, at) => legendFlows(own, legends[at] ?? -1, (rest) => flowsOf(rest, known)) ?? flowsOf(own, known));
  const names = namesOf(flows);
  const bodies = flows.map((own, at) => withoutName(own, names[at] ?? null));
  const evidence = evidenceOf(bodies);
  const named = nameDrafts(names);
  const read = withoutTails(bodies.map((own) => draftsOf(own, evidence))).map((own, at) => [...(named[at] ?? []), ...own]);
  const { drafts, changed } = corrected(read, corrections);
  const labels = kindLabels(drafts);
  const typed = withTyped(drafts.map((own) => itemsOf(own, labels)), corrections);
  const blocks = withDoubts(withParts(typed));
  const { choices, changed: changedRoles } = chosenRoles(blocks, corrections);
  return { blocks, tokens: tokensOf(blocks, choices), changed: changed.map((own, at) => (changedRoles[at] ?? []).concat(own)) };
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

