import { describe, expect, it } from 'vitest';
import { readRing, readTokenLook, withReadLook } from '../../../src/app/tokenLooks/readLook';

describe('a stored look', () => {
  it('reads as the stored object itself when every field is one Atlas can draw', () => {
    const look = {
      ring: 'ring_fire', colour: '#aa3300', background: { gradient: ['#000000', '#222244'] },
      art: { picture: 'atlas-vtt/assets/hag-whole.webp', scale: 1.4, x: 0, y: -0.1 }, over: { mask: 'atlas-vtt/assets/hag-mask.png' },
      effects: [{ picture: 'atlas-vtt/assets/embers.webp', span: 2, at: 'behind', tint: true }],
    };
    expect(readTokenLook(look)).toBe(look);
    expect(readTokenLook({ ring: null, background: null, over: 'top' })).toEqual({ ring: null, background: null, over: 'top' });
  });

  it('leaves out each field it cannot use and keeps the others, those of a newer Atlas included', () => {
    const read = readTokenLook({
      ring: 7, colour: 'red', background: { colour: 'blue' }, art: { picture: 'a.webp', scale: 0, x: 0, y: 0 }, over: 'under',
      glow: { strength: 2 }, effects: [{ picture: 'e.webp', span: 1, at: 'front' }, { picture: 'f.webp', span: -1, at: 'front' }, 'smoke'],
    });
    expect(read).toEqual({ glow: { strength: 2 }, effects: [{ picture: 'e.webp', span: 1, at: 'front' }] });
  });

  it('keeps sizes beyond what this version draws: the drawing holds them to its range, the file keeps them', () => {
    const look = { art: { picture: 'a.webp', scale: 5, x: 0, y: 0 }, effects: [1, 2, 3, 4, 5].map(() => ({ picture: 'e.webp', span: 4, at: 'front' })) };
    expect(readTokenLook(look)).toBe(look);
  });

  it('is no look where the file holds no object', () => {
    expect(readTokenLook('iron')).toBeUndefined();
    expect(readTokenLook(null)).toBeUndefined();
  });

  it('leaves a token with a look it reads whole as the same object, and drops only what it cannot read', () => {
    const token = { id: 't', imagePath: 'a.webp', look: { ring: 'atlas:oak' } };
    expect(withReadLook(token)).toBe(token);
    expect(withReadLook({ id: 't', imagePath: 'a.webp' })).toEqual({ id: 't', imagePath: 'a.webp' });
    expect(withReadLook({ id: 't', look: 'oak', imagePath: 'a.webp' })).toEqual({ id: 't', imagePath: 'a.webp' });
    expect(withReadLook({ id: 't', look: { ring: 3, colour: '#112233' } })).toEqual({ id: 't', look: { colour: '#112233' } });
  });
});

describe('a ring file', () => {
  const file = {
    format: 1, id: 'ring_1766400000000_abc', name: 'Fire', tags: ['hot'], picture: 'fire.webp', animation: 'fire.webm',
    opening: { x: 0, y: -0.02, radius: 0.61 }, span: 1.4, colouring: 'none', background: 'fire-back.webp', author: 'Mira', licence: 'CC BY 4.0',
  };

  it('reads every field it holds', () => {
    expect(readRing(file)).toEqual({
      id: file.id, name: 'Fire', tags: ['hot'], picture: 'fire.webp', animation: 'fire.webm', opening: file.opening, span: 1.4,
      colouring: 'none', background: 'fire-back.webp', author: 'Mira', licence: 'CC BY 4.0',
    });
  });

  it('keeps a ring whose other fields are damaged, each read as its default', () => {
    expect(readRing({ id: 'ring_x', picture: 'x.webp', name: '', opening: { x: 0 }, span: 'wide', colouring: 'paint', tags: [1, 'ok'], animation: '../x.webm' })).toEqual({
      id: 'ring_x', name: 'ring_x', tags: ['ok'], picture: 'x.webp', opening: { x: 0, y: 0, radius: 0.8 }, span: 1, colouring: 'recolour',
    });
  });

  it('is no ring without an id or a picture beside its file', () => {
    expect(readRing({ ...file, id: '' })).toBeNull();
    expect(readRing({ ...file, picture: undefined })).toBeNull();
    expect(readRing({ ...file, picture: '../assets/elsewhere.webp' })).toBeNull();
    expect(readRing({ ...file, picture: '/etc/ring.webp' })).toBeNull();
    expect(readRing([file])).toBeNull();
  });
});
