import type { BookLine, LineSpan } from '../../src/detect/detectTypes';
import type { BoxPart } from '../../src/textReader/teach/boxes/boxTypes';

/** Pages set for a test: lines of runs at a place, each letter half as wide as it is high. */

export interface Print { readonly text: string; readonly bold?: boolean; readonly italic?: boolean; readonly color?: number; readonly size?: number }
/** A line at (x, y); its runs follow each other with a space between them, or stand where `at` says. */
export interface Set { readonly x: number; readonly y: number; readonly page?: number; readonly runs: readonly (Print & { readonly at?: number })[] }

const DEFAULT_SIZE = 10;

export const bold = (text: string, more: Partial<Print> = {}): Print => ({ text, bold: true, ...more });
export const plain = (text: string, more: Partial<Print> = {}): Print => ({ text, ...more });

function lineOf({ x, y, page = 0, runs }: Set, index: number): BookLine {
  let left = x;
  const spans = runs.map((run, at): LineSpan => {
    const size = run.size ?? DEFAULT_SIZE;
    const x0 = (run as { at?: number }).at ?? left;
    const x1 = x0 + (run.text.length * size) / 2;
    left = x1 + size / 2;
    const id = `p${page}s${index * 100 + at}` as LineSpan['id'];
    // A space closes each run but the last, as books set them.
    const text = at < runs.length - 1 && (runs[at + 1] as { at?: number }).at === undefined ? `${run.text} ` : run.text;
    return { id, raw: [id], text, bbox: [x0, y, x0 + (text.length * size) / 2, y + size], look: '', face: run.bold ? 'Serif-Bold' : 'Serif', size, color: run.color ?? 0, bold: run.bold === true, italic: run.italic === true, symbol: false };
  });
  const bbox: BookLine['bbox'] = [x, y, Math.max(...spans.map((span) => span.bbox[2])), y + Math.max(...spans.map((span) => span.size))];
  return { index, id: `l${index}`, page, region: 0, column: 0, container: null, block: 0, bbox, regionBox: bbox, text: spans.map((span) => span.text).join(''), spans, look: '', size: DEFAULT_SIZE, bullet: false, onArt: false, endHyphen: null };
}

export const printed = (lines: readonly Set[]): BookLine[] => lines.map(lineOf);
export const noGlyphs = (): null => null;
export const framed = (...parts: readonly BoxPart[]): { readonly parts: readonly BoxPart[] } => ({ parts });

export interface Beast { readonly name: string; readonly armour: string; readonly hits: string; readonly speed: string; readonly bite: string }

export const BEASTS: readonly Beast[] = [
  { name: 'Marsh Hound', armour: '13 (hide)', hits: '9 (2d8)', speed: '40 ft.', bite: '+4 to hit. Damage 1d6+2.' },
  { name: 'Cave Crab', armour: '15 (shell)', hits: '13 (3d8)', speed: '20 ft.', bite: '+3 to hit. Damage 1d8+1.' },
  { name: 'Reed Viper', armour: '12', hits: '4 (1d8)', speed: '30 ft.', bite: '+5 to hit. Damage 1d4+3.' },
  { name: 'Grey Stag', armour: '11', hits: '18 (4d8)', speed: '50 ft.', bite: '+2 to hit. Damage 1d6.' },
  { name: 'Hill Boar', armour: '14 (hide)', hits: '22 (5d8)', speed: '40 ft.', bite: '+4 to hit. Damage 1d10+2.' },
];

const HEIGHT = 130;

/** A page of statblocks under each other: name, three labels, a heading and an entry. */
export function beastPage(beasts: readonly Beast[], x = 50): { lines: Set[]; frames: { readonly parts: readonly BoxPart[] }[] } {
  const lines = beasts.flatMap((beast, at): Set[] => {
    const y = 50 + at * HEIGHT;
    return [
      { x, y, runs: [bold(beast.name, { size: 14, color: 0x800000 })] },
      { x, y: y + 18, runs: [bold('Armour'), plain(beast.armour)] },
      { x, y: y + 30, runs: [bold('Hit Points'), plain(beast.hits)] },
      { x, y: y + 42, runs: [bold('Speed'), plain(beast.speed)] },
      { x, y: y + 60, runs: [bold('ACTIONS', { color: 0x800000 })] },
      { x, y: y + 74, runs: [bold('Bite.', { italic: true }), plain(beast.bite)] },
    ];
  });
  return { lines, frames: beasts.map((_, at) => framed({ page: 0, rect: [x - 2, 48 + at * HEIGHT, x + 180, 136 + at * HEIGHT] })) };
}
