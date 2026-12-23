import { describe, expect, it } from 'vitest';
import type { ScanBox } from '../../src/scan/scanTypes';
import { storedStatblocks } from '../../src/scanJob/doubtKind';
import { keptReadingFile, parseKeptReading, resumableWith, standsWith, type KeptReading } from '../../src/scanJob/reading/keptReading';
import { SHA } from '../support/jobFixtures';
import { fiveE, memoryAdapter } from './scanFixtures';

const BOX: ScanBox = {
  page: 1,
  rect: { x0: 10, y0: 20, x1: 300, y1: 400 },
  scale: 4,
  parts: [{
    role: 'column',
    rect: { x0: 12, y0: 22, x1: 298, y1: 398 },
    ocr: [{ text: 'AC 15', x0: 20, y0: 30, x1: 120, y1: 60, baseline: 58, words: [{ text: 'AC', confidence: 96, x0: 20, y0: 30, x1: 60, y1: 60 }] }],
    layer: [{ text: 'AC', x0: 20, y0: 30, x1: 60, y1: 60 }],
    looks: [{ rect: { x0: 1, y0: 2, x1: 3, y1: 4 }, text: 'Goblin', kind: 'name' }],
    continued: true,
  }],
};

const PDF = { sha256: SHA, fileName: 'Deep Dwellers.pdf', pageCount: 8, vaultPath: 'Books/Deep Dwellers.pdf', byteLength: 1000, firstPage: { width: 600, height: 800 } };
const READER = { reader: 'scan', version: 1 } as const;

