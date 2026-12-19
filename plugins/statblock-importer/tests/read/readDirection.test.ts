import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Extract mode uses Read mode, never the other way round: no file under `src/read/` or `src/ui/read/` imports from
 * Extract's folders. A Read part that needs something of Extract takes it as a value its caller hands in.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const READ = ['src/read', 'src/ui/read'];
const EXTRACT = ['src/extract', 'src/scanJob', 'src/ui/scan'];
const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)(['"])(\.\.?\/[^'"]*)\1/g;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** `file  path` for every import of `text` (the source of `file`) that lands in one of Extract's folders. */
function intoExtract(file: string, text: string): string[] {
  return [...text.matchAll(IMPORT)].flatMap((match) => {
    const target = path.relative(ROOT, path.resolve(path.dirname(file), match[2] ?? ''));
    return EXTRACT.some((folder) => target === folder || target.startsWith(`${folder}/`)) ? [`${path.relative(ROOT, file)}  ${match[2]}`] : [];
  });
}

describe('Read mode', () => {
  it('imports nothing of Extract mode', () => {
    const found = READ.flatMap((folder) => files(path.join(ROOT, folder))).flatMap((file) => intoExtract(file, readFileSync(file, 'utf8')));
    expect(found).toEqual([]);
  });

  it('finds an import of Extract, a type import and a dynamic one included, and lets the rest be', () => {
    const file = path.join(ROOT, 'src/ui/read/X.tsx');
    const text = [
      "import { useExtraction } from '../scan/SessionContext';",
      "import type { BookDraft } from '../../scanJob/book/bookDraft';",
      "const later = import('../../extract/Extraction');",
      "import { spreads } from '../../read/spreads';",
      "import { t } from '../../i18n';",
    ].join('\n');
    expect(intoExtract(file, text)).toEqual([
      'src/ui/read/X.tsx  ../scan/SessionContext',
      'src/ui/read/X.tsx  ../../scanJob/book/bookDraft',
      'src/ui/read/X.tsx  ../../extract/Extraction',
    ]);
  });
});
