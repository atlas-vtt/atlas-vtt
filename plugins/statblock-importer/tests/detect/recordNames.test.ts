import { describe, expect, it } from 'vitest';
import type { BookLine } from '../../src/detect/detectTypes';
import { headNameLines, nameOf } from '../../src/detect/recordNames';
import { FACES, LineBook } from '../support/bookLines';

/** The line with its spans from `from` on moved `points` to the right, as a tab or a flush-right setting moves them. */
function apart(line: BookLine, from: number, points: number): BookLine {
  const spans = line.spans.map((span, index) => (index < from ? span : { ...span, bbox: [span.bbox[0] + points, span.bbox[1], span.bbox[2] + points, span.bbox[3]] as BookLine['bbox'] }));
  return { ...line, spans, bbox: [line.bbox[0], line.bbox[1], line.bbox[2] + points, line.bbox[3]] };
}

describe('record names', () => {
  it('takes the leading run of a name line and leaves a run set apart by a wide gap as the rest', () => {
    const book = new LineBook().line(['MOSS LURKER', FACES.name], [' RANK 3', FACES.name]);
    const [line] = book.lines;
    if (!line) throw new Error('no line');
    const set = apart(line, 1, 120);
    const read = nameOf([set], [0], new Set());
    expect(read.name).toBe('Moss Lurker');
    expect(read.rest).toBe('RANK 3');
  });

  it('keeps words of the name that only a word space parts', () => {
    const book = new LineBook().line(['MOSS', FACES.name], [' LURKER', FACES.name]);
    const [line] = book.lines;
    if (!line) throw new Error('no line');
    const read = nameOf([apart(line, 1, 4)], [0], new Set());
    expect(read.name).toBe('Moss Lurker');
    expect(read.rest).toBe('');
  });
});

describe('head name lines', () => {
  const MAKER = { name: 'Display-Thin', size: 14, color: 0x8c2220 };
  const statAt = (index: number): string[][] => Object.assign([], { [index]: ['hp'] });

  it('names a statblock by the line its head sets boldest where a maker line as large stands above it', () => {
    const { lines } = new LineBook().line(['Forge Works Mark II', MAKER]).line(['IRON WARDEN', FACES.name]).line(['Guardian', FACES.body]).line(['HP 6', FACES.body]);
    expect(headNameLines(lines, lines, statAt(3))).toEqual([1]);
  });

  it('names it by a larger line under a smaller kind line, with the line that wraps it', () => {
    const { lines } = new LineBook().line(['Rank 3 Beast', FACES.tier]).line(['Great Horned', FACES.name]).line(['Moss Lurker', FACES.name]).line(['HP 6', FACES.body]);
    expect(headNameLines(lines, lines, statAt(3))).toEqual([1, 2]);
  });

  it('never takes a larger line below the first stat line, nor passes over the first of equals', () => {
    const { lines } = new LineBook().line(['Moss Lurker', FACES.head]).gap(12).line(['Bog Lurker', FACES.head]).line(['HP 6', FACES.body]).line(['Lair', FACES.heading]);
    expect(headNameLines(lines, lines, statAt(2))).toEqual([0]);
  });

  it('passes over a larger line that leads with a label', () => {
    const { lines } = new LineBook().line(['Moss Lurker', FACES.head]).line(['Role: Skulk 2', FACES.heading]).line(['HP 6', FACES.body]);
    expect(headNameLines(lines, lines, statAt(2))).toEqual([0]);
  });

  it('takes the first line where the statblock opens with its stats', () => {
    const { lines } = new LineBook().line(['Moss Lurker HP 6', FACES.body]).line(['Notes', FACES.heading]);
    expect(headNameLines(lines, lines, statAt(0))).toEqual([0]);
  });

  it('ends a name at a stat line set in its look', () => {
    const { lines } = new LineBook().line(['Moss Lurker', FACES.label]).line(['AC 12 HP 6', FACES.label]).line(['Speed 30', FACES.label]);
    expect(headNameLines(lines, lines, statAt(1))).toEqual([0]);
  });

  it('finds no name where no line of the head reads as one', () => {
    const { lines } = new LineBook().line(['Level 2, health 6,', FACES.lede]).line(['Notes', FACES.heading]);
    expect(headNameLines(lines, lines, statAt(0))).toBeNull();
  });
});
