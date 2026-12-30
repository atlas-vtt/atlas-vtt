import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { networkCalls } from '../../vite/bundleChecks.mts';
import { releaseLeftovers } from '../../vite/releaseLeftovers.mts';

/** Builds the companion that extracts no statblocks (`ASI_EXTRACTS=off`), as the first release ships, and checks what it holds. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = mkdtempSync(path.join(tmpdir(), 'asi-tokens-build-'));

describe('the built companion that extracts no statblocks', () => {
  beforeAll(async () => {
    const previous = { mode: process.env.NODE_ENV, extracts: process.env.ASI_EXTRACTS };
    process.env.NODE_ENV = 'production';
    process.env.ASI_EXTRACTS = 'off';
    try {
      await build({ configFile: path.join(ROOT, 'vite.config.mts'), logLevel: 'error', build: { outDir: out } });
    } finally {
      process.env.NODE_ENV = previous.mode;
      if (previous.extracts === undefined) delete process.env.ASI_EXTRACTS;
      else process.env.ASI_EXTRACTS = previous.extracts;
    }
  }, 120_000);
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('ships the manifest of the repository as it is, which the directory reads and which says what this build does', () => {
    const shipped = readFileSync(path.join(out, 'manifest.json'), 'utf8');
    expect(shipped).toBe(readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    expect(JSON.parse(shipped)).toMatchObject({ id: 'atlas-books', description: expect.not.stringMatching(/statblock/i) });
  });

  it('names in its licence banner only what it contains', () => {
    const banner = readFileSync(path.join(out, 'main.js'), 'utf8').slice(0, 2_000);
    expect(banner).toContain('MuPDF');
    expect(banner).not.toMatch(/Tesseract|tesseract|language data/);
  });

  it('leaves out the statblock readers, their OCR, templates and texts, which the build that extracts carries', () => {
    const size = statSync(path.join(out, 'main.js')).size;
    // The OCR's wasm and language model alone are some 5 MB of the build that extracts (~14 MB), which this one lacks (~15 MB with 8 locales, of which 6.7 MB the network that finds figures).
    expect([size > 5_000_000, size < 16_500_000]).toEqual([true, true]);
    const code = readFileSync(path.join(out, 'main.js'), 'utf8');
    expect(networkCalls(code)).toEqual([]);
    expect(releaseLeftovers(code)).toEqual([]);
  });
});
