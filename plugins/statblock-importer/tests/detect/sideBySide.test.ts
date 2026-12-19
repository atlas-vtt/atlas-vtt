import { describe, expect, it } from 'vitest';
import { joinSpans } from '../../src/detect/bookPages';
import type { BookLine, LineSpan } from '../../src/detect/detectTypes';
import { pieceLabels, splitSideBySide } from '../../src/detect/sideBySide';

/** Invented statblocks set side by side in one region, as a layout reads them: lines across all columns. */

const COLUMNS = [10, 100, 190] as const;

function span(text: string, x: number, y: number, face = 'Sans', size = 8): LineSpan {
  return { id: `p0:s${x * 1000 + y}`, raw: [`p0:s${x * 1000 + y}`], text, bbox: [x, y, x + text.length * 3.6, y + size], look: `${face}|${size}|000000`, face, size, color: 0, bold: false, italic: false, symbol: false };
}

function line(y: number, ...spans: LineSpan[]): BookLine {
  const box = [Math.min(...spans.map((entry) => entry.bbox[0])), y, Math.max(...spans.map((entry) => entry.bbox[2])), y + 8] as const;
  return {
    index: 0, id: `l${y}`, page: 0, region: 0, column: 0, container: null, block: 0, bbox: box, regionBox: [0, 0, 280, 300],
    text: joinSpans(spans), spans, look: spans[0]?.look ?? '', size: 8, bullet: false, onArt: false, endHyphen: null,
  };
}

/** A row of one text per column at height y, each in the given face. */
function row(y: number, texts: readonly string[], face = 'Sans'): BookLine {
  return line(y, ...texts.map((text, column) => span(text, COLUMNS[column] ?? 0, y, face)));
}

const TABLE = [
  line(0, span('Encounters in the old mill by the river', 10, 0, 'Serif', 14)),
  row(20, ['Grey moths', 'Dust hounds', 'Mill ghost'], 'Heavy'),
  row(30, ['Flutter in swarms.', 'Lean and loud.', 'Weeps at night.']),
  row(40, ['Vigour 3 Nerve 6', 'Vigour 7 Nerve 8', 'Vigour 9 Nerve 4']),
  row(50, ['Wings d2', 'Bite d6', 'Wail d4']),
  line(70, span('The miller sleeps through all of it and never wakes.', 10, 70)),
];

describe('statblocks side by side', () => {
  it('reads each column alone, one after the other, between lines that run across them', () => {
    const lines = splitSideBySide(TABLE, joinSpans);
    expect(lines.map((entry) => entry.text)).toEqual([
      'Encounters in the old mill by the river',
      'Grey moths', 'Flutter in swarms.', 'Vigour 3 Nerve 6', 'Wings d2',
      'Dust hounds', 'Lean and loud.', 'Vigour 7 Nerve 8', 'Bite d6',
      'Mill ghost', 'Weeps at night.', 'Vigour 9 Nerve 4', 'Wail d4',
      'The miller sleeps through all of it and never wakes.',
    ]);
    expect(new Set(lines.slice(1, 13).map((entry) => entry.column)).size).toBe(3);
    expect(new Set(lines.map((entry) => entry.id)).size).toBe(lines.length);
    expect(lines[5]?.bbox[0]).toBe(COLUMNS[1]);
  });

  it('reads a column whose name stands lower beside the other column', () => {
    const staggered = [
      line(10, span('Old badger', 150, 10, 'Heavy')),
      line(20, span('Vigour 6 Nerve 7', 150, 20)),
      line(30, span('Young badger', 10, 30, 'Heavy'), span('Digs and hisses.', 150, 30)),
      line(40, span('Vigour 2 Nerve 9', 10, 40)),
    ];
    expect(splitSideBySide(staggered, joinSpans).map((entry) => entry.text)).toEqual(['Young badger', 'Vigour 2 Nerve 9', 'Old badger', 'Vigour 6 Nerve 7', 'Digs and hisses.']);
  });

  it('leaves columns alone that repeat no label sequence', () => {
    const prose = [
      row(20, ['A quiet room', 'A loud hall', 'A dark cellar'], 'Heavy'),
      row(30, ['with 3 chairs', 'with 2 doors', 'with 9 rats']),
      row(40, ['Vigour 3 here', 'and more text', 'than labels']),
    ];
    expect(splitSideBySide(prose, joinSpans)).toEqual(prose);
  });

  it('leaves columns alone whose heads are set in different styles', () => {
    const mixed = [line(20, span('Grey moths', 10, 20, 'Heavy'), span('Dust hounds', 100, 20, 'Light')), ...TABLE.slice(3, 5).map((entry) => ({ ...entry, spans: entry.spans.slice(0, 2) }))];
    expect(splitSideBySide(mixed, joinSpans)).toEqual(mixed);
  });

  it('takes a word before a number as a label, but not a word before a list number', () => {
    expect(pieceLabels([span('Vigour 3', 0, 0), span('Nerve 6', 40, 0)])).toEqual(['vigour', 'nerve']);
    expect(pieceLabels([span('Lazy 2. Bragging', 0, 0)])).toEqual([]);
    expect(pieceLabels([span('d4 grey moths', 0, 0)])).toEqual([]);
  });
});
