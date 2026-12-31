import type { Draft } from '../drafts';
import type { Row } from '../frameWords';
import type { FrameCorrection, SchemaBlock, SchemaItem } from '../schemaTypes';
import type { SchemaCorrection } from '../schemaTypes';
import { corrected } from './applyCorrections';
import type { DrawnOf } from './drawnSigns';

/**
 * Stretches set as printed, and words that are no name, change the statblock they were said of and nothing else: every other statblock, and what a
 * token takes from this one, is as it is read without them.
 */

/** Said of one statblock and nothing else. */
export const isAlone = (kind: SchemaCorrection['kind']): boolean => kind === 'printed' || kind === 'unnamed';
/** Said of the statblocks set alike too. */
export const isShared = ({ correction: { kind } }: FrameCorrection): boolean => !isAlone(kind);

interface Reading {
  readonly rows: readonly (readonly Row[])[];
  readonly drawn: DrawnOf;
  /** The statblocks as cut before the user said anything. */
  readonly read: readonly (readonly Draft[])[];
  /** The statblocks as read without the stretches, and how pieces of theirs are read. */
  readonly blocks: readonly SchemaBlock[];
  readonly itemsOf: (drafts: readonly Draft[]) => SchemaItem[];
}

const said = ({ kind, label, value, places }: SchemaItem): string => JSON.stringify([kind, label, value, places]);

/** Each statblock with a stretch, by its place in the book: the stretch's lines as printed, and every piece it left whole as it was read. */
export function stretchedBlocks(corrections: readonly FrameCorrection[], { rows, drawn, read, blocks, itemsOf }: Reading): { readonly blocks: ReadonlyMap<number, SchemaBlock>; readonly changed: readonly (readonly number[])[] } {
  const out = new Map<number, SchemaBlock>();
  const changed = corrections.map((): number[] => []);
  for (const frame of new Set(corrections.flatMap((each) => (isShared(each) ? [] : [each.frame])))) {
    const own = corrections.map((each) => isShared(each) || each.frame === frame);
    const cut = corrected(read, rows, corrections.filter((_, at) => own[at]), drawn);
    const found = cut.changed.values();
    corrections.forEach((each, at) => {
      if (own[at] && (found.next().value ?? []).length > 0 && !isShared(each)) changed[at] = [frame];
    });
    const whole = new Map((blocks[frame]?.items ?? []).map((item) => [said(item), item]));
    if (blocks[frame]) out.set(frame, { items: itemsOf(cut.drafts[frame] ?? []).map((item) => whole.get(said(item)) ?? item) });
  }
  return { blocks: out, changed };
}
