import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeFromStrings, networkCalls, unscopedSelectors } from '../../vite/bundleChecks.mts';
import { releaseLeftovers } from '../../vite/releaseLeftovers.mts';

/** Builds the companion with everything it can do, for production, and checks what the bundle holds. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = mkdtempSync(path.join(tmpdir(), 'asi-build-'));

describe('the built companion', () => {
  beforeAll(async () => {
    const previous = { mode: process.env.NODE_ENV, extracts: process.env.ASI_EXTRACTS };
    process.env.NODE_ENV = 'production';
    // The release workflow builds without extraction and sets that for its tests too.
    delete process.env.ASI_EXTRACTS;
    try {
      await build({ configFile: path.join(ROOT, 'vite.config.mts'), logLevel: 'error', build: { outDir: out } });
    } finally {
      process.env.NODE_ENV = previous.mode;
      if (previous.extracts !== undefined) process.env.ASI_EXTRACTS = previous.extracts;
    }
  }, 120_000);
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('ships main.js, styles.css and manifest.json and nothing else', () => {
    expect(statSync(path.join(out, 'main.js')).size).toBeGreaterThan(5_000_000);
    expect(JSON.parse(readFileSync(path.join(out, 'manifest.json'), 'utf8'))).toMatchObject({ id: 'atlas-books', isDesktopOnly: true });
    expect(statSync(path.join(out, 'styles.css')).isFile()).toBe(true);
  });

  it('holds no network calls, no code from strings, no local paths', () => {
    const bundle = readFileSync(path.join(out, 'main.js'), 'utf8');
    expect(networkCalls(bundle)).toEqual([]);
    expect(codeFromStrings(bundle)).toEqual([]);
    expect(bundle).not.toMatch(/\/Users\/|sourceMappingURL=|child_process/);
  });

  it('holds every part of extraction that the release check looks for', () => {
    const found = releaseLeftovers(readFileSync(path.join(out, 'main.js'), 'utf8'));
    expect(found.map((problem) => problem.replace(/ \(.*$/s, '').replace(/^\d+ /, ''))).toEqual([
      "the recogniser's loader",
      'statblock templates or their licence texts',
      "names of the SRD's statblocks",
      'texts only extraction shows',
    ]);
  });

  it('scopes every style under .asi-importer', () => {
    expect(unscopedSelectors(readFileSync(path.join(out, 'styles.css'), 'utf8'))).toEqual([]);
  });
});
