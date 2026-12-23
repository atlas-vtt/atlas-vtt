import { describe, expect, it } from 'vitest';
import { highlightSubpath, pageSubpath, parseBookSubpath } from '../../src/read/readerLinks';

describe('links into a book', () => {
  it('names a page from 1', () => {
    expect(pageSubpath(11)).toBe('page=12');
    expect(parseBookSubpath('#page=12')).toEqual({ page: 11, top: null, rect: null, color: null });
  });

  it('names a highlight with its height, box and colour, and reads it back', () => {
    const subpath = highlightSubpath(4, [72, 500, 300, 540], 'green');
    expect(subpath).toBe('page=5&offset=,540,&rect=72,500,300,540&color=green');
    expect(parseBookSubpath(subpath)).toEqual({ page: 4, top: 540, rect: [72, 500, 300, 540], color: 'green' });
  });

  it('names a box of selected text without a colour', () => {
    expect(highlightSubpath(0, [1, 2, 3, 4], null)).toBe('page=1&offset=,4,&rect=1,2,3,4');
  });

  it('reads Obsidian\'s own offset, and passes over what it does not know', () => {
    expect(parseBookSubpath('page=3&offset=10,620,1.5&selection=1,2,3,4')).toEqual({ page: 2, top: 620, rect: null, color: null });
    expect(parseBookSubpath('page=3&rect=1,2,3&color=orange')).toEqual({ page: 2, top: null, rect: null, color: null });
  });

  it('takes a box\'s top where the link has no offset', () => {
    expect(parseBookSubpath('page=2&rect=300,540,72,500')).toMatchObject({ top: 540, rect: [72, 500, 300, 540] });
  });

  it('names no place without a page', () => {
    expect(parseBookSubpath('rect=1,2,3,4')).toBeNull();
    expect(parseBookSubpath('page=0')).toBeNull();
    expect(parseBookSubpath('page=two')).toBeNull();
  });
});
