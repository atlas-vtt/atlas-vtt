import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { gunzipBase64 } from '../../../src/scan/ocr/gunzipBase64';
import { TESSERACT_GLUE_FILE } from '../../../src/scan/ocr/tesseractFiles';
import { codeFromStrings, networkCalls } from '../../../vite/bundleChecks.mts';
import { LANGUAGE_MODEL, readLanguageModel } from '../../../vite/ocrLanguageModel.mts';
import { patchedGlue } from '../../../vite/tesseractBundle.mts';
import { lstmComponents } from '../../../vite/traineddata.mts';

const require = createRequire(import.meta.url);

/** A traineddata file with the given components; every other type is absent. */
function traineddata(parts: Record<number, number[]>, count = 24): Uint8Array {
  const header = 4 + count * 8;
  const types = Object.keys(parts).map(Number).sort((a, b) => a - b);
  const file = new Uint8Array(header + types.reduce((size, type) => size + (parts[type]?.length ?? 0), 0));
  const view = new DataView(file.buffer);
  view.setInt32(0, count, true);
  for (let type = 0; type < count; type++) view.setBigInt64(4 + type * 8, -1n, true);
  let offset = header;
  for (const type of types) {
    view.setBigInt64(4 + type * 8, BigInt(offset), true);
    file.set(parts[type] ?? [], offset);
    offset += parts[type]?.length ?? 0;
  }
  return file;
}

describe('what the build puts into the bundle for the recogniser', () => {
  it('keeps the LSTM components of a traineddata file and nothing else', () => {
    const whole = traineddata({ 1: [1, 1, 1], 14: [2, 2], 17: [3, 3, 3, 3], 21: [4], 23: [5, 5] });
    expect([...lstmComponents(whole)]).toEqual([...traineddata({ 17: [3, 3, 3, 3], 21: [4], 23: [5, 5] })]);
    expect(() => lstmComponents(traineddata({ 1: [1] }))).toThrow('no LSTM model');
    expect(() => lstmComponents(new Uint8Array(8))).toThrow('Not a traineddata');
  });

  it('reads the language model the plugin names, and refuses another file under its name', () => {
    expect(readLanguageModel().byteLength).toBeGreaterThan(4_000_000);
    expect(() => readLanguageModel({ ...LANGUAGE_MODEL, lstmOnly: false })).toThrow('not the language model');
  });

  it('decodes what it encodes, also over several slices', async () => {
    const bytes = new Uint8Array(1_700_000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 2654435761) >>> 24;
    const decoded = await gunzipBase64(gzipSync(bytes).toString('base64'));
    expect(decoded.byteLength).toBe(bytes.byteLength);
    expect(Buffer.compare(decoded, bytes)).toBe(0);
  });

  it("leaves Tesseract's glue no way to load code or data", () => {
    const glue = patchedGlue(readFileSync(require.resolve(TESSERACT_GLUE_FILE), 'utf8'));
    expect(networkCalls(glue)).toEqual([]);
    expect(codeFromStrings(glue)).toEqual([]);
    expect(glue).not.toMatch(/require\(|import\(|importScripts/);
    expect(glue).toContain('export default TesseractCore;');
    expect(() => patchedGlue(glue)).toThrow('Check the package update');
  });
});
