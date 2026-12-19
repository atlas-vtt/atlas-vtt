import { describe, expect, it } from 'vitest';
import { joinSpans } from '../../src/detect/bookPages';
import { splitColumns } from '../../src/detect/cardColumns';
import type { BookLine, LineSpan } from '../../src/detect/detectTypes';

/** A card of invented text: a name across the card, then two columns the layout read as one. */

const REGION = [0, 0, 180, 260] as const;
const RIGHT = 92;

function span(text: string, x: number, y: number, bold = false): LineSpan {
  return { id: `p0:s${x * 1000 + y}`, raw: [`p0:s${x * 1000 + y}`], text, bbox: [x, y, x + text.length * 3.6, y + 8], look: 'Sans|8|000000', face: 'Sans', size: 8, color: 0, bold, italic: false, symbol: false };
}

function line(y: number, ...spans: LineSpan[]): BookLine {
  const box = [Math.min(...spans.map((entry) => entry.bbox[0])), y, Math.max(...spans.map((entry) => entry.bbox[2])), y + 8] as const;
  return {
    index: 0, id: `l${y}`, page: 0, region: 0, column: 0, container: null, block: 0, bbox: box, regionBox: REGION,
    text: joinSpans(spans), spans, look: spans[0]?.look ?? '', size: 8, bullet: false, onArt: false, endHyphen: null,
  };
}

const CARD = [
  line(10, span('Invented Beast', 50, 10, true)),
  line(30, span('A made-up', 9, 30), span('Gnaw.', RIGHT, 30, true)),
  line(40, span('creature.', 9, 40), span('It bites twice', RIGHT, 40)),
  line(50, span('AC 12, HP 9', 9, 50), span('and then rests.', RIGHT, 50)),
  line(60, span('Howl.', RIGHT, 60, true), span(' Fear.', RIGHT + 20, 60)),
];

describe('card columns', () => {
  it('reads the left column before the right one, under the name', () => {
    const lines = splitColumns(CARD, REGION, joinSpans);
    expect(lines.map((entry) => entry.text)).toEqual([
      'Invented Beast', 'A made-up', 'creature.', 'AC 12, HP 9', 'Gnaw.', 'It bites twice', 'and then rests.', 'Howl. Fear.',
    ]);
    expect(lines.slice(4).every((entry) => entry.cardColumn === 'right')).toBe(true);
    expect(lines[1]?.cardColumn).toBe('left');
  });

  it('leaves a region with one column alone', () => {
    const single = [line(10, span('One line of text', 9, 10)), line(20, span('and another one', 9, 20))];
    expect(splitColumns(single, REGION, joinSpans)).toEqual(single);
  });

  it('leaves a table with several cell edges alone', () => {
    const rows = [30, 40, 50, 60].map((y) => line(y, span('Wolf', 9, y), span('2', 60, y), span('13', 100, y), span('1d6', 140, y)));
    expect(splitColumns(rows, REGION, joinSpans)).toEqual(rows);
  });
});
