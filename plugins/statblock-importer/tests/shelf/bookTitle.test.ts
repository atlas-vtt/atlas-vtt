import { describe, expect, it } from 'vitest';
import { bookTitle, isFileName } from '../../src/shelf/bookTitle';

describe('the name a list of results gives a book', () => {
  it('keeps the name Atlas\'s library shows where it is a title', () => {
    expect(bookTitle('Thornwake - Core Rulebook', 'TW_Core_v1.2')).toBe('Thornwake - Core Rulebook');
    expect(bookTitle('Bestiary of the Marches', 'Bestiary 2024')).toBe('Bestiary of the Marches');
  });

  it('takes the PDF\'s own title in place of a file\'s name', () => {
    expect(bookTitle('thornwake-bestiary-2024', 'Bestiary of the Marches')).toBe('Bestiary of the Marches');
    expect(bookTitle('wardens_handbook_2024', '  Warden\'s   Handbook ')).toBe('Warden\'s Handbook');
  });

  it('keeps the file\'s name where the PDF has no title or only a stand-in for one', () => {
    for (const stand of [null, '', 'Untitled', 'Microsoft Word - BM.docx', 'bm-final.indd', 'tw_bm', '12', 'x'.repeat(200)]) {
      expect(bookTitle('thornwake-bestiary-2024', stand)).toBe('thornwake-bestiary-2024');
    }
  });

  it('tells a file\'s name from a title', () => {
    expect(['thornwake-bestiary-2024', 'BM_2024', 'core.rules'].map(isFileName)).toEqual([true, true, true]);
    expect(['Bestiary of the Marches', 'Thornwake - Hope & Thorns', 'Codex', ''].map(isFileName)).toEqual([false, false, false, false]);
  });
});