const complete: KeptReading = { version: 1, pdf: PDF, reader: READER, template: 'builtin:5e-2024-monster', statblocks: [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')], skippedPages: [6], progress: { kind: 'complete' } };
const partial: KeptReading = { ...complete, statblocks: [fiveE(1, 'Aboleth')], progress: { kind: 'partial', checkpoint: { nextPage: 3, boxes: [BOX], vocabulary: [[0, [['aboleth', 2]]], [2, []]], widths: [290] } } };

const text = (value: unknown): string => JSON.stringify(value);
/** The reading as its file holds it. */
const file = (reading: KeptReading): Record<string, unknown> => ({ ...(keptReadingFile(reading) as Record<string, unknown>) });

describe('a kept reading read back', () => {
  it('is the reading that was kept, finished or not', () => {
    expect(parseKeptReading(text(file(complete)), SHA)).toEqual(complete);
    expect(parseKeptReading(text(file(partial)), SHA)).toEqual(partial);
  });

  it('is none when it is no JSON, of another version, of another PDF or of another shape', () => {
    expect(parseKeptReading('{"version":1,', SHA)).toBeNull();
    expect(parseKeptReading(text({ ...file(complete), version: 2 }), SHA)).toBeNull();
    expect(parseKeptReading(text(file(complete)), 'c'.repeat(64))).toBeNull();
    expect(parseKeptReading(text({ ...file(complete), reader: { reader: 'recogniser', version: 1 } }), SHA)).toBeNull();
    expect(parseKeptReading(text({ ...file(complete), statblocks: [{ ...storedStatblocks(complete.statblocks)[0], rect: [1, 2, 3] }] }), SHA)).toBeNull();
    expect(parseKeptReading(text({ ...file(complete), skippedPages: [-1] }), SHA)).toBeNull();
    expect(parseKeptReading(text({ ...file(complete), progress: { kind: 'paused' } }), SHA)).toBeNull();
  });

  it('is none where its checkpoint is broken or holds a page it says is not read yet', () => {
    const checkpoint = partial.progress.kind === 'partial' ? partial.progress.checkpoint : null;
    const broken = (change: object): string => text({ ...file(partial), progress: { kind: 'partial', checkpoint: { ...checkpoint, ...change } } });
    expect(parseKeptReading(broken({ boxes: [{ ...BOX, parts: [{ ...BOX.parts[0], role: 'footer' }] }] }), SHA)).toBeNull();
    expect(parseKeptReading(broken({ boxes: [{ ...BOX, page: 3 }] }), SHA)).toBeNull();
    expect(parseKeptReading(broken({ vocabulary: [[4, []]] }), SHA)).toBeNull();
    expect(parseKeptReading(broken({ widths: ['wide'] }), SHA)).toBeNull();
    expect(parseKeptReading(broken({ nextPage: 9 }), SHA)).toBeNull();
  });

  it('goes on only as a reading of the reader and version that made it', () => {
    expect(resumableWith(partial, READER)).toEqual(partial.progress.kind === 'partial' ? partial.progress.checkpoint : null);
    expect(resumableWith(partial, { ...READER, version: 2 })).toBeNull();
    expect(resumableWith(partial, { ...READER, textVersion: 1 })).toBeNull();
    expect(resumableWith(partial, { reader: 'text', version: 1 })).toBeNull();
    expect(resumableWith(complete, READER)).toBeNull();
  });

  it('kept before there was a text reader, names the scan reader', () => {
    const before = text({ ...file(partial), reader: { templateId: 'builtin:5e-2024-monster', version: 1 } });
    expect(parseKeptReading(before, SHA)?.reader).toEqual(READER);
    expect(resumableWith(parseKeptReading(before, SHA) ?? complete, READER)).not.toBeNull();
  });

  it('kept by the text reader of before, which wrote both versions as one, goes on as the scan reader it handed the book to, and stands as the text reader where it ended', () => {
    const stopped = parseKeptReading(text({ ...file(partial), reader: { reader: 'text', version: 1001 } }), SHA);
    expect(stopped?.reader).toEqual({ reader: 'scan', version: 1, textVersion: 1 });
    expect(stopped && resumableWith(stopped, { reader: 'scan', version: 1, textVersion: 1 })).not.toBeNull();
    expect(parseKeptReading(text({ ...file(complete), reader: { reader: 'text', version: 1001 } }), SHA)?.reader).toEqual({ reader: 'text', version: 1 });
    expect(parseKeptReading(text({ ...file(complete), reader: { reader: 'text', version: 1 } }), SHA)?.reader).toEqual({ reader: 'text', version: 1 });
    expect(parseKeptReading(text({ ...file(complete), reader: { reader: 'scan', version: 1, textVersion: 'one' } }), SHA)).toBeNull();
  });

  it('kept before its template was named, is keyed for the scan reader\'s template, which the text reader of then wrote for too', () => {
    const { template: _gone, ...older } = file(complete);
    expect(parseKeptReading(text(older), SHA)?.template).toBe('builtin:5e-2024-monster');
    expect(parseKeptReading(text({ ...older, reader: { reader: 'text', version: 1001 } }), SHA)?.template).toBe('builtin:5e-2024-monster');
    expect(parseKeptReading(text({ ...older, template: null }), SHA)?.template).toBeNull();
    expect(parseKeptReading(text({ ...older, template: 'adversary-x7k2m9' }), SHA)?.template).toBe('adversary-x7k2m9');
  });

  it('no longer stands for its book where it found nothing and its stamp is none the book\'s readings may carry now', () => {
    const nothing: KeptReading = { ...complete, statblocks: [] };
    const textBook = [{ reader: 'text', version: 1 }, { reader: 'scan', version: 1, textVersion: 1 }] as const;
    expect(standsWith(nothing, textBook)).toBe(false);
    expect(standsWith(nothing, [{ ...READER, version: 2 }])).toBe(false);
    expect(standsWith(nothing, [READER])).toBe(true);
    expect(standsWith({ ...nothing, reader: { reader: 'scan', version: 1, textVersion: 1 } }, textBook)).toBe(true);
    expect(standsWith(complete, textBook)).toBe(true);
    expect(standsWith({ ...partial, statblocks: [] }, textBook)).toBe(true);
  });
});
