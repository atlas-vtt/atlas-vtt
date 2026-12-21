import { describe, expect, it } from 'vitest';
import { chipsOf } from '../../src/textReader/align/chips';
import type { LineSpan } from '../../src/detect/detectTypes';

function span(text: string, x0: number): LineSpan {
  return { id: `p0:s${x0}`, raw: [`p0:s${x0}`], text, bbox: [x0, 0, x0 + text.length * 5, 8], look: 'Caps|8|000000', face: 'Caps', size: 8, color: 0, bold: true, italic: false, symbol: false };
}

describe('chips', () => {
  it('reads capitals set apart as one list value', () => {
    expect(chipsOf({ spans: [span('UNCOMMON', 0), span('MEDIUM', 60), span('UNDEAD', 110)] })).toEqual(['UNCOMMON', 'MEDIUM', 'UNDEAD']);
  });

  it('leaves running capitals and lower-case text alone', () => {
    expect(chipsOf({ spans: [span('LEAPS', 0), span('UP', 26)] })).toBeNull();
    expect(chipsOf({ spans: [span('Medium', 0), span('Undead', 60)] })).toBeNull();
  });
});
