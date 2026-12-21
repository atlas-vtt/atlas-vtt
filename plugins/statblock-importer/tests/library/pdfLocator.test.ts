import { describe, expect, it } from 'vitest';
import { locatePdf, pdfAtHand, pdfCandidates, sha256Hex, type VaultPdf } from '../../src/library/pdfLocator';

function bytes(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  const data = new ArrayBuffer(encoded.length);
  new Uint8Array(data).set(encoded);
  return data;
}

const FILES: readonly VaultPdf[] = [
  { path: 'Old/Other.pdf', name: 'Other.pdf', size: 12 },
  { path: 'Shelf/Deep Dwellers.pdf', name: 'Deep Dwellers.pdf', size: 99 },
  { path: 'Moved/Renamed.pdf', name: 'Renamed.pdf', size: 12 },
  { path: 'Shelf/deep dwellers.pdf', name: 'deep dwellers.pdf', size: 12 },
];

describe('finding a book\'s PDF again', () => {
  it('looks only among the files of its size, one of its name first, and among those of its name where the size is not known', () => {
    expect(pdfCandidates({ fileName: 'Deep Dwellers.pdf', byteLength: 12 }, FILES).map((file) => file.path)).toEqual(['Shelf/deep dwellers.pdf', 'Moved/Renamed.pdf', 'Old/Other.pdf']);
    expect(pdfCandidates({ fileName: 'Deep Dwellers.pdf', byteLength: null }, FILES).map((file) => file.path)).toEqual(['Shelf/Deep Dwellers.pdf', 'Shelf/deep dwellers.pdf']);
  });

  it('finds the file with the PDF\'s hash, reading no file of another size', async () => {
    const contents: Record<string, string> = { 'Old/Other.pdf': 'other bytes!', 'Moved/Renamed.pdf': 'the book pdf', 'Shelf/deep dwellers.pdf': 'not the book', 'Shelf/Deep Dwellers.pdf': 'x'.repeat(99) };
    const read: string[] = [];
    const sha256 = await sha256Hex(bytes('the book pdf'));
    const found = await locatePdf({ sha256, fileName: 'Deep Dwellers.pdf', byteLength: 12 }, FILES, async (path) => {
      read.push(path);
      return bytes(contents[path] ?? '');
    });
    expect([found, read]).toEqual(['Moved/Renamed.pdf', ['Shelf/deep dwellers.pdf', 'Moved/Renamed.pdf']]);
    expect(await locatePdf({ sha256: 'f'.repeat(64), fileName: 'Gone.pdf', byteLength: 7 }, FILES, () => Promise.reject(new Error('read nothing')))).toBeNull();
  });
});

describe('a book\'s PDF at hand', () => {
  const has = (path: string): boolean => FILES.some((file) => file.path === path);

  it('is at the place it last lay, else the one PDF of its name, or its last place\'s name, and its size', () => {
    expect(pdfAtHand({ vaultPath: 'Old/Other.pdf', fileName: 'Deep Dwellers.pdf', byteLength: 12 }, FILES, has)).toBe('Old/Other.pdf');
    expect(pdfAtHand({ vaultPath: 'Gone/Deep Dwellers.pdf', fileName: 'Deep Dwellers.pdf', byteLength: 99 }, FILES, has)).toBe('Shelf/Deep Dwellers.pdf');
    expect(pdfAtHand({ vaultPath: 'Gone/Renamed.pdf', fileName: 'Deep Dwellers.pdf', byteLength: 12 }, FILES, has)).toBe('Moved/Renamed.pdf');
  });

  it('is none where only its hash can tell: another name, another size, an unknown size, or two alike', () => {
    expect(pdfAtHand({ vaultPath: 'Gone/Lost.pdf', fileName: 'Lost.pdf', byteLength: 12 }, FILES, has)).toBeNull();
    expect(pdfAtHand({ vaultPath: null, fileName: 'Deep Dwellers.pdf', byteLength: 13 }, FILES, has)).toBeNull();
    expect(pdfAtHand({ vaultPath: null, fileName: 'Deep Dwellers.pdf', byteLength: null }, FILES, has)).toBeNull();
    const twins: readonly VaultPdf[] = [...FILES, { path: 'Copy/Renamed.pdf', name: 'Renamed.pdf', size: 12 }];
    expect(pdfAtHand({ vaultPath: null, fileName: 'Renamed.pdf', byteLength: 12 }, twins, has)).toBeNull();
  });
});
