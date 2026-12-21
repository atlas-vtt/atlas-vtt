import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { GrayImage } from '../../../src/scan/scanTypes';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

/** A binary PGM (P5, one byte per pixel) as a grey picture. */
export function parsePgm(file: Uint8Array): GrayImage {
  const head = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(new TextDecoder('latin1').decode(file.subarray(0, 40)));
  if (!head) throw new Error('Not an 8-bit binary PGM.');
  const width = Number(head[1]);
  const height = Number(head[2]);
  return { width, height, data: file.slice(head[0].length, head[0].length + width * height) };
}

/** A gzipped PGM of `fixtures/`. */
export function fixturePicture(name: string): GrayImage {
  return parsePgm(gunzipSync(readFileSync(path.join(FIXTURES, `${name}.pgm.gz`))));
}
