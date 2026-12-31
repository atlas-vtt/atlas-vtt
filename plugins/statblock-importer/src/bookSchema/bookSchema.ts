import type { BookLine } from '../detect/detectTypes';
import type { BoxPart } from '../textReader/teach/boxes/boxTypes';
import { evidenceOf } from './bookEvidence';
import { corrected } from './corrections/applyCorrections';
import type { DrawnOf } from './corrections/drawnSigns';
import { isShared, stretchedBlocks } from './corrections/stretchedBlocks';
import { pointedNumbers } from './corrections/pointedNumbers';
import { withDoubts } from './doubts';
import { withEveryWord } from './everyWord';
import { flowsOf } from './frameColumns';
import { wordsIn } from './frameFit';
import { nameDrafts, namesOf, withoutName } from './frameNames';
import type { Draft } from './drafts';
import { frameRows, type GlyphsOf, type Row, type Word } from './frameWords';
import { withMarks } from './marks';
import { draftsOf } from './readItems';
import { recurringIn } from './rowCells';
import { withPrintedTables } from './shiftedTables';
import { legendFlows, legendParts } from './sharedLegend';
import { itemReader } from './schemaItems';
import type { FrameCorrection, SchemaBlock, SchemaItem, TokenValues } from './schemaTypes';
import { tokensOf } from './tokenValues';
import { withoutTails } from './wordTails';
import { shapeOf, valueParts, type PropertyShape } from './valueParts';

/** The statblocks of one kind read by what they print: their name, and one schema of labels, entries and lines for all of them. */

export interface SchemaRead {
  readonly blocks: readonly SchemaBlock[];
  /** Per statblock the words of its frame, line by line as printed, whatever was made of them. */
  readonly words: readonly (readonly Word[])[];
  /** The statblocks the user set in part as printed, by their place among `blocks`, which hold them as they are read without. */
  readonly stretched: ReadonlyMap<number, SchemaBlock>;
  /** Per statblock what a token takes from it. */
  readonly tokens: readonly TokenValues[];
  /** The same by the labels alone, whatever the user pointed at: a sheet is set out by these, so pointing at a number leaves it as it is. */
  readonly labelled: readonly TokenValues[];
  /** Per correction, the statblocks it changed: the one it was made on and those set alike. */
  readonly changed: readonly (readonly number[])[];
}

/** `exact`: the user set its edges, so it holds what stands between them, and is not fitted to its lines. */
export interface SchemaFrame { readonly parts: readonly BoxPart[]; readonly exact?: boolean }

/**
 * Reads the statblocks of a book in their frames. The corrections are what the user said on the page; the whole book is
 * read again with them, so taking one back is leaving it out. `drawn`: the small shapes on its pages, asked for only where
 * two numbers stand side by side or lines are set as printed.
 */
export function readSchema(lines: readonly BookLine[], frames: readonly SchemaFrame[], glyphs: GlyphsOf, corrections: readonly FrameCorrection[] = [], drawn: DrawnOf = () => []): SchemaRead {
  return schemaReader(lines, frames, glyphs, drawn)(corrections);
}

/** The same, the pages cut once for every set of corrections to be read with: nearly all of the work, which no correction changes. */
export function schemaReader(lines: readonly BookLine[], frames: readonly SchemaFrame[], glyphs: GlyphsOf, drawn: DrawnOf = () => []): (corrections: readonly FrameCorrection[]) => SchemaRead {
  const rows = withMarks(wordsIn(lines, frames, glyphs).map(frameRows));
  const known = recurringIn(rows);
  const legends = legendParts(frames, rows);
  const flows = rows.map((own, at) => legendFlows(own, legends[at] ?? -1, (rest) => flowsOf(rest, known)) ?? flowsOf(own, known));
  const names = namesOf(flows);
  const bodies = flows.map((own, at) => withoutName(own, names[at] ?? null));
  const evidence = evidenceOf(bodies);
  const named = nameDrafts(names);
  const cut = withoutTails(bodies.map((own) => draftsOf(own, evidence))).map((own, at) => withEveryWord(rows[at] ?? [], [...(named[at] ?? []), ...own]));
  const read = cut.map((own, at) => withPrintedTables(own, rows[at] ?? [], drawn));
  return (corrections) => readThrough(corrections, rows, read, drawn);
}

function readThrough(corrections: readonly FrameCorrection[], rows: readonly (readonly Row[])[], read: readonly (readonly Draft[])[], drawn: DrawnOf): SchemaRead {
  const { drafts, changed } = corrected(read, rows, corrections.filter(isShared));
  const itemsOf = itemReader(drafts);
  const blocks = withDoubts(withParts(drafts.map(itemsOf)));
  const pointed = pointedNumbers(corrections, { blocks, drafts, read });
  const laid = stretchedBlocks(corrections, { rows, drawn, read, blocks, itemsOf });
  // Told in the order of the corrections: one that is no stretch changed what it cut and carried, or whose number it is.
  const cuts = changed.values();
  const printed = new Map(blocks.flatMap((block, at) => (block.items.some((item) => item.grid) ? [[at, block] as const] : [])));
  return { blocks: blocks.map(withoutTables), words: rows.map((own) => own.flatMap((row) => row.words)), stretched: new Map([...printed, ...laid.blocks]), tokens: tokensOf(pointed.rest, pointed.roles), labelled: tokensOf(blocks), changed: corrections.map((each, at) => (isShared(each) ? [...(pointed.changed[at] ?? []), ...(cuts.next().value ?? [])] : laid.changed[at] ?? [])) };
}

/** A table as printed has a slot of its own on the sheet, which is set out by the rest (`withStretched`). */
const withoutTables = (block: SchemaBlock): SchemaBlock => (block.items.some((item) => item.grid) ? { items: block.items.filter((item) => !item.grid) } : block);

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

