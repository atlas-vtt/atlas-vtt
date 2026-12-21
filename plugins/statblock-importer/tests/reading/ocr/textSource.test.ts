import { describe, expect, it } from 'vitest';
import type { PageContent, PdfDocInfo, TextCoverage } from '../../../src/source/pdfTypes';
import type { TextPages } from '../../../src/textReader/readTextBook';
import { textSourceOf, withOcrText } from '../../../src/textReader/ocr/textSource';
import { OCR_TEXT_VERSION, packOcrText, unpackOcrText, type OcrText, type OcrTextJson } from '../../../src/textReader/ocr/ocrText';

function info(textCoverage: TextCoverage): PdfDocInfo {
  return { sha256: 'x', byteLength: 1, pageCount: 20, pages: [], outline: [], encryption: null, mayExtract: true, textCoverage, title: null };
}

const sampled = Array.from({ length: 20 }, (_, page) => page);

describe('where a book takes its lines from', () => {
  it('recognises a book of scanned pages, with or without a hidden layer', () => {
    expect(textSourceOf(info({ sampled, withText: sampled, kind: 'all', scanned: sampled }))).toBe('ocr');
    expect(textSourceOf(info({ sampled, withText: [], kind: 'none', scanned: sampled }))).toBe('ocr');
  });

  it('reads the layer of a book with text, art pages and all', () => {
    expect(textSourceOf(info({ sampled, withText: sampled, kind: 'all', scanned: sampled.slice(0, 8) }))).toBe('layer');
  });
});

function pages(count: number): TextPages {
  return {
    count,
    read: (page, use) => use({ index: page, width: 600, height: 800, fonts: [], spans: [{ text: 'layer', bbox: [0, 0, 10, 10], font: 0, size: 10, color: 0, charStart: 0, origin: [0, 10], block: 0, line: 0, invisible: false }], quads: new Float32Array(40), unmapped: [], images: [], vectors: [] }),
  };
}

const text: OcrText = {
  version: OCR_TEXT_VERSION,
  pages: [{ page: 1, lines: [{ box: [10, 90, 60, 102], baseline: 100, words: [{ text: 'Recognised', confidence: 90, box: [10, 90, 60, 102], inked: true, stroke: 1, slant: 0 }] }] }],
};

describe('a book read with the pages our recogniser read', () => {
  const texts = (book: TextPages): string[] => Array.from({ length: book.count }, (_, page) => book.read(page, (content: PageContent) => content.spans.map((span) => span.text).join(' ')) ?? '');

  it('reads each recognised page from the recogniser and every other page from its layer', () => {
    expect(texts(withOcrText(pages(3), text))).toEqual(['layer', 'Recognised', 'layer']);
  });

  it('reads the layer alone where nothing was recognised', () => {
    expect(texts(withOcrText(pages(2), null))).toEqual(['layer', 'layer']);
  });
});

describe('a recognition as it crosses to the worker', () => {
  it('reads back what was packed, and nothing of another version or shape', () => {
    expect(unpackOcrText(packOcrText(text))).toEqual(text);
    expect(unpackOcrText(packOcrText({ ...text, version: OCR_TEXT_VERSION + 1 }))).toBeNull();
    expect(unpackOcrText('{"pages":3}' as OcrTextJson)).toBeNull();
    expect(unpackOcrText(null)).toBeNull();
  });
});
